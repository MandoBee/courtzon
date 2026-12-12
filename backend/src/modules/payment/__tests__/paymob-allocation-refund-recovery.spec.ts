import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * PY-01-F / D-1 — allocation refund serialization (B) + recovery reconciliation
 * (C), mock-only.
 *
 *  - B: at most ONE unresolved refund operation (armed, not completed) may exist
 *    per original payment. Enforced under the payment row lock.
 *  - C: the recovery baseline is the LOCAL COMPLETED total recomputed at
 *    recovery time, never the snapshot stored on the intent.
 *
 * No database, Redis or provider call: repositories, transactions and the
 * gateway are mocked. These tests prove the arithmetic/wiring and the guard
 * ordering ONLY — real InnoDB row-lock concurrency remains unverified (see the
 * outstanding MySQL integration tests).
 */

const mocks = vi.hoisted(() => ({
  refund: vi.fn(),
  getRefundState: vi.fn(),
  lockById: vi.fn(),
  findById: vi.fn(),
  lockByGatewayRef: vi.fn(),
  markOutcome: vi.fn(),
  findOutcomeProjection: vi.fn(),
  markAllocationRefunded: vi.fn(),
  markRefundedById: vi.fn(),
  writeRefundIntent: vi.fn(),
  finalizeRefund: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
  allocFindByIdForUpdate: vi.fn(),
  allocSumRefunded: vi.fn(),
}));

const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ get: vi.fn(async () => null), set: vi.fn(async () => 'OK') }),
}));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({ isFeatureEnabled: vi.fn(async () => false) }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: vi.fn(),
    verifyWebhook: vi.fn(),
    refund: mocks.refund,
    getRefundState: mocks.getRefundState,
  },
}));
vi.mock('../../booking/infrastructure/repositories/payment-allocation.repository.js', () => ({
  paymentAllocationRepository: {
    findByIdForUpdate: mocks.allocFindByIdForUpdate,
    sumRefundedByPayment: mocks.allocSumRefunded,
    findByPayment: vi.fn(async () => []),
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    paymentRepository: {
      ...actual.paymentRepository,
      lockById: mocks.lockById,
      findById: mocks.findById,
      lockByGatewayRef: mocks.lockByGatewayRef,
    },
  };
});
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    markAllocationRefunded: mocks.markAllocationRefunded,
    markRefundedById: mocks.markRefundedById,
    writeRefundIntent: mocks.writeRefundIntent,
    finalizeRefund: mocks.finalizeRefund,
  },
}));

import { PaymentService } from '../application/payment.service.js';

const PAYMENT_ID = 901;
const ALLOC_ID = 55;
const KEY = 'k-alloc-1';
const ORDER_REF = '810001';

function staleIntent(overrides: Record<string, unknown> = {}) {
  const past = new Date(Date.now() - 120_000).toISOString();
  return {
    opId: KEY,
    amount: 100,
    currency: 'EGP',
    type: 'partial',
    priorRefundedCents: 0,
    status: 'confirmed',
    attempts: 1,
    executedAt: past,
    createdAt: past,
    updatedAt: past,
    gatewayRefundId: null,
    ...overrides,
  };
}

function completedIntent(key: string, amount: number) {
  const past = new Date(Date.now() - 300_000).toISOString();
  return {
    opId: key,
    amount,
    currency: 'EGP',
    type: 'partial',
    priorRefundedCents: 0,
    status: 'completed',
    attempts: 1,
    executedAt: past,
    createdAt: past,
    updatedAt: past,
    gatewayRefundId: 'provider-refund-1',
  };
}

function paidSeriesPayment(
  intent: Record<string, unknown>,
  extraIntents: Record<string, unknown> = {},
  gatewayExtra: Record<string, unknown> = {},
) {
  return {
    id: PAYMENT_ID,
    user_id: 1,
    amount: '3152.80',
    currency: 'EGP',
    payment_method: 'card',
    payment_status: 'paid',
    reference_type: 'booking_series',
    reference_id: 77,
    gateway_reference: ORDER_REF,
    gateway_settlement_id: null,
    gateway_response: JSON.stringify({
      paymobTransactionId: '910001',
      allocRefunds: { ...extraIntents, [intent.opId as string]: intent },
      ...gatewayExtra,
    }),
  };
}

const ALLOCATION = {
  id: ALLOC_ID,
  paymentTransactionId: PAYMENT_ID,
  grossAmount: 1801.6,
  refundedAmount: 562.5,
  status: 'partially_refunded',
};

interface RecoveryOverrides {
  intent?: Record<string, unknown>;
  extraIntents?: Record<string, unknown>;
  state?: any;
  localCompleted?: number;
  afterRefunded?: number;
  paymentAmount?: string;
  gatewayExtra?: Record<string, unknown>;
  /** Operation amount passed to refund(); must match the intent amount (H1-L2). */
  opAmount?: number;
}

async function runRecovery(overrides: RecoveryOverrides = {}) {
  const intent = overrides.intent ?? staleIntent();
  const row = {
    ...paidSeriesPayment(intent, overrides.extraIntents, overrides.gatewayExtra),
    amount: overrides.paymentAmount ?? '3152.80',
  };
  mocks.findById.mockResolvedValue(row);
  mocks.lockById.mockResolvedValue(row);
  mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });
  mocks.allocSumRefunded.mockResolvedValue(overrides.localCompleted ?? 0);
  if (overrides.afterRefunded != null) {
    // T1 read → recovery baseline read → finalize re-read (after this operation).
    mocks.allocSumRefunded
      .mockResolvedValueOnce(overrides.localCompleted ?? 0)
      .mockResolvedValueOnce(overrides.localCompleted ?? 0)
      .mockResolvedValueOnce(overrides.afterRefunded);
  }
  mocks.getRefundState.mockResolvedValue(
    overrides.state ?? { outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false },
  );

  const service = new PaymentService();
  return service.refund(PAYMENT_ID, overrides.opAmount ?? 100, 'allocation recovery', { allocationId: ALLOC_ID, idempotencyKey: KEY });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.withTransaction.mockImplementation(async (fn: any) => fn(db));
  mocks.markAllocationRefunded.mockResolvedValue(undefined);
  mocks.markRefundedById.mockResolvedValue({ affectedRows: 1 });
  mocks.writeRefundIntent.mockResolvedValue(undefined);
  mocks.finalizeRefund.mockResolvedValue({ affectedRows: 1 });
  mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-1', status: 'processed' });
  db.execute.mockResolvedValue([{ affectedRows: 1 }, []]);
  db.query.mockResolvedValue([[], []]);
});

describe('D-1 (C) — recovery uses the LOCAL COMPLETED total, not the stored snapshot', () => {
  it('finalizes a first refund when the provider total equals this operation', async () => {
    const result = await runRecovery({
      intent: staleIntent({ priorRefundedCents: 0 }),
      state: { outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false },
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.getRefundState).toHaveBeenCalledWith(ORDER_REF);
  });

  it('finalizes a later refund when the delta covers this operation', async () => {
    const result = await runRecovery({
      intent: staleIntent({ priorRefundedCents: 56250 }),
      localCompleted: 562.5,
      state: { outcome: 'refunded', refundedCents: 66250, isFullyRefunded: false },
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });

  it('does NOT finalize when the cumulative total is larger than this operation but the delta is zero', async () => {
    await expect(runRecovery({
      intent: staleIntent({ priorRefundedCents: 150000 }),
      localCompleted: 1500,
      state: { outcome: 'refunded', refundedCents: 150000, isFullyRefunded: false },
    })).rejects.toThrow(/reconcile before retry/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('does NOT finalize when the delta is insufficient for this operation', async () => {
    await expect(runRecovery({
      intent: staleIntent({ priorRefundedCents: 56250 }),
      localCompleted: 562.5,
      state: { outcome: 'refunded', refundedCents: 60000, isFullyRefunded: false },
    })).rejects.toThrow(/baseline 56250/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('rejects when the provider total is BELOW the local completed total', async () => {
    await expect(runRecovery({
      intent: staleIntent(),
      localCompleted: 1000,
      state: { outcome: 'refunded', refundedCents: 50000, isFullyRefunded: false },
    })).rejects.toThrow(/local completed refund total is 100000/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('finalizes only when the whole allocation has been returned', async () => {
    const result = await runRecovery({
      intent: staleIntent({ priorRefundedCents: 56250, amount: 1239.1 }),
      localCompleted: 562.5,
      afterRefunded: 1801.6,
      paymentAmount: '1801.60',
      opAmount: 1239.1,
      state: { outcome: 'refunded', refundedCents: 180160, isFullyRefunded: true },
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(mocks.markRefundedById).toHaveBeenCalledTimes(1);
  });

  it('recovers a legacy intent that has NO stored priorRefundedCents (C is decisive)', async () => {
    const legacy = staleIntent();
    delete (legacy as any).priorRefundedCents;

    const result = await runRecovery({
      intent: legacy,
      localCompleted: 0,
      state: { outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false },
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });

  it('fails closed on an unknown provider state after a previous partial refund', async () => {
    await expect(runRecovery({
      intent: staleIntent({ priorRefundedCents: 56250 }),
      localCompleted: 562.5,
      state: { outcome: 'unknown', reason: 'provider unreachable' },
    })).rejects.toThrow(/Cannot verify refund state/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });
});

describe('D-1 (B) — one unresolved refund operation per payment (regression)', () => {
  it('does NOT attribute a COMPLETED other operation to an unresolved intent', async () => {
    // A (100¢... 100.00) is unresolved; B (300.00) completed and is the ONLY
    // refund at the provider. Old behaviour: 30000 >= 10000 → false finalize.
    await expect(runRecovery({
      intent: staleIntent({ priorRefundedCents: 0 }),
      extraIntents: { 'k-B': completedIntent('k-B', 300) },
      localCompleted: 300,
      state: { outcome: 'refunded', refundedCents: 30000, isFullyRefunded: false },
    })).rejects.toThrow(/reconcile before retry/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('attributes only the incremental amount when the other operation completed BEFORE this intent', async () => {
    const result = await runRecovery({
      intent: staleIntent({ priorRefundedCents: 0 }),
      extraIntents: { 'k-B': completedIntent('k-B', 300) },
      localCompleted: 300,
      state: { outcome: 'refunded', refundedCents: 40000, isFullyRefunded: false },
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });

  it('rejects recovery while ANOTHER unresolved intent exists (no arbitrary choice)', async () => {
    await expect(runRecovery({
      intent: staleIntent(),
      extraIntents: { 'k-B': staleIntent({ opId: 'k-B', amount: 300 }) },
      localCompleted: 0,
      state: { outcome: 'refunded', refundedCents: 40000, isFullyRefunded: false },
    })).rejects.toThrow(/unresolved/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('rejects a NEW operation while another intent is armed and unresolved', async () => {
    const row = paidSeriesPayment(staleIntent(), { 'k-B': staleIntent({ opId: 'k-B', amount: 300 }) });
    mocks.findById.mockResolvedValue(row);
    mocks.lockById.mockResolvedValue(row);
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });
    mocks.allocSumRefunded.mockResolvedValue(0);

    const service = new PaymentService();
    await expect(
      service.refund(PAYMENT_ID, 50, 'new op', { allocationId: ALLOC_ID, idempotencyKey: 'k-new' }),
    ).rejects.toThrow(/unresolved/);

    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('does NOT block a new operation for an intent that was never armed (executedAt null)', async () => {
    const neverArmed = staleIntent({ opId: 'k-old', executedAt: null, status: 'initiated' });
    const row = paidSeriesPayment(neverArmed);
    // H1 — finalization re-reads the intent under the lock, so the mock must
    // model DB persistence of allocation intent writes.
    let stored = JSON.parse(String(row.gateway_response));
    mocks.lockById.mockImplementation(async () => ({ ...row, gateway_response: JSON.stringify(stored) }));
    mocks.findById.mockImplementation(async () => ({ ...row, gateway_response: JSON.stringify(stored) }));
    db.execute.mockImplementation(async (sql: string, params: any[]) => {
      if (String(sql).includes('gateway_response')) stored = JSON.parse(String(params[0]));
      return [{ affectedRows: 1 }, []];
    });
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });
    mocks.allocSumRefunded.mockResolvedValue(0);

    const service = new PaymentService();
    const result = await service.refund(PAYMENT_ID, 50, 'new op', { allocationId: ALLOC_ID, idempotencyKey: 'k-new' });

    expect(result.success).toBe(true);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });

  it('fails closed when allocRefunds cannot be interpreted', async () => {
    const row = paidSeriesPayment(staleIntent(), {}, { allocRefunds: 'not-an-object' });
    mocks.findById.mockResolvedValue(row);
    mocks.lockById.mockResolvedValue(row);
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });

    const service = new PaymentService();
    await expect(
      service.refund(PAYMENT_ID, 100, 'unreadable', { allocationId: ALLOC_ID, idempotencyKey: KEY }),
    ).rejects.toThrow(/unreadable/);

    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });
});

describe('D-1 (B) — cross-path: ordinary refunds share the same serialization guard', () => {
  it('blocks a NORMAL refund while an allocation refund is unresolved', async () => {
    const row = paidSeriesPayment(staleIntent());
    mocks.findById.mockResolvedValue(row);
    mocks.lockById.mockResolvedValue(row);

    const service = new PaymentService();
    await expect(service.refund(PAYMENT_ID, 100, 'normal refund')).rejects.toThrow(/unresolved/);

    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('normal-refund recovery subtracts completed allocation refunds from the provider total', async () => {
    const past = new Date(Date.now() - 120_000).toISOString();
    const legacyIntent = {
      opId: 'legacy-op',
      amount: 100,
      currency: 'EGP',
      type: 'full',
      priorRefundedCents: 0,
      status: 'confirmed',
      attempts: 1,
      executedAt: past,
      createdAt: past,
      updatedAt: past,
      gatewayRefundId: null,
    };
    const row = {
      ...paidSeriesPayment(staleIntent({ opId: 'k-B' }), { 'k-B': completedIntent('k-B', 300) }),
      gateway_response: JSON.stringify({
        paymobTransactionId: '910001',
        refundIntent: legacyIntent,
        allocRefunds: { 'k-B': completedIntent('k-B', 300) },
      }),
    };
    mocks.findById.mockResolvedValue(row);
    mocks.lockById.mockResolvedValue(row);
    mocks.allocSumRefunded.mockResolvedValue(300);
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 40000, isFullyRefunded: false });

    const service = new PaymentService();
    const result = await service.refund(PAYMENT_ID, 100, 'recover normal');

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
  });

  it('normal-refund recovery fails closed when only prior allocation refunds explain the total', async () => {
    const past = new Date(Date.now() - 120_000).toISOString();
    const legacyIntent = {
      opId: 'legacy-op',
      amount: 100,
      currency: 'EGP',
      type: 'full',
      priorRefundedCents: 0,
      status: 'confirmed',
      attempts: 1,
      executedAt: past,
      createdAt: past,
      updatedAt: past,
      gatewayRefundId: null,
    };
    const row = {
      ...paidSeriesPayment(staleIntent({ opId: 'k-B' }), { 'k-B': completedIntent('k-B', 300) }),
      gateway_response: JSON.stringify({
        paymobTransactionId: '910001',
        refundIntent: legacyIntent,
        allocRefunds: { 'k-B': completedIntent('k-B', 300) },
      }),
    };
    mocks.findById.mockResolvedValue(row);
    mocks.lockById.mockResolvedValue(row);
    mocks.allocSumRefunded.mockResolvedValue(300);
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 30000, isFullyRefunded: false });

    const service = new PaymentService();
    await expect(service.refund(PAYMENT_ID, 100, 'recover normal')).rejects.toThrow(/baseline 30000/);

    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });
});

describe('H1 — allocation finalization is idempotent under the payment row lock', () => {
  const op = {
    paymentId: PAYMENT_ID,
    allocationId: ALLOC_ID,
    idempotencyKey: KEY,
    gatewayRef: ORDER_REF,
    amount: 100,
    amountCents: 10000,
    reason: 'h1',
    traceId: 'trace-h1',
    currency: 'EGP',
    seriesId: 77,
    paymentAmount: 3152.8,
  };

  const baseRow = {
    id: PAYMENT_ID,
    user_id: 1,
    amount: '3152.80',
    currency: 'EGP',
    payment_method: 'card',
    payment_status: 'paid',
    reference_type: 'booking_series',
    reference_id: 77,
    gateway_reference: ORDER_REF,
    gateway_settlement_id: null,
  };

  function seed(intent: any, allocationRefunded = 0) {
    const state: { raw: any } = { raw: { paymobTransactionId: '910001', allocRefunds: { [KEY]: intent } } };
    mocks.lockById.mockImplementation(async () => ({ ...baseRow, gateway_response: JSON.stringify(state.raw) }));
    mocks.findById.mockImplementation(async () => ({ ...baseRow, gateway_response: JSON.stringify(state.raw) }));
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION, refundedAmount: allocationRefunded });
    mocks.allocSumRefunded.mockResolvedValue(allocationRefunded);
    db.execute.mockImplementation(async (sql: string, params: any[]) => {
      if (String(sql).includes('gateway_response')) state.raw = JSON.parse(String(params[0]));
      return [{ affectedRows: 1 }, []];
    });
    return state;
  }

  const finalize = (intent: any) =>
    (new PaymentService() as any)._finalizeAllocationRefund(op, { gatewayRefundId: null });

  const refundedEvents = () =>
    mocks.emit.mock.calls.filter((c: any[]) => c[0] === 'payment:allocation-refunded').length;

  it('applies an armed refund exactly once and emits one accounting event', async () => {
    const state = seed(staleIntent());
    await finalize(state.raw.allocRefunds[KEY]);

    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(mocks.markAllocationRefunded).toHaveBeenCalledWith(
      ALLOC_ID, 100, 'partially_refunded', expect.anything(),
    );
    expect(refundedEvents()).toBe(1);
    expect(state.raw.allocRefunds[KEY].status).toBe('completed');
  });

  it('finalizes when the durable intent amount matches the operation amount', async () => {
    const state = seed(staleIntent({ amount: 100 }));
    await finalize(state.raw.allocRefunds[KEY]);

    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(refundedEvents()).toBe(1);
  });

  it('rejects a durable intent whose amount differs from the operation amount (H1-L2)', async () => {
    const state = seed(staleIntent({ amount: 90 }));

    await expect(finalize(state.raw.allocRefunds[KEY])).rejects.toThrow(/does not match the operation amount/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(refundedEvents()).toBe(0);
    // The intent is left untouched (never silently rewritten to `completed`).
    expect(state.raw.allocRefunds[KEY].status).toBe('confirmed');
  });

  it('does not apply the same refund twice when finalization is retried', async () => {
    const state = seed(staleIntent());

    await finalize(state.raw.allocRefunds[KEY]);
    await finalize(state.raw.allocRefunds[KEY]);

    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(refundedEvents()).toBe(1);
    expect(state.raw.allocRefunds[KEY].status).toBe('completed');
  });

  it('short-circuits an already-completed intent without touching the allocation', async () => {
    const completed = staleIntent({ status: 'completed', gatewayRefundId: 'prov-1' });
    const state = seed(completed, 100);

    await finalize(completed);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(refundedEvents()).toBe(0);
    expect(state.raw.allocRefunds[KEY]).toEqual(completed);
  });

  it('fails safely on an unexpected intent state instead of forcing completion', async () => {
    const initiated = staleIntent({ status: 'initiated', executedAt: null });
    seed(initiated, 0);

    await expect(finalize(initiated)).rejects.toThrow(/refund intent is in state 'initiated'/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(refundedEvents()).toBe(0);
  });

  it('fails safely when the durable intent is missing', async () => {
    mocks.lockById.mockResolvedValue({
      ...baseRow,
      gateway_response: JSON.stringify({ paymobTransactionId: '910001', allocRefunds: {} }),
    });
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });
    mocks.allocSumRefunded.mockResolvedValue(0);

    await expect(finalize(staleIntent())).rejects.toThrow(/durable refund intent is missing/);

    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(refundedEvents()).toBe(0);
  });

  it('preserves the first stored provider refund id (never overwrites it)', async () => {
    const armed = staleIntent({ gatewayRefundId: 'prov-OLD' });
    const state = seed(armed);

    await (new PaymentService() as any)._finalizeAllocationRefund(op, { gatewayRefundId: 'prov-NEW' });

    expect(state.raw.allocRefunds[KEY].status).toBe('completed');
    expect(state.raw.allocRefunds[KEY].gatewayRefundId).toBe('prov-OLD');
  });
});

describe('F-2 — recovery decisions use the CURRENT state under the payment lock', () => {
  function recovery(options: {
    entryIntent: Record<string, unknown>;
    locked: Record<string, unknown>[];
  }) {
    const entryRow = paidSeriesPayment(options.entryIntent);
    mocks.findById.mockResolvedValue(entryRow);
    const [first, ...rest] = options.locked;
    const sequence = mocks.lockById.mockResolvedValueOnce(first);
    for (const next of rest) sequence.mockResolvedValueOnce(next);
    mocks.allocFindByIdForUpdate.mockResolvedValue({ ...ALLOCATION });
    mocks.allocSumRefunded.mockResolvedValue(0);
    mocks.getRefundState.mockResolvedValue({ outcome: 'not_refunded', refundedCents: 0 });

    return new PaymentService().refund(PAYMENT_ID, 100, 'f2 recovery', {
      allocationId: ALLOC_ID,
      idempotencyKey: KEY,
    });
  }

  it('short-circuits a completed intent re-read under the lock before any provider call', async () => {
    const confirmed = staleIntent();
    const done = completedIntent(KEY, 100);

    const result: any = await recovery({
      entryIntent: confirmed,
      locked: [paidSeriesPayment(confirmed), paidSeriesPayment(done)],
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    // The loop reads the locked row; only refund()'s entry read uses findById.
    expect(mocks.findById).toHaveBeenCalledTimes(1);
    expect(mocks.getRefundState).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('uses the locked payment status (refunded) even when the entry snapshot says paid', async () => {
    const confirmed = staleIntent();

    const result: any = await recovery({
      entryIntent: confirmed,
      locked: [
        paidSeriesPayment(confirmed),
        { ...paidSeriesPayment(confirmed), payment_status: 'refunded' },
      ],
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.getRefundState).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('observes a concurrent arm and completion between iterations without calling the gateway', async () => {
    const oldArmed = staleIntent({ executedAt: new Date(Date.now() - 120_000).toISOString() });
    const freshArmed = staleIntent({ executedAt: new Date().toISOString() });
    const done = completedIntent(KEY, 100);

    const result: any = await recovery({
      entryIntent: oldArmed,
      locked: [
        paidSeriesPayment(oldArmed),      // T1
        paidSeriesPayment(freshArmed),    // iteration 0 → defer
        paidSeriesPayment(done),          // iteration 1 → completed
      ],
    });

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.getRefundState).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
  });
});
