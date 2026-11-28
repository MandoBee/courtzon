// P7-03 Wave B — Module 11 repository boundary evidence (OFFLINE).
// Every MySQL entry point is mocked; no DB, Docker, gateway or Live access.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const conn = {
    execute: vi.fn(),
    query: vi.fn(),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  };
  return {
    execute: vi.fn(),
    query: vi.fn(),
    escape: vi.fn((v: unknown) => `'${String(v)}'`),
    acquireConnection: vi.fn(),
    conn,
  };
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: state.execute, query: state.query, escape: state.escape }),
  acquireConnection: state.acquireConnection,
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: { getTransactionStatus: vi.fn(async () => null) },
}));

vi.mock('../application/payment.service.js', () => ({
  paymentService: { recoverPayment: vi.fn() },
}));

vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));

import { withTransaction } from '../../../database/database.transaction.js';
import { resolvePaymentRefundScope } from '../application/payment-refund-scope.js';
import { ReconciliationService } from '../application/reconciliation.service.js';
import { paymentRefundScopeRepository } from '../infrastructure/repositories/payment-refund-scope.repository.js';
import { reconciliationRepository } from '../infrastructure/repositories/reconciliation.repository.js';
import { paymentStatusRepository } from '../infrastructure/repositories/payment-status.repository.js';

beforeEach(() => {
  vi.clearAllMocks();
  state.execute.mockReset().mockResolvedValue([[], []]);
  state.query.mockReset().mockResolvedValue([[], []]);
  state.escape.mockImplementation((v: unknown) => `'${String(v)}'`);
  state.conn.execute.mockReset().mockResolvedValue([{ affectedRows: 1 }, []]);
  state.conn.query.mockReset().mockResolvedValue([[], []]);
  state.conn.beginTransaction.mockClear();
  state.conn.commit.mockClear();
  state.conn.rollback.mockClear();
  state.conn.release.mockClear();
  state.acquireConnection.mockReset().mockResolvedValue(state.conn as any);
});

describe('Module 11 — refund-scope repository boundary', () => {
  it('returns an empty booking scope without inventing an organisation', async () => {
    state.execute.mockResolvedValueOnce([[], []]);

    await expect(paymentRefundScopeRepository.findBookingById(55)).resolves.toEqual([]);
    expect(state.execute).toHaveBeenCalledWith(
      'SELECT id, organisation_id FROM bookings WHERE id = ? LIMIT 1',
      [55],
    );
  });

  it('keeps the multi-seller checkout-group lookup and both bind values', async () => {
    state.execute.mockResolvedValueOnce([[{ item_id: 501, organisation_id: 7 }], []]);

    const rows = await paymentRefundScopeRepository.findOrderItemsByOrderId(300);

    expect(rows).toHaveLength(1);
    const [sql, params] = state.execute.mock.calls[0];
    expect(sql).toContain('FROM order_items oi');
    expect(sql).toContain('checkout_group_id');
    expect(sql).toContain('ORDER BY oi.id');
    expect(params).toEqual([300, 300]);
  });

  it('resolves tenant scope with de-duplicated, sorted organisation ids', async () => {
    state.execute.mockImplementation(async (sql: string) => sql.includes('FROM order_items oi')
      ? [[
        { item_id: 501, organisation_id: 8 },
        { item_id: 502, organisation_id: 7 },
        { item_id: 503, organisation_id: 8 },
      ], []]
      : [[], []]);

    const scope = await resolvePaymentRefundScope({
      id: 900,
      reference_type: 'order',
      reference_id: null,
      booking_id: null,
      order_id: 300,
    } as any);

    expect(scope.organisationIds).toEqual([7, 8]);
    expect(scope.entitlementScopes[0].sourceIds).toEqual([501, 502, 503]);
  });

  it('skips all lookups for non-entitlement sources', async () => {
    const scope = await resolvePaymentRefundScope({
      id: 900,
      reference_type: 'subscription',
      reference_id: 3,
    } as any);

    expect(scope.hasEntitlements).toBe(false);
    expect(state.execute).not.toHaveBeenCalled();
  });
});

describe('Module 11 — reconciliation repository boundary', () => {
  it('escapes date filters inside the repository and returns empty rows as empty rows', async () => {
    await expect(reconciliationRepository.findPendingPayments({
      dateFrom: "2026-01-01' OR 1=1 --",
      dateTo: '2026-02-01',
      limit: 10,
    })).resolves.toEqual([]);

    expect(state.escape).toHaveBeenCalledWith("2026-01-01' OR 1=1 --");
    expect(state.escape).toHaveBeenCalledWith('2026-02-01');
    const [sql] = state.execute.mock.calls[0];
    expect(sql).toContain('FROM payment_transactions pt');
    expect(sql).toContain('AND pt.created_at >=');
    expect(sql).toContain('LIMIT 10');
  });

  it('runs all 14 named reconciliation reads with no rows and reports a clean run', async () => {
    const run = await new ReconciliationService().run();

    expect(run.itemsChecked).toBe(0);
    expect(run.issuesFound).toBe(0);
    expect(run.issues).toEqual([]);
    expect(state.execute).toHaveBeenCalledTimes(14);
  });

  it('propagates query failures instead of swallowing them', async () => {
    state.execute.mockRejectedValueOnce(new Error('recon query failed'));

    await expect(reconciliationRepository.findPendingPayments({})).rejects.toThrow('recon query failed');
  });
});

describe('Module 11 — payment status repository boundary', () => {
  it('cancelPending keeps the final-state guard and bind order', async () => {
    const result = await paymentStatusRepository.cancelPending(12, 'cancelled', state.conn as any);

    expect(result.affectedRows).toBe(1);
    const [sql, params] = state.conn.execute.mock.calls[0];
    expect(sql).toContain('SET payment_status = ?, cancelled_at = NOW()');
    expect(sql).toContain("payment_status NOT IN ('paid', 'failed', 'cancelled', 'expired', 'refunded')");
    expect(params).toEqual(['cancelled', 12]);
  });

  it('markOutcome preserves paid_at coercion and the fresh-row projection', async () => {
    state.conn.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }, []])
      .mockResolvedValueOnce([[{ id: 12, payment_status: 'paid' }], []]);

    const result = await paymentStatusRepository.markOutcome(12, 'paid', state.conn as any);
    const rows = await paymentStatusRepository.findOutcomeProjection(12, state.conn as any);

    expect(result.affectedRows).toBe(1);
    expect(rows).toHaveLength(1);
    expect(state.conn.execute.mock.calls[0][1]).toEqual(['paid', 'paid', 12]);
    expect(state.conn.execute.mock.calls[1][1]).toEqual([12]);
  });

  it('refund writes keep gateway response and allocation balance bind order', async () => {
    await paymentStatusRepository.writeRefundIntent(13, '{"intent":1}', state.conn as any);
    await paymentStatusRepository.markAllocationRefunded(77, 50, 'partially_refunded', state.conn as any);
    await paymentStatusRepository.markRefundedById(13, state.conn as any);
    await paymentStatusRepository.finalizeRefund(13, '{"done":1}', state.conn as any);

    expect(state.conn.execute).toHaveBeenCalledTimes(4);
    expect(state.conn.execute.mock.calls[0][1]).toEqual(['{"intent":1}', 13]);
    expect(state.conn.execute.mock.calls[1][1]).toEqual([50, 'partially_refunded', 77]);
    expect(state.conn.execute.mock.calls[2][1]).toEqual([13]);
    expect(state.conn.execute.mock.calls[3][1]).toEqual(['{"done":1}', 13]);
  });

  it('wallet refund and expiry updates retain their guarded transitions', async () => {
    await paymentStatusRepository.markWalletRefunded(14, state.conn as any);
    await paymentStatusRepository.expireConfirmed(15, state.conn as any);

    expect(state.conn.execute.mock.calls[0][1]).toEqual([14]);
    expect(state.conn.execute.mock.calls[0][0]).toContain("payment_status = 'refunded'");
    expect(state.conn.execute.mock.calls[1][1]).toEqual([15]);
    expect(state.conn.execute.mock.calls[1][0]).toContain("payment_status = 'expired'");
  });

  it('commits a status write made on the transaction connection without touching the pool', async () => {
    const result = await withTransaction((conn) => paymentStatusRepository.markOutcome(16, 'paid', conn));

    expect(result.affectedRows).toBe(1);
    expect(state.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(state.conn.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE payment_transactions'), ['paid', 'paid', 16]);
    expect(state.conn.commit).toHaveBeenCalledTimes(1);
    expect(state.conn.rollback).not.toHaveBeenCalled();
    expect(state.execute).not.toHaveBeenCalled();
  });

  it('rolls back and rethrows when a status write fails', async () => {
    state.conn.execute.mockRejectedValueOnce(new Error('write failed'));

    await expect(
      withTransaction((conn) => paymentStatusRepository.markOutcome(17, 'paid', conn)),
    ).rejects.toThrow('write failed');

    expect(state.conn.rollback).toHaveBeenCalledTimes(1);
    expect(state.conn.commit).not.toHaveBeenCalled();
    expect(state.conn.release).toHaveBeenCalledTimes(1);
  });
});
