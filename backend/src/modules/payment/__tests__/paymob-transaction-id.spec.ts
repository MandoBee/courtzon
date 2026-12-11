import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * PY-01 / PY-10 — Paymob ORDER id vs TRANSACTION id (mock-only).
 *
 * Confirmed provider contract:
 *   - the transaction callback's `obj.id`        → the Paymob TRANSACTION id;
 *   - the transaction callback's `obj.order.id`  → the Paymob ORDER id;
 *   - the refund endpoint requires `transaction_id` — the order id is NEVER
 *     substituted, inferred, or used as a fallback.
 *
 * No database, Redis, network or provider call happens here: MySQL, Redis, the
 * command pipeline and the gateway are mocked. The fake executor models only the
 * JSON-merge/conditional semantics the repository relies on; it proves nothing
 * about real InnoDB concurrency (see the outstanding MySQL test).
 */

const mocks = vi.hoisted(() => ({
  verifyWebhook: vi.fn(),
  refund: vi.fn(),
  getRefundState: vi.fn(),
  findByGatewayRef: vi.fn(),
  findByWebhookCorrelation: vi.fn(),
  persistGatewayReference: vi.fn(),
  lockByGatewayRef: vi.fn(),
  lockById: vi.fn(),
  findById: vi.fn(),
  markOutcome: vi.fn(),
  findOutcomeProjection: vi.fn(),
  writeRefundIntent: vi.fn(),
  finalizeRefund: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
}));

const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({
    get: vi.fn(async () => null),
    set: vi.fn(async () => 'OK'),
    ping: vi.fn(async () => 'PONG'),
  }),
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
    verifyWebhook: mocks.verifyWebhook,
    refund: mocks.refund,
    getRefundState: mocks.getRefundState,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    paymentRepository: {
      // Pure helpers (readGatewayTransactionId / writeGatewayTransactionId /
      // readRefundIntent / writeGatewayResponse / newRefundIntent) stay REAL.
      ...actual.paymentRepository,
      // DB/query-bound methods are stubbed.
      findByGatewayRef: mocks.findByGatewayRef,
      findByWebhookCorrelation: mocks.findByWebhookCorrelation,
      persistGatewayReference: mocks.persistGatewayReference,
      lockByGatewayRef: mocks.lockByGatewayRef,
      lockById: mocks.lockById,
      findById: mocks.findById,
    },
  };
});
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    writeRefundIntent: mocks.writeRefundIntent,
    finalizeRefund: mocks.finalizeRefund,
  },
}));

import { PaymentService } from '../application/payment.service.js';
import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';

const ORDER_ID = 555001;
const TXN_ID = 777001;

const CALLBACK = {
  type: 'TRANSACTION',
  obj: {
    id: TXN_ID,
    pending: false,
    success: true,
    order: { id: ORDER_ID, merchant_order_id: 'booking_42_1700000000000' },
    created_at: '2026-12-11T00:00:00.000Z',
    amount_cents: 25000,
  },
};

function callbackWithTransactionId(transactionId: number | string) {
  return { obj: { ...CALLBACK.obj, id: transactionId } };
}

function paymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 901,
    user_id: 1,
    gateway_reference: String(ORDER_ID),
    reference_type: 'booking',
    reference_id: 42,
    order_id: null,
    booking_id: 42,
    amount: '250.00',
    currency: 'EGP',
    payment_method: 'card',
    payment_status: 'pending',
    trace_id: 'trace-1',
    gateway_response: JSON.stringify({ provider: { id: 'pi_1', intention_order_id: ORDER_ID } }),
    ...overrides,
  };
}

/** Every UPDATE that records the transaction id (identified by its JSON path). */
function transactionIdWrites() {
  return db.execute.mock.calls.filter((call: any[]) => String(call[0]).includes('paymobTransactionId'));
}

function storedTransactionIds(): string[] {
  return transactionIdWrites().map((call: any[]) => String(call[1][0]));
}

/**
 * Minimal executor that models the repository's conditional JSON merge:
 * writes only when the stored value is an object without `paymobTransactionId`;
 * otherwise reports 0 affected rows (the repository then re-reads).
 */
function installFakeGatewayJson(initial: Record<string, unknown> | null, options: { missing?: boolean } = {}) {
  const store: { raw: Record<string, unknown> | null } = { raw: initial };
  db.execute.mockImplementation(async (sql: string, params: any[]) => {
    const s = String(sql);
    if (s.includes('UPDATE')) {
      if (options.missing) return [{ affectedRows: 0 }, []];
      const current = store.raw;
      const isObject = current === null
        || (typeof current === 'object' && current !== null && !Array.isArray(current));
      const hasId = !!current && typeof current === 'object' && (current as any).paymobTransactionId != null;
      if (!isObject || hasId) return [{ affectedRows: 0 }, []];
      store.raw = { ...(current ?? {}), paymobTransactionId: String(params[0]) };
      return [{ affectedRows: 1 }, []];
    }
    if (options.missing) return [[], []];
    return [[{ gateway_response: store.raw === null ? null : JSON.stringify(store.raw) }], []];
  });
  return store;
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.verifyWebhook.mockResolvedValue(true);
  mocks.findByGatewayRef.mockImplementation(async (ref: unknown) =>
    String(ref) === String(ORDER_ID) ? paymentRow() : null);
  mocks.findByWebhookCorrelation.mockResolvedValue(null);
  mocks.lockByGatewayRef.mockResolvedValue(paymentRow());
  mocks.lockById.mockResolvedValue(paymentRow());
  mocks.findById.mockResolvedValue(paymentRow());
  mocks.markOutcome.mockResolvedValue({ affectedRows: 1 });
  mocks.findOutcomeProjection.mockResolvedValue([paymentRow({ payment_status: 'paid' })]);
  mocks.writeRefundIntent.mockResolvedValue(undefined);
  mocks.finalizeRefund.mockResolvedValue({ affectedRows: 1 });
  mocks.refund.mockResolvedValue({ success: true, refundId: 'ref-1', status: 'processed' });
  mocks.withTransaction.mockImplementation(async (fn: any) => fn(db));

  db.execute.mockResolvedValue([{ affectedRows: 1 }, []]);
  db.query.mockResolvedValue([[], []]);
});

describe('PY-10 — transaction callback: both identifiers are kept distinct', () => {
  it('stores obj.id as the TRANSACTION id and keeps obj.order.id as the order reference', async () => {
    const service = new PaymentService();

    await service.handleWebhook(CALLBACK, 'signature');

    // Correlation uses the ORDER id only.
    expect(mocks.findByGatewayRef).toHaveBeenCalledWith(String(ORDER_ID));
    expect(mocks.findByGatewayRef).not.toHaveBeenCalledWith(String(TXN_ID));

    // The order reference is not replaced by the transaction id.
    expect(mocks.persistGatewayReference).not.toHaveBeenCalled();

    // The transaction id is persisted into the existing gateway_response JSON.
    expect(storedTransactionIds()).toEqual([String(TXN_ID)]);
  });

  it('preserves every unrelated gateway_response key when recording the transaction id', async () => {
    const store = installFakeGatewayJson({
      provider: { id: 'pi_1', intention_order_id: ORDER_ID },
      refundIntent: { opId: 'op-1', amount: 5 },
    });
    const service = new PaymentService();

    await service.handleWebhook(CALLBACK, 'signature');

    expect(store.raw).toMatchObject({
      paymobTransactionId: String(TXN_ID),
      provider: { id: 'pi_1', intention_order_id: ORDER_ID },
      refundIntent: { opId: 'op-1', amount: 5 },
    });
  });

  it('still processes the payment outcome in the same transaction', async () => {
    const service = new PaymentService();

    await service.handleWebhook(CALLBACK, 'signature');

    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
    expect(mocks.emit).toHaveBeenCalledWith('payment:succeeded', expect.objectContaining({ paymentId: 901 }), undefined, expect.anything());
  });

  it('never overwrites an already-recorded transaction id (duplicate/replayed callback)', async () => {
    const store = installFakeGatewayJson({ paymobTransactionId: String(TXN_ID) });
    const service = new PaymentService();
    mocks.lockByGatewayRef.mockResolvedValue(
      paymentRow({ payment_status: 'paid', gateway_response: JSON.stringify({ paymobTransactionId: String(TXN_ID) }) }),
    );
    mocks.markOutcome.mockResolvedValue({ affectedRows: 0 });

    await service.handleWebhook(CALLBACK, 'signature');

    expect(store.raw).toEqual({ paymobTransactionId: String(TXN_ID) });
  });

  it('keeps the FIRST id when a later callback carries a DIFFERENT transaction id', async () => {
    // First delivery records TXN_ID.
    const store = installFakeGatewayJson({ provider: { id: 'pi_1' } });
    const service = new PaymentService();
    await service.handleWebhook(CALLBACK, 'signature');
    expect(store.raw?.paymobTransactionId).toBe(String(TXN_ID));

    // Second delivery (different transaction id) must not replace it.
    mocks.lockByGatewayRef.mockResolvedValue(
      paymentRow({ payment_status: 'paid', gateway_response: JSON.stringify(store.raw) }),
    );
    mocks.markOutcome.mockResolvedValue({ affectedRows: 0 });

    await service.handleWebhook(callbackWithTransactionId(888001), 'signature');

    expect(store.raw?.paymobTransactionId).toBe(String(TXN_ID));
  });

  it('fails safe on an ambiguous callback whose obj.id equals the order id (no id recorded)', async () => {
    const store = installFakeGatewayJson({ provider: { id: 'pi_1' } });
    const service = new PaymentService();

    await service.handleWebhook(callbackWithTransactionId(ORDER_ID), 'signature');

    expect(store.raw).toEqual({ provider: { id: 'pi_1' } });
  });

  it('records the id when gateway_response is NULL', async () => {
    const store = installFakeGatewayJson(null);
    const service = new PaymentService();

    await service.handleWebhook(CALLBACK, 'signature');

    expect(store.raw).toEqual({ paymobTransactionId: String(TXN_ID) });
  });

  it('does not corrupt a legacy non-object gateway_response and still processes the outcome', async () => {
    // A legacy JSON array cannot be merged without losing data → no write.
    const arrayRow = paymentRow({ gateway_response: JSON.stringify([{ id: 'legacy' }]) });
    mocks.lockByGatewayRef.mockResolvedValue(arrayRow);
    installFakeGatewayJson([{ id: 'legacy' }] as any);

    const service = new PaymentService();
    await service.handleWebhook(CALLBACK, 'signature');

    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
  });
});

describe('PY-01-C — persisted transaction id read/write helpers', () => {
  it('reads only a non-empty string (never coerces an order id or a number)', () => {
    expect(paymentRepository.readGatewayTransactionId(JSON.stringify({ paymobTransactionId: ' 910001 ' }))).toBe('910001');
    expect(paymentRepository.readGatewayTransactionId(null)).toBeNull();
    expect(paymentRepository.readGatewayTransactionId('')).toBeNull();
    expect(paymentRepository.readGatewayTransactionId('{}')).toBeNull();
    expect(paymentRepository.readGatewayTransactionId(JSON.stringify({ paymobTransactionId: '   ' }))).toBeNull();
    expect(paymentRepository.readGatewayTransactionId(JSON.stringify({ paymobTransactionId: 910001 }))).toBeNull();
    expect(paymentRepository.readGatewayTransactionId('not-json')).toBeNull();
  });

  it('rejects a non-integer id before touching the database', async () => {
    await expect(paymentRepository.writeGatewayTransactionId(901, 'abc', db as any)).resolves.toBe('invalid');
    await expect(paymentRepository.writeGatewayTransactionId(901, '0', db as any)).resolves.toBe('invalid');
    await expect(paymentRepository.writeGatewayTransactionId(901, '00123', db as any)).resolves.toBe('invalid');
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('writes once and merges into the existing payload without dropping other keys', async () => {
    const store = installFakeGatewayJson({
      provider: { id: 'pi_1' },
      refundIntent: { opId: 'op-1', amount: 5 },
    });

    const wrote = await paymentRepository.writeGatewayTransactionId(901, '910001', db as any);

    expect(wrote).toBe('written');
    expect(store.raw).toMatchObject({
      paymobTransactionId: '910001',
      provider: { id: 'pi_1' },
      refundIntent: { opId: 'op-1', amount: 5 },
    });
  });

  it('is first-write-wins: an existing id is never replaced', async () => {
    const store = installFakeGatewayJson({ paymobTransactionId: '111' });

    const wrote = await paymentRepository.writeGatewayTransactionId(901, '222', db as any);

    expect(wrote).toBe('already_recorded');
    expect(store.raw).toEqual({ paymobTransactionId: '111' });
  });

  it('creates the JSON object when the stored value is NULL', async () => {
    const store = installFakeGatewayJson(null);

    const wrote = await paymentRepository.writeGatewayTransactionId(901, '910001', db as any);

    expect(wrote).toBe('written');
    expect(store.raw).toEqual({ paymobTransactionId: '910001' });
  });

  it('refuses a lossy merge over a non-object payload', async () => {
    const store = installFakeGatewayJson([{ id: 'legacy' }] as any);

    const wrote = await paymentRepository.writeGatewayTransactionId(901, '910001', db as any);

    expect(wrote).toBe('unsupported_shape');
    expect(store.raw).toEqual([{ id: 'legacy' }]);
  });

  it('reports a missing payment row distinctly from an already-recorded id', async () => {
    installFakeGatewayJson(null, { missing: true });

    const wrote = await paymentRepository.writeGatewayTransactionId(901, '910001', db as any);

    expect(wrote).toBe('missing_row');
  });

  it('issues a conditional update (SQL-level first-write-wins, not only in memory)', async () => {
    installFakeGatewayJson({ provider: { id: 'pi_1' } });

    await paymentRepository.writeGatewayTransactionId(901, '910001', db as any);

    const sql = String(transactionIdWrites()[0][0]);
    expect(sql).toContain("JSON_EXTRACT(gateway_response, '$.paymobTransactionId') IS NULL");
    expect(sql).toContain('JSON_SET');
  });
});

describe('PY-01 — refund uses the transaction id, never the order reference', () => {
  it('sends the stored transaction id to the gateway refund API', async () => {
    const paid = paymentRow({
      payment_status: 'paid',
      gateway_response: JSON.stringify({ paymobTransactionId: String(TXN_ID) }),
    });
    // M1 — the resolution loop re-reads the intent under the row lock, so the
    // mock must model DB persistence of writeRefundIntent.
    let stored = JSON.parse(paid.gateway_response);
    mocks.lockById.mockImplementation(async () => ({ ...paid, gateway_response: JSON.stringify(stored) }));
    mocks.findById.mockImplementation(async () => ({ ...paid, gateway_response: JSON.stringify(stored) }));
    mocks.writeRefundIntent.mockImplementation(async (_id: number, json: string) => {
      stored = JSON.parse(String(json));
    });

    const service = new PaymentService();
    const result = await service.refund(901, 100, 'customer request');

    expect(mocks.refund).toHaveBeenCalledTimes(1);
    expect(mocks.refund).toHaveBeenCalledWith({
      transactionId: String(TXN_ID),
      amount: 100,
      reason: 'customer request',
    });
    expect(mocks.refund).not.toHaveBeenCalledWith(
      expect.objectContaining({ transactionId: String(ORDER_ID) }),
    );
    expect(result.success).toBe(true);
  });

  it('fails closed — no gateway call, no refund intent — when only the order reference exists', async () => {
    const paidWithoutTxn = paymentRow({ payment_status: 'paid', gateway_response: null });
    mocks.findById.mockResolvedValue(paidWithoutTxn);
    mocks.lockById.mockResolvedValue(paidWithoutTxn);

    const service = new PaymentService();

    await expect(service.refund(901, 100, 'no txn id')).rejects.toThrow(/TRANSACTION id is not recorded/);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(mocks.writeRefundIntent).not.toHaveBeenCalled();
  });

  it('keeps the already-refunded idempotent path free of any gateway call', async () => {
    const refunded = paymentRow({ payment_status: 'refunded', gateway_response: null });
    mocks.findById.mockResolvedValue(refunded);
    mocks.lockById.mockResolvedValue(refunded);

    const service = new PaymentService();
    const result = await service.refund(901, 100, 'already done');

    expect(result).toMatchObject({ success: true, idempotent: true });
    expect(mocks.refund).not.toHaveBeenCalled();
  });

  it('keeps the refund-STATE lookup on the ORDER reference (never the transaction id)', async () => {
    const staleIntent = {
      opId: 'op-stale',
      amount: 100,
      currency: 'EGP',
      type: 'full',
      priorRefundedCents: 0,
      status: 'confirmed',
      attempts: 1,
      executedAt: new Date(Date.now() - 120_000).toISOString(),
      createdAt: new Date(Date.now() - 180_000).toISOString(),
      updatedAt: new Date(Date.now() - 120_000).toISOString(),
      gatewayRefundId: null,
    };
    const paid = paymentRow({
      payment_status: 'paid',
      gateway_response: JSON.stringify({ paymobTransactionId: String(TXN_ID), refundIntent: staleIntent }),
    });
    mocks.findById.mockResolvedValue(paid);
    mocks.lockById.mockResolvedValue(paid);
    mocks.getRefundState.mockResolvedValue({ outcome: 'refunded', refundedCents: 10000, isFullyRefunded: true });

    const service = new PaymentService();
    const result = await service.refund(901, 100, 'recover stale');

    expect(mocks.getRefundState).toHaveBeenCalledTimes(1);
    expect(mocks.getRefundState).toHaveBeenCalledWith(String(ORDER_ID));
    expect(mocks.getRefundState).not.toHaveBeenCalledWith(String(TXN_ID));
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: true, idempotent: true });
  });
});
