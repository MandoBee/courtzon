import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * P5-03 / B38 — gateway failure/retry and duplicate-charge protection.
 *
 * Deterministic unit tests with a mocked gateway and repository. No provider
 * call and no database access.
 *
 * The shared initiation path now performs an atomic local reservation
 * (`reservePayment`, unique idempotency key) BEFORE calling the gateway:
 *   - concurrent same-key requests: one gateway call, one reservation;
 *   - same-key retry: original result / safe in-progress, no new charge;
 *   - same-key different payload: 409, no gateway call;
 *   - timeout: reservation kept in `processing`, retry cannot charge again.
 */

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  gatewayStatus: vi.fn(),
  reservePayment: vi.fn(),
  markGatewayInitiated: vi.fn(),
  markGatewayFailed: vi.fn(),
  markGatewayUncertain: vi.fn(),
  findByIdempotencyKey: vi.fn(),
  create: vi.fn(),
  findById: vi.fn(),
  lockById: vi.fn(),
  emit: vi.fn(),
  reservations: new Map<string, any>(),
  nextId: 900,
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })) }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: mocks.emit, on: vi.fn() } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: mocks.gatewayCharge,
    getTransactionStatus: mocks.gatewayStatus,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    create: mocks.create,
    reservePayment: mocks.reservePayment,
    markGatewayInitiated: mocks.markGatewayInitiated,
    markGatewayFailed: mocks.markGatewayFailed,
    markGatewayUncertain: mocks.markGatewayUncertain,
    findByIdempotencyKey: mocks.findByIdempotencyKey,
    findById: mocks.findById,
    lockById: mocks.lockById,
  },
}));

import { PaymentService } from '../application/payment.service.js';

const CHARGE = {
  referenceType: 'academy' as const,
  referenceId: 55,
  amount: 250,
  currency: 'EGP',
  paymentMethod: 'card' as const,
  idempotencyKey: 'key-abc-123',
};

const GATEWAY_OK = {
  success: true,
  transactionId: 'int_1',
  gatewayReference: 'gref_1',
  clientSecret: 'cs_test',
  intentionId: 'int_1',
  status: 'pending' as const,
  rawResponse: { id: 'int_1' },
};

let svc: PaymentService;

function seedReservation(key: string, overrides: Record<string, unknown> = {}) {
  const row = {
    id: mocks.nextId++,
    payment_status: 'created',
    amount: '250.00',
    currency: 'EGP',
    reference_type: 'academy',
    reference_id: 55,
    payment_method: 'card',
    ...overrides,
  };
  mocks.reservations.set(key, row);
  return row;
}

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  mocks.reservations.clear();
  mocks.nextId = 900;
  mocks.findByIdempotencyKey.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: 900 });
  mocks.gatewayCharge.mockResolvedValue(GATEWAY_OK);
  mocks.markGatewayInitiated.mockResolvedValue(true);
  mocks.markGatewayFailed.mockResolvedValue(true);
  mocks.markGatewayUncertain.mockResolvedValue(true);
  mocks.markGatewayInitiated.mockImplementation(async (id: number, ref: string) => {
    for (const row of mocks.reservations.values()) {
      if (row.id === id) { row.payment_status = 'pending'; row.gateway_reference = ref; }
    }
    return true;
  });
  mocks.markGatewayFailed.mockImplementation(async (id: number) => {
    for (const row of mocks.reservations.values()) {
      if (row.id === id) row.payment_status = 'failed';
    }
    return true;
  });
  mocks.markGatewayUncertain.mockImplementation(async (id: number) => {
    for (const row of mocks.reservations.values()) {
      if (row.id === id) row.payment_status = 'processing';
    }
    return true;
  });
  mocks.reservePayment.mockImplementation(async (data: any) => {
    const key = data.idempotencyKey as string;
    if (mocks.reservations.has(key)) {
      return { id: mocks.reservations.get(key).id, created: false, existing: mocks.reservations.get(key) };
    }
    const row = {
      id: mocks.nextId++,
      payment_status: 'created',
      amount: String(data.amount),
      currency: data.currency,
      reference_type: data.referenceType,
      reference_id: data.referenceId,
      payment_method: data.paymentMethod,
    };
    mocks.reservations.set(key, row);
    return { id: row.id, created: true };
  });
});

describe('B38 — reserved payment initiation', () => {
  it('explicit gateway failure marks the reservation failed and creates no second row', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: false,
      transactionId: '',
      status: 'failed',
      outcome: 'failed',
      errorMessage: 'declined',
    });

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect((result as any).errorMessage).toBe('declined');
    expect(mocks.reservePayment).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayFailed).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('B38-R3-A: an unknown gateway outcome is kept processing and never marked failed', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: false,
      transactionId: '',
      status: 'pending',
      outcome: 'unknown',
      errorMessage: 'gateway timeout',
    });

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect((result as any).status).toBe('processing');
    expect((result as any).clientSecret).toBeUndefined();
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
    expect(mocks.markGatewayInitiated).not.toHaveBeenCalled();
  });

  it('B38-R3-A: a legacy failure result without an explicit outcome is treated as unknown', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: false,
      transactionId: '',
      status: 'failed',
      errorMessage: 'unclassified failure',
    });

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
  });

  it('a gateway throw keeps the reservation uncertain and never starts a second charge on retry', async () => {
    mocks.gatewayCharge.mockRejectedValueOnce(new Error('gateway timeout'));

    await expect(svc.charge(1, CHARGE)).rejects.toThrow(/gateway timeout/);
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);

    // Retry with the same key: reservation is now processing, so no gateway call.
    const retry = await svc.charge(1, CHARGE);
    expect(retry).toMatchObject({ success: true, inProgress: true, status: 'processing' });
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
  });

  it('B38-R3-A: a provider success with a failed local persistence is never returned as payable', async () => {
    mocks.markGatewayInitiated.mockRejectedValueOnce(new Error('database unavailable'));

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect((result as any).unknown).toBe(true);
    expect((result as any).clientSecret).toBeUndefined();
    expect((result as any).paymentUrl).toBeUndefined();
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayInitiated).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
  });

  it('B38-R3-A: a provider success whose UPDATE returned false is never returned as payable', async () => {
    mocks.markGatewayInitiated.mockResolvedValueOnce(false);

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect((result as any).unknown).toBe(true);
    expect((result as any).clientSecret).toBeUndefined();
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
  });

  it('a paid idempotency key returns the existing payment without calling the gateway', async () => {
    seedReservation('key-abc-123', { payment_status: 'paid' });

    const result = await svc.charge(1, CHARGE);

    expect(result).toMatchObject({ success: true, status: 'paid', idempotent: true });
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(mocks.reservePayment).toHaveBeenCalledTimes(1);
  });

  it('a pending idempotency key returns the existing pending payment without calling the gateway', async () => {
    seedReservation('key-abc-123', { payment_status: 'pending' });

    const result = await svc.charge(1, CHARGE);

    expect(result).toMatchObject({ success: true, status: 'pending', idempotent: true });
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('booking/order references compare against booking_id/order_id, not reference_id', async () => {
    seedReservation('key-booking-1', {
      reference_type: 'booking', reference_id: null, booking_id: 42, payment_status: 'pending',
    });

    const result = await svc.charge(1, {
      ...CHARGE, referenceType: 'booking', referenceId: 42, idempotencyKey: 'key-booking-1',
    });

    expect(result).toMatchObject({ success: true, status: 'pending', idempotent: true });
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38 PREVENTED: two concurrent same-key charges reach the gateway exactly once', async () => {
    let releaseGateway!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGateway = resolve; });
    mocks.gatewayCharge.mockImplementation(async () => {
      await gate;
      return GATEWAY_OK;
    });

    const p1 = svc.charge(1, CHARGE);
    const p2 = svc.charge(1, CHARGE);

    // Give both calls a chance to reserve; the second must not reach the gateway.
    await vi.waitFor(() => expect(mocks.reservePayment).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1));

    releaseGateway();
    const results = await Promise.allSettled([p1, p2]);

    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    const fulfilled = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
    expect(fulfilled.some((r) => r.value?.inProgress === true)).toBe(true);
  });

  it('same key with a different amount is rejected with 409 and no gateway call', async () => {
    seedReservation('key-abc-123', { amount: '250.00' });

    await expect(svc.charge(1, { ...CHARGE, amount: 300 })).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('same key with a different reference is rejected with 409 and no gateway call', async () => {
    seedReservation('key-abc-123', { reference_id: 55 });

    await expect(svc.charge(1, { ...CHARGE, referenceId: 56 })).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2: same key with a different operation fingerprint is rejected with 409 and no gateway call', async () => {
    seedReservation('key-abc-123', {
      gateway_response: JSON.stringify({ requestFingerprint: 'fp-one' }),
    });

    await expect(
      svc.createGatewayIntention(1, { ...CHARGE, requestFingerprint: 'fp-two' } as any),
    ).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2: same key with the same operation fingerprint is treated as a retry', async () => {
    seedReservation('key-abc-123', {
      payment_status: 'processing',
      gateway_response: JSON.stringify({ requestFingerprint: 'fp-one' }),
    });

    const result = await svc.createGatewayIntention(1, { ...CHARGE, requestFingerprint: 'fp-one' } as any);

    expect(result).toMatchObject({ success: true, inProgress: true, clientSecret: null });
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2R: a stored fingerprint cannot be bypassed by omitting requestFingerprint', async () => {
    seedReservation('key-abc-123', {
      gateway_response: JSON.stringify({ requestFingerprint: 'fp-one' }),
    });

    await expect(
      svc.createGatewayIntention(1, { ...CHARGE } as any),
    ).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2R: a fingerprint sent against a reservation without one is rejected', async () => {
    seedReservation('key-abc-123', { gateway_response: null });

    await expect(
      svc.createGatewayIntention(1, { ...CHARGE, requestFingerprint: 'fp-one' } as any),
    ).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2R: an idempotency key is scoped to the reserving user', async () => {
    seedReservation('key-abc-123', { user_id: 99, payment_status: 'pending' });

    await expect(
      svc.charge(1, CHARGE),
    ).rejects.toThrow(/different payment payload/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('B38-R2R: a definitive failure keeps the operation fingerprint on the row', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: false,
      transactionId: '',
      status: 'failed',
      outcome: 'failed',
      errorMessage: 'declined',
      rawResponse: { detail: 'declined' },
    });

    await svc.createGatewayIntention(1, { ...CHARGE, requestFingerprint: 'fp-one' } as any);

    expect(mocks.markGatewayFailed).toHaveBeenCalledWith(900, { detail: 'declined' }, 'fp-one');
  });

  it('a final failed key is not recharged under the same key', async () => {
    seedReservation('key-abc-123', { payment_status: 'failed' });

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect((result as any).errorMessage).toMatch(/new idempotency key/);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('different keys remain independent', async () => {
    const r1 = await svc.charge(1, CHARGE);
    const r2 = await svc.charge(1, { ...CHARGE, idempotencyKey: 'key-def-456' });

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(2);
    expect(mocks.reservePayment).toHaveBeenCalledTimes(2);
  });

  it('createGatewayIntention uses the reservation and returns the client secret once', async () => {
    const first = await svc.createGatewayIntention(1, CHARGE);
    const second = await svc.createGatewayIntention(1, CHARGE);

    expect(first).toMatchObject({ success: true, clientSecret: 'cs_test' });
    expect(second).toMatchObject({ success: true, inProgress: true, clientSecret: null });
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
  });
});

describe('P5-03 confirmation retries and final-state transitions', () => {
  it('confirmPayment on an already-paid payment is idempotent and does not call the gateway', async () => {
    mocks.findById.mockResolvedValueOnce({ id: 12, payment_status: 'paid', gateway_reference: 'gref_12' });

    const result = await svc.confirmPayment(12);

    expect(result).toMatchObject({ confirmed: true, idempotent: true, paymentStatus: 'paid' });
    expect(mocks.gatewayStatus).not.toHaveBeenCalled();
  });

  it('confirmPayment on a missing payment throws NotFound', async () => {
    mocks.findById.mockResolvedValueOnce(null);
    await expect(svc.confirmPayment(404)).rejects.toThrow(/Payment transaction/);
  });

  it('_processPaymentOutcome skips an already-final transaction (retry after success)', async () => {
    const fakeConn = { execute: vi.fn() } as any;
    const result = await (svc as any)._processPaymentOutcome(
      fakeConn,
      { id: 1, payment_status: 'paid' },
      'paid',
      'gref',
      'trace',
      'manual',
    );

    expect(result).toEqual({ idempotent: true });
    expect(fakeConn.execute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('_processPaymentOutcome does nothing when a concurrent update already won', async () => {
    const fakeConn = {
      execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 0 }, []]),
    } as any;

    const result = await (svc as any)._processPaymentOutcome(
      fakeConn,
      { id: 1, payment_status: 'pending' },
      'paid',
      'gref',
      'trace',
      'webhook',
    );

    expect(result).toEqual({ idempotent: true });
    expect(fakeConn.execute).toHaveBeenCalledTimes(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
