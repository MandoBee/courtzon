import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R2R — Wallet top-up duplicate guard: SQL-level evidence (OFFLINE).
 *
 * The REAL payment repository is exercised against a mocked MySQL pool so the
 * guard's predicates can be verified without a database, without writes:
 *   - tenant/payload scoping (user + amount + currency + method);
 *   - OPEN statuses only (a terminal payment must never block a new top-up);
 *   - a bounded 15-minute window;
 *   - consistency with the expiry job's window boundary.
 */

const state = vi.hoisted(() => ({
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: state.execute, query: state.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';

function lastSql() {
  return String(state.execute.mock.calls[0][0]).replace(/\s+/g, ' ');
}

beforeEach(() => {
  vi.clearAllMocks();
  state.execute.mockReset().mockResolvedValue([[], []]);
});

describe('B38-R2R — findOpenWalletTopup SQL contract', () => {
  it('scopes to the user and the exact economic payload', async () => {
    state.execute.mockResolvedValueOnce([[{ id: 5, idempotency_key: 'k' }], []]);

    const row = await paymentRepository.findOpenWalletTopup(42, 250, 'EGP', 'card', 15);

    expect(row).toEqual({ id: 5, idempotency_key: 'k' });
    const text = lastSql();
    expect(text).toContain('user_id = ?');
    expect(text).toContain("reference_type = 'wallet_topup'");
    expect(text).toContain('payment_method = ?');
    expect(text).toContain('amount = ?');
    expect(text).toContain('currency = ?');
    expect(text).toContain('ORDER BY id DESC');
    expect(text).toContain('LIMIT 1');
    // Bind order must match the placeholders.
    expect(state.execute.mock.calls[0][1]).toEqual([42, 'card', 250, 'EGP', 15]);
  });

  it('only considers OPEN statuses and a bounded recent window', async () => {
    await paymentRepository.findOpenWalletTopup(42, 250, 'EGP', 'card', 15);

    const text = lastSql();
    expect(text).toContain("payment_status IN ('created', 'pending', 'processing')");
    expect(text).toContain('created_at >= NOW() - INTERVAL ? MINUTE');

    // A terminal payment must never block a genuinely independent operation.
    for (const terminal of ['paid', 'failed', 'cancelled', 'expired', 'refunded']) {
      expect(text).not.toMatch(new RegExp(`payment_status[^)]*'${terminal}'`));
    }
  });

  it('returns null when no open row matches', async () => {
    state.execute.mockResolvedValueOnce([[], []]);
    await expect(paymentRepository.findOpenWalletTopup(42, 250, 'EGP', 'card', 15)).resolves.toBeNull();
  });

  it('B38-R3-B: uses the caller connection with a locking current read', async () => {
    const connExecute = vi.fn().mockResolvedValueOnce([[], []]);
    const conn = { execute: connExecute } as any;

    await paymentRepository.findOpenWalletTopup(42, 250, 'EGP', 'card', 15, conn, true);

    // The pool must not be used when a transaction connection is supplied.
    expect(state.execute).not.toHaveBeenCalled();
    expect(connExecute).toHaveBeenCalledTimes(1);
    const sql = String(connExecute.mock.calls[0][0]).replace(/\s+/g, ' ');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('LIMIT 1 FOR UPDATE');
  });
});

describe('B38-R3-B — reservePayment transaction participation', () => {
  it('inserts on the caller connection and resolves a duplicate with a locking read on the same connection', async () => {
    const connExecute = vi.fn()
      .mockRejectedValueOnce({ code: 'ER_DUP_ENTRY' })
      .mockResolvedValueOnce([[{ id: 99, idempotency_key: 'dup-key', payment_status: 'pending' }], []]);
    const conn = { execute: connExecute } as any;

    const result = await paymentRepository.reservePayment({
      userId: 42,
      idempotencyKey: 'dup-key',
      referenceType: 'wallet_topup',
      referenceId: 7,
      paymentMethod: 'card',
      gatewayProvider: 'paymob',
      amount: 250,
      currency: 'EGP',
      traceId: 'trace-1',
    }, conn);

    expect(state.execute).not.toHaveBeenCalled();
    expect(connExecute).toHaveBeenCalledTimes(2);
    expect(String(connExecute.mock.calls[0][0])).toContain('INSERT INTO payment_transactions');
    const lookupSql = String(connExecute.mock.calls[1][0]).replace(/\s+/g, ' ');
    expect(lookupSql).toContain('WHERE idempotency_key = ?');
    expect(lookupSql).toContain('FOR UPDATE');
    expect(result).toMatchObject({ id: 99, created: false });
  });
});

describe('B38-R2R — guard window vs payment expiry window', () => {
  it('expiry scans rows strictly older than the same minute boundary', async () => {
    await paymentRepository.findPendingPayments(15);

    const text = lastSql();
    expect(text).toContain("payment_status IN ('created', 'pending', 'processing')");
    expect(text).toContain('created_at < NOW() - INTERVAL ? MINUTE');
    expect(state.execute.mock.calls[0][1]).toEqual([15]);
  });

  it('B38-R3-C: expiry NEVER selects rows without a usable gateway reference', async () => {
    await paymentRepository.findPendingPayments(15);

    const text = lastSql();
    expect(text).toContain('gateway_reference IS NOT NULL');
    expect(text).toContain("gateway_reference != ''");
    // No-reference rows are surfaced for manual review instead of being expired.
    expect(text).not.toMatch(/payment_status\s*=\s*'expired'/);
  });
});
