import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Round 2.2 — Paymob transaction classification and refund quarantine
 * (R2-1..R2-4, R2-7), mock-only.
 *
 * Evidence base: the official Transaction POST HMAC contract confirmed in
 * Round 2.1. Only SIGNED values classify a callback:
 *   is_refunded / is_voided / is_capture / has_parent_transaction.
 * `is_refund` and `parent_transaction` are NOT signed and can only make an
 * otherwise unclassifiable payload ambiguous.
 *
 * The handler acknowledges and quarantines every non-charge callback: no
 * payment / allocation / refund / accounting mutation, no provider request and
 * no replay marker. The provider contract available to this repository cannot
 * identify the local refund intent, so automatic reconciliation would guess.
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
  markRefundedById: vi.fn(),
  markAllocationRefunded: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
  redisGet: vi.fn(),
  redisSet: vi.fn(),
}));

const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ get: mocks.redisGet, set: mocks.redisSet }),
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
vi.mock('../../booking/infrastructure/repositories/payment-allocation.repository.js', () => ({
  paymentAllocationRepository: {
    findByIdForUpdate: vi.fn(),
    sumRefundedByPayment: vi.fn(),
    findByPayment: vi.fn(async () => []),
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    paymentRepository: {
      ...actual.paymentRepository,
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
    markRefundedById: mocks.markRefundedById,
    markAllocationRefunded: mocks.markAllocationRefunded,
  },
}));

import { PaymentService } from '../application/payment.service.js';
import { classifyPaymobWebhookTransaction } from '../domain/paymob-webhook-classification.js';

const ORDER_ID = 555001;
const TXN_ID = 777001;

/** A complete refund callback using only values from the signed contract. */
const REFUND_CALLBACK = {
  type: 'TRANSACTION',
  obj: {
    id: 888001,
    is_refunded: true,
    has_parent_transaction: true,
    parent_transaction: TXN_ID,
    is_voided: false,
    is_capture: false,
    pending: false,
    success: true,
    order: { id: ORDER_ID, merchant_order_id: 'booking_42_x' },
    amount_cents: 10000,
    currency: 'EGP',
    created_at: '2026-12-11T00:00:00.000Z',
  },
};

const CHARGE_CALLBACK = {
  type: 'TRANSACTION',
  obj: {
    id: TXN_ID,
    is_refunded: false,
    is_voided: false,
    is_capture: false,
    has_parent_transaction: false,
    pending: false,
    success: true,
    order: { id: ORDER_ID, merchant_order_id: 'booking_42_x' },
    amount_cents: 25000,
    currency: 'EGP',
    created_at: '2026-12-11T00:00:00.000Z',
  },
};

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
    gateway_response: JSON.stringify({ paymobTransactionId: String(TXN_ID) }),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verifyWebhook.mockResolvedValue(true);
  mocks.redisGet.mockResolvedValue(null);
  mocks.redisSet.mockResolvedValue('OK');
  mocks.findByGatewayRef.mockImplementation(async (ref: unknown) => (String(ref) === String(ORDER_ID) ? paymentRow() : null));
  mocks.lockByGatewayRef.mockResolvedValue(paymentRow());
  mocks.findById.mockResolvedValue(paymentRow());
  mocks.markOutcome.mockResolvedValue({ affectedRows: 1 });
  mocks.findOutcomeProjection.mockResolvedValue([paymentRow({ payment_status: 'paid' })]);
  mocks.withTransaction.mockImplementation(async (fn: any) => fn(db));
  db.execute.mockResolvedValue([{ affectedRows: 1 }, []]);
  db.query.mockResolvedValue([[], []]);
});

const service = () => new PaymentService();

function expectNoFinancialSideEffects() {
  expect(mocks.markOutcome).not.toHaveBeenCalled();
  expect(mocks.writeRefundIntent).not.toHaveBeenCalled();
  expect(mocks.finalizeRefund).not.toHaveBeenCalled();
  expect(mocks.markRefundedById).not.toHaveBeenCalled();
  expect(mocks.markAllocationRefunded).not.toHaveBeenCalled();
  expect(mocks.refund).not.toHaveBeenCalled();
  expect(mocks.getRefundState).not.toHaveBeenCalled();
  expect(mocks.emit).not.toHaveBeenCalled();
  expect(mocks.withTransaction).not.toHaveBeenCalled();
}

describe('R2-1..R2-4 — non-charge callbacks are quarantined, never applied', () => {
  it('quarantines a refund callback classified by the signed is_refunded flag', async () => {
    const result: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');

    expect(result.received).toBe(true);
    expect(result.note).toMatch(/quarantined/);
    expect(result.quarantine).toMatchObject({
      kind: 'refund',
      reason: null,
      transactionId: '888001',
      parentTransactionId: String(TXN_ID),
      amountCents: 10000,
      currency: 'EGP',
      pending: false,
      failed: false,
      signed: {
        isRefunded: true,
        isVoided: false,
        isCapture: false,
        hasParentTransaction: true,
      },
    });
    expectNoFinancialSideEffects();
    // Quarantine happens BEFORE any local correlation: no payment is matched.
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
  });

  it('does not fall through to the charge path for a malformed refund payload (is_refund only)', async () => {
    const malformed = {
      obj: {
        id: 888002,
        is_refund: true,
        parent_transaction: TXN_ID,
        pending: false,
        success: true,
        order: { id: ORDER_ID },
        amount_cents: 5000,
        currency: 'EGP',
      },
    };

    const result: any = await service().handleWebhook(malformed, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'ambiguous', transactionId: '888002' });
    expect(result.quarantine.reason).toMatch(/unsigned/);
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines a payload carrying only parent_transaction as ambiguous', async () => {
    const onlyParent = { obj: { id: 888003, parent_transaction: TXN_ID, success: true, order: { id: ORDER_ID } } };

    const result: any = await service().handleWebhook(onlyParent, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'ambiguous', parentTransactionId: String(TXN_ID) });
    expect(result.quarantine.reason).toMatch(/unsigned/);
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines a Void callback and never marks the payment paid', async () => {
    const voidCb = { obj: { ...CHARGE_CALLBACK.obj, is_voided: true } };

    const result: any = await service().handleWebhook(voidCb, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'void' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines a Capture child callback and never marks the payment paid', async () => {
    const captureCb = {
      obj: {
        ...CHARGE_CALLBACK.obj,
        id: 888004,
        is_capture: true,
        has_parent_transaction: true,
        parent_transaction: TXN_ID,
      },
    };

    const result: any = await service().handleWebhook(captureCb, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'capture', transactionId: '888004' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines contradictory signed indicators as ambiguous', async () => {
    const contradictory = { obj: { ...REFUND_CALLBACK.obj, is_voided: true } };

    const result: any = await service().handleWebhook(contradictory, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'ambiguous' });
    expect(result.quarantine.reason).toMatch(/contradictory/);
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines a child transaction without a signed kind indicator', async () => {
    const child = {
      obj: { ...CHARGE_CALLBACK.obj, id: 888005, has_parent_transaction: true, parent_transaction: TXN_ID },
    };

    const result: any = await service().handleWebhook(child, 'sig');

    expect(result.quarantine).toMatchObject({ kind: 'ambiguous' });
    expect(result.quarantine.reason).toMatch(/child transaction/);
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('never reconciles a refund against a local intent, even when one exists', async () => {
    const completed = {
      opId: 'op-1', amount: 100, currency: 'EGP', type: 'partial', priorRefundedCents: 0,
      status: 'completed', attempts: 1, executedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), gatewayRefundId: 'prov-1',
    };
    const row = paymentRow({
      gateway_response: JSON.stringify({ paymobTransactionId: String(TXN_ID), allocRefunds: { 'k-1': completed } }),
    });
    mocks.lockByGatewayRef.mockResolvedValue(row);
    mocks.findById.mockResolvedValue(row);

    const result: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');

    expect(result.quarantine.kind).toBe('refund');
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('quarantines a refund whose amount/currency do not match anything locally', async () => {
    const mismatched = { obj: { ...REFUND_CALLBACK.obj, amount_cents: 1, currency: 'USD' } };
    const result: any = await service().handleWebhook(mismatched, 'sig');

    expect(result.quarantine).toMatchObject({ amountCents: 1, currency: 'USD', kind: 'refund' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('is idempotent under duplicate delivery (identical result, no state change)', async () => {
    const a: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');
    const b: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');

    expect(b).toEqual(a);
    expectNoFinancialSideEffects();
  });

  it('handles concurrent duplicate deliveries without any state change', async () => {
    const [a, b]: any[] = await Promise.all([
      service().handleWebhook(REFUND_CALLBACK, 'sig'),
      service().handleWebhook(REFUND_CALLBACK, 'sig'),
    ]);

    expect(a.quarantine).toEqual(b.quarantine);
    expectNoFinancialSideEffects();
  });

  it('quarantines repeated partial refund notifications independently', async () => {
    const first = { obj: { ...REFUND_CALLBACK.obj, id: 888101, amount_cents: 4000 } };
    const second = { obj: { ...REFUND_CALLBACK.obj, id: 888102, amount_cents: 6000 } };

    const a: any = await service().handleWebhook(first, 'sig');
    const b: any = await service().handleWebhook(second, 'sig');

    expect(a.quarantine).toMatchObject({ transactionId: '888101', amountCents: 4000, kind: 'refund' });
    expect(b.quarantine).toMatchObject({ transactionId: '888102', amountCents: 6000, kind: 'refund' });
    expectNoFinancialSideEffects();
  });

  it('writes no replay marker for a quarantined callback, so a later delivery is not answered duplicate (R2-7)', async () => {
    const result: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');

    expect(result.received).toBe(true);
    expect(mocks.redisSet).not.toHaveBeenCalled();

    // A second delivery is processed (quarantined again), never "duplicate".
    const again: any = await service().handleWebhook(REFUND_CALLBACK, 'sig');
    expect(again.note).toMatch(/quarantined/);
    expect(mocks.redisGet).not.toHaveBeenCalled();
  });

  it('rejects an invalid refund HMAC before any classification or processing', async () => {
    mocks.verifyWebhook.mockResolvedValue(false);

    await expect(service().handleWebhook(REFUND_CALLBACK, 'bad')).rejects.toThrow(/Invalid webhook signature/);

    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expectNoFinancialSideEffects();
  });

  it('rejects a refund callback with a missing HMAC', async () => {
    mocks.verifyWebhook.mockResolvedValue(false);

    await expect(service().handleWebhook(REFUND_CALLBACK, '')).rejects.toThrow(/Invalid webhook signature/);
    expect(mocks.verifyWebhook).toHaveBeenCalledWith(REFUND_CALLBACK, '');
    expectNoFinancialSideEffects();
  });
});

describe('R2-2/R2-3 — charge callbacks keep their existing behaviour', () => {
  it('still processes a charge callback whose signed indicators are all false', async () => {
    const result: any = await service().handleWebhook(CHARGE_CALLBACK, 'sig');

    expect(result).toMatchObject({ idempotent: false });
    expect(mocks.findByGatewayRef).toHaveBeenCalledWith(String(ORDER_ID));
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
    expect(mocks.emit).toHaveBeenCalledWith(
      'payment:succeeded',
      expect.objectContaining({ paymentId: 901 }),
      undefined,
      expect.anything(),
    );
  });

  it('still processes a charge callback that omits the classification flags entirely', async () => {
    const legacy = { obj: { id: TXN_ID, success: true, pending: false, order: { id: ORDER_ID } } };
    const result: any = await service().handleWebhook(legacy, 'sig');

    expect(result).toMatchObject({ idempotent: false });
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
  });
});

describe('classifyPaymobWebhookTransaction — signed-field matrix', () => {
  it('treats a payload with all signed indicators false as a charge', () => {
    expect(classifyPaymobWebhookTransaction({
      is_refunded: false, is_voided: false, is_capture: false, has_parent_transaction: false,
    }).kind).toBe('charge');
  });

  it('treats a payload without any indicator as a charge (legacy callbacks)', () => {
    expect(classifyPaymobWebhookTransaction({ id: 1, success: true }).kind).toBe('charge');
  });

  it('classifies is_refunded=true as a refund (string form included)', () => {
    expect(classifyPaymobWebhookTransaction({ is_refunded: true }).kind).toBe('refund');
    expect(classifyPaymobWebhookTransaction({ is_refunded: 'true' }).kind).toBe('refund');
  });

  it('classifies is_voided=true as a void', () => {
    expect(classifyPaymobWebhookTransaction({ is_voided: true }).kind).toBe('void');
  });

  it('classifies is_capture=true with a parent transaction as a capture', () => {
    expect(classifyPaymobWebhookTransaction({ is_capture: true, has_parent_transaction: true }).kind).toBe('capture');
  });

  it('keeps a capture without a parent transaction ambiguous', () => {
    expect(classifyPaymobWebhookTransaction({ is_capture: true }).kind).toBe('ambiguous');
  });

  it('never treats has_parent_transaction alone as a refund', () => {
    const result = classifyPaymobWebhookTransaction({ has_parent_transaction: true, parent_transaction: 123 });
    expect(result.kind).toBe('ambiguous');
    expect(result.reason).toMatch(/child transaction/);
  });

  it('treats an unsigned is_refund hint without a signed indicator as ambiguous', () => {
    const result = classifyPaymobWebhookTransaction({ is_refund: true });
    expect(result.kind).toBe('ambiguous');
    expect(result.unsignedHints.isRefund).toBe(true);
  });

  it('treats contradictory signed indicators as ambiguous', () => {
    expect(classifyPaymobWebhookTransaction({ is_refunded: true, is_voided: true }).kind).toBe('ambiguous');
    expect(classifyPaymobWebhookTransaction({ is_refunded: true, is_capture: true, has_parent_transaction: true }).kind)
      .toBe('ambiguous');
  });
});
