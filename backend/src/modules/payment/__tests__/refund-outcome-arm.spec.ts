import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * A-1 / B-2 — refund arm preservation and refund-id capture (mock-only).
 *
 *  - Unknown provider outcomes (timeout/5xx/429/malformed/pending/ambiguous)
 *    MUST preserve the committed arm and MUST NOT re-issue a refund.
 *  - Only an authoritative `failed` clears the arm.
 *  - A confirmed success captures the provider refund id BEFORE finalization,
 *    preserves unrelated JSON keys, and never overwrites a different stored id.
 *
 * No DB, Redis or network: repositories are mocked (pure JSON helpers real) and
 * the gateway is mocked.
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
const events = vi.hoisted(() => ({ log: [] as string[] }));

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
    provider: 'mock',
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

function row(overrides: Record<string, unknown> = {}, gatewayResponse: Record<string, unknown> = {}) {
  return {
    id: PAYMENT_ID,
    user_id: 1,
    amount: '1000.00',
    currency: 'EGP',
    payment_method: 'card',
    payment_status: 'paid',
    reference_type: 'booking_series',
    reference_id: 77,
    gateway_reference: '810001',
    gateway_settlement_id: null,
    gateway_response: JSON.stringify({ paymobTransactionId: '910001', ...gatewayResponse }),
    ...overrides,
  };
}

function parsedWrites(): any[] {
  return mocks.writeRefundIntent.mock.calls.map((c) => JSON.parse(String(c[1])));
}

let stateRaw: any;

function allocationWrites(): any[] {
  return db.execute.mock.calls
    .filter((c) => String(c[0]).includes('gateway_response'))
    .map((c) => JSON.parse(String(c[1][0])));
}

beforeEach(() => {
  vi.resetAllMocks();
  events.log.length = 0;
  // Stateful gateway_response so T1/T2/persist/finalize see each other's writes
  // (the real repository persists between transactions).
  stateRaw = { paymobTransactionId: '910001' };
  mocks.withTransaction.mockImplementation(async (fn: any) => fn(db));
  mocks.lockById.mockImplementation(async () => row({}, stateRaw));
  mocks.findById.mockImplementation(async () => row({}, stateRaw));
  mocks.markAllocationRefunded.mockImplementation(async () => { events.log.push('finalize'); });
  mocks.markRefundedById.mockResolvedValue({ affectedRows: 1 });
  mocks.finalizeRefund.mockImplementation(async () => { events.log.push('finalize'); return { affectedRows: 1 }; });
  mocks.writeRefundIntent.mockImplementation(async (_id: number, json: string) => {
    stateRaw = JSON.parse(String(json));
    events.log.push(`write:${stateRaw.refundIntent?.gatewayRefundId ?? 'none'}`);
  });
  mocks.allocFindByIdForUpdate.mockResolvedValue({ id: ALLOC_ID, paymentTransactionId: PAYMENT_ID, grossAmount: 1000, refundedAmount: 0, status: 'allocated' });
  mocks.allocSumRefunded.mockResolvedValue(0);
  db.execute.mockImplementation(async (sql: string, params: any[]) => {
    if (String(sql).includes('gateway_response')) {
      const parsed = JSON.parse(String(params[0]));
      stateRaw = parsed;
      const alloc = parsed.allocRefunds ? Object.values(parsed.allocRefunds)[0] as any : null;
      events.log.push(`alloc-write:${alloc?.gatewayRefundId ?? 'none'}`);
    }
    return [{ affectedRows: 1 }, []];
  });
  db.query.mockResolvedValue([[], []]);
});

const ordinaryRefund = () => new PaymentService().refund(PAYMENT_ID, 100, 'refund');
const allocationRefund = () => new PaymentService().refund(PAYMENT_ID, 100, 'refund', { allocationId: ALLOC_ID, idempotencyKey: 'k-1' });

describe('A-1 — ordinary refund arm preservation', () => {
  it('preserves the arm for an UNKNOWN outcome and never re-issues', async () => {
    mocks.refund.mockResolvedValue({ success: false, refundId: '', status: 'pending', outcome: 'unknown', errorMessage: 'timeout' });

    await expect(ordinaryRefund()).rejects.toThrow(/UNKNOWN provider outcome/);
    expect(mocks.refund).toHaveBeenCalledTimes(1);

    const writes = parsedWrites();
    const last = writes.at(-1); // T1 creates the intent, T2 arms it
    expect(last.refundIntent.executedAt).not.toBeNull();
    expect(last.refundIntent.status).toBe('confirmed');
    // No clear write (a clear would reset executedAt to null AFTER the arm).
    expect(writes.slice(1).every((w) => w.refundIntent.executedAt != null)).toBe(true);
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('clears the arm only for an authoritative failure', async () => {
    mocks.refund.mockResolvedValue({ success: false, refundId: '', status: 'failed', outcome: 'failed', errorMessage: 'declined' });

    // The ordinary path returns the failed result to the caller (existing API
    // shape) instead of throwing.
    const result: any = await ordinaryRefund();
    expect(result.success).toBe(false);

    const last = parsedWrites().at(-1);
    expect(last.refundIntent.executedAt).toBeNull();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('captures the refund id BEFORE finalization and keeps unrelated keys', async () => {
    stateRaw = { paymobTransactionId: '910001', provider: { id: 'pi_1' } };
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-1', status: 'processed', outcome: 'success' });

    const result = await ordinaryRefund();
    expect(result.success).toBe(true);

    const idWrite = parsedWrites().find((w) => w.refundIntent?.gatewayRefundId === 'prov-1');
    expect(idWrite).toBeTruthy();
    expect(idWrite.provider).toEqual({ id: 'pi_1' });
    expect(events.log.indexOf('write:prov-1')).toBeGreaterThan(-1);
    expect(events.log.indexOf('write:prov-1')).toBeLessThan(events.log.indexOf('finalize'));
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
  });

  it('never overwrites a different stored refund id', async () => {
    const existing = {
      opId: 'legacy-op', amount: 100, currency: 'EGP', type: 'full', priorRefundedCents: 0,
      status: 'confirmed', attempts: 1,
      executedAt: new Date(Date.now() - 120_000).toISOString(),
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), gatewayRefundId: 'prov-OLD',
    };
    stateRaw = { paymobTransactionId: '910001', refundIntent: existing };
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false });
    // Recovery path finalizes with the stored id preserved.
    const result = await ordinaryRefund();
    expect(result.idempotent).toBe(true);
    expect(mocks.refund).not.toHaveBeenCalled();
    // Finalization persists the completed intent (via finalizeRefund) and must
    // keep the stored provider id rather than replacing it.
    const persisted = JSON.parse(String(mocks.finalizeRefund.mock.calls[0][1]));
    expect(persisted.refundIntent.gatewayRefundId).toBe('prov-OLD');
    expect(persisted.refundIntent.status).toBe('completed');
  });

  it('does not finalize a success that carries no refund id', async () => {
    mocks.refund.mockResolvedValue({ success: true, refundId: '', status: 'processed', outcome: 'success' });

    const result = await ordinaryRefund();
    expect(result.success).toBe(true);
    const idWrites = parsedWrites().filter((w) => w.refundIntent?.gatewayRefundId);
    expect(idWrites).toHaveLength(0);
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
  });
});

describe('A-1/B-2 — allocation refund arm preservation and id capture', () => {
  it('preserves the arm for UNKNOWN and never re-issues', async () => {
    mocks.refund.mockResolvedValue({ success: false, refundId: '', status: 'pending', outcome: 'unknown', errorMessage: '429' });

    await expect(allocationRefund()).rejects.toThrow(/UNKNOWN provider outcome/);
    expect(mocks.refund).toHaveBeenCalledTimes(1);

    const writes = allocationWrites();
    const last = writes.at(-1);
    expect(last.allocRefunds['k-1'].executedAt).not.toBeNull();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('clears the allocation arm only for an authoritative failure', async () => {
    mocks.refund.mockResolvedValue({ success: false, refundId: '', status: 'failed', outcome: 'failed', errorMessage: 'invalid' });

    await expect(allocationRefund()).rejects.toThrow(/Gateway refund failed/);

    const last = allocationWrites().at(-1);
    expect(last.allocRefunds['k-1'].executedAt).toBeNull();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  });

  it('captures the refund id before allocation finalization and preserves other intents', async () => {
    const other = {
      opId: 'k-other', amount: 50, currency: 'EGP', type: 'partial', priorRefundedCents: 0,
      status: 'completed', attempts: 1, executedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), gatewayRefundId: 'prov-OTHER',
    };
    // M1/H1 — the durable state is re-read under the lock, so seed it in the
    // stateful store rather than overriding the lock mocks.
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-other': other } };
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-1', status: 'processed', outcome: 'success' });

    const result = await allocationRefund();
    expect(result.success).toBe(true);

    const last = allocationWrites().at(-1);
    expect(last.allocRefunds['k-1'].gatewayRefundId).toBe('prov-1');
    expect(last.allocRefunds['k-other']).toEqual(other);
    expect(events.log.indexOf('alloc-write:prov-1')).toBeLessThan(events.log.indexOf('finalize'));
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });

  it('keeps same-key retries idempotent after completion (no second provider call)', async () => {
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-1', status: 'processed', outcome: 'success' });

    const first = await allocationRefund();
    const second = await allocationRefund();

    expect(first.success).toBe(true);
    expect(second.idempotent).toBe(true);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
  });
});

describe('M1 — ordinary recovery uses the latest intent read under the row lock', () => {
  it('a newer COMPLETED intent written after T1 stops recovery before any provider call', async () => {
    // T1 writes the armed intent; a concurrent finalization then marks it
    // completed. The resolution loop must observe that under the lock.
    mocks.writeRefundIntent.mockImplementation(async (_id: number, json: string) => {
      stateRaw = JSON.parse(String(json));
      stateRaw.refundIntent = { ...stateRaw.refundIntent, status: 'completed', gatewayRefundId: 'prov-prior' };
    });

    const result = await ordinaryRefund();

    expect(result.idempotent).toBe(true);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.getRefundState).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('an already-completed latest intent prevents a provider refund entirely', async () => {
    stateRaw = {
      paymobTransactionId: '910001',
      refundIntent: {
        opId: 'op-prior', amount: 100, currency: 'EGP', type: 'full', priorRefundedCents: 0,
        status: 'completed', attempts: 1, executedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), gatewayRefundId: 'prov-prior',
      },
    };

    const result = await ordinaryRefund();

    expect(result.idempotent).toBe(true);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('fails closed when the durable intent is missing at recovery time', async () => {
    // T1 reports success but the durable write is lost: recovery must not
    // authorize a provider refund from the pre-lock in-memory intent.
    mocks.writeRefundIntent.mockImplementation(async () => { /* simulate lost write */ });

    await expect(ordinaryRefund()).rejects.toThrow(/durable refund intent is missing/);
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('keeps unknown provider outcomes fail-closed after the locked re-read', async () => {
    mocks.refund.mockResolvedValue({ success: false, refundId: '', status: 'pending', outcome: 'unknown', errorMessage: 'timeout' });

    await expect(ordinaryRefund()).rejects.toThrow(/UNKNOWN provider outcome/);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.writeRefundIntent.mock.calls.at(-1)?.[1]).toContain('"executedAt"');
    const last = parsedWrites().at(-1);
    expect(last.refundIntent.executedAt).not.toBeNull();
  });
});

describe('M1-L1 — includeAllocations is derived from the locked row', () => {
  function staleIntentFixture() {
    const past = new Date(Date.now() - 120_000).toISOString();
    return {
      opId: 'op-stale', amount: 100, currency: 'EGP', type: 'full', priorRefundedCents: 0,
      status: 'confirmed', attempts: 1, executedAt: past,
      createdAt: past, updatedAt: past, gatewayRefundId: null,
    };
  }

  it('uses the LOCKED booking_series value even when the pre-loop payment says otherwise', async () => {
    const stale = staleIntentFixture();
    mocks.findById.mockResolvedValue(row({ reference_type: 'booking' }, { refundIntent: stale }));
    mocks.lockById.mockResolvedValue(row({ reference_type: 'booking_series' }, { refundIntent: stale }));
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false });
    mocks.allocSumRefunded.mockResolvedValue(0);

    const result = await ordinaryRefund();

    expect(result.idempotent).toBe(true);
    // includeAllocations came from the locked row → the allocation total is read.
    expect(mocks.allocSumRefunded).toHaveBeenCalled();
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
  });

  it('uses the LOCKED non-series value even when the pre-loop payment says booking_series', async () => {
    const stale = staleIntentFixture();
    mocks.findById.mockResolvedValue(row({ reference_type: 'booking_series' }, { refundIntent: stale }));
    mocks.lockById.mockResolvedValue(row({ reference_type: 'booking' }, { refundIntent: stale }));
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 10000, isFullyRefunded: false });
    mocks.allocSumRefunded.mockResolvedValue(0);

    const result = await ordinaryRefund();

    expect(result.idempotent).toBe(true);
    // includeAllocations is false from the locked row → no allocation total read.
    expect(mocks.allocSumRefunded).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
  });
});

describe('F-1 — a COMPLETED allocation intent can never be re-armed', () => {
  function completedAllocationIntent(overrides: Record<string, unknown> = {}) {
    const past = new Date(Date.now() - 120_000).toISOString();
    return {
      opId: 'k-1', amount: 100, currency: 'EGP', type: 'partial',
      priorRefundedCents: 0, status: 'completed', attempts: 1,
      executedAt: past, createdAt: past, updatedAt: past,
      gatewayRefundId: 'prov-1',
      ...overrides,
    };
  }

  const op = {
    paymentId: PAYMENT_ID,
    allocationId: ALLOC_ID,
    idempotencyKey: 'k-1',
    gatewayRef: '810001',
    transactionId: '910001',
    amount: 100,
    amountCents: 10000,
    reason: 'f1',
    traceId: 'trace-f1',
    currency: 'EGP',
    seriesId: 77,
    paymentAmount: 1000,
  };

  const executeAllocation = (stale: any) =>
    (new PaymentService() as any)._executeAllocationRefund(op, stale);

  it('returns idempotent without re-arming, re-stamping or calling the gateway', async () => {
    const done = completedAllocationIntent();
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-1': done } };

    const result = await executeAllocation({ ...done, status: 'confirmed', gatewayRefundId: null });

    expect(result).toEqual({
      result: {
        success: true,
        idempotent: true,
        refundId: `existing_refund_${PAYMENT_ID}`,
        paymentId: PAYMENT_ID,
      },
    });
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.allocFindByIdForUpdate).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
    // attempts / executedAt / status were not touched.
    expect(stateRaw.allocRefunds['k-1']).toEqual(done);
  });

  it('uses the freshly locked state, not the caller-supplied stale intent', async () => {
    const done = completedAllocationIntent();
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-1': done } };
    // The caller's object still says "confirmed" — a stale recovery snapshot.
    const stale = { ...done, status: 'confirmed', attempts: 0, executedAt: null, gatewayRefundId: null };

    const result = await executeAllocation(stale);

    expect(result.result.idempotent).toBe(true);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(stateRaw.allocRefunds['k-1'].status).toBe('completed');
    expect(stateRaw.allocRefunds['k-1'].attempts).toBe(1);
  });

  it('a stale pre-lock snapshot cannot override the completed database state', async () => {
    const done = completedAllocationIntent();
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-1': done } };
    const stale = { ...done, status: 'confirmed', gatewayRefundId: null };
    // The pre-lock snapshot is stale (confirmed); the locked state is completed.
    mocks.findById.mockResolvedValue(
      row({}, { paymobTransactionId: '910001', allocRefunds: { 'k-1': stale } }),
    );
    mocks.getRefundState.mockResolvedValue({ outcome: 'not_refunded', refundedCents: 0 });

    const result: any = await allocationRefund();

    expect(result).toMatchObject({ success: true, idempotent: true });
    // F-2 — the locked re-read short-circuits before the provider lookup.
    expect(mocks.getRefundState).not.toHaveBeenCalled();
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
    expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  });

  it('still executes a confirmed intent that is not completed', async () => {
    const confirmed = completedAllocationIntent({ status: 'confirmed', gatewayRefundId: null });
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-1': confirmed } };
    mocks.getRefundState.mockResolvedValue({ outcome: 'not_refunded', refundedCents: 0 });
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-2', status: 'processed', outcome: 'success' });

    const result: any = await allocationRefund();

    expect(result.success).toBe(true);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.markAllocationRefunded).toHaveBeenCalledTimes(1);
    expect(stateRaw.allocRefunds['k-1'].status).toBe('completed');
  });

  it('still executes an initiated intent', async () => {
    const initiated = completedAllocationIntent({
      status: 'initiated', executedAt: null, attempts: 0, gatewayRefundId: null,
    });
    stateRaw = { paymobTransactionId: '910001', allocRefunds: { 'k-1': initiated } };
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-3', status: 'processed', outcome: 'success' });

    const result: any = await allocationRefund();

    expect(result.success).toBe(true);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(stateRaw.allocRefunds['k-1'].status).toBe('completed');
    expect(stateRaw.allocRefunds['k-1'].attempts).toBe(1);
  });

  it('leaves the ordinary (non-allocation) card refund path unchanged', async () => {
    const initiated = {
      opId: 'legacy-op', amount: 100, currency: 'EGP', type: 'full', priorRefundedCents: 0,
      status: 'initiated', attempts: 0, executedAt: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), gatewayRefundId: null,
    };
    stateRaw = { paymobTransactionId: '910001', refundIntent: initiated };
    mocks.refund.mockResolvedValue({ success: true, refundId: 'prov-card', status: 'processed', outcome: 'success' });

    const result: any = await ordinaryRefund();

    expect(result.success).toBe(true);
    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.finalizeRefund).toHaveBeenCalledTimes(1);
    expect(mocks.allocFindByIdForUpdate).not.toHaveBeenCalled();
    const persisted = JSON.parse(String(mocks.finalizeRefund.mock.calls[0][1]));
    expect(persisted.refundIntent.status).toBe('completed');
  });
});
