import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * B38-R3-A — payment decision safety.
 *
 * Central invariant: an unknown provider outcome is NEVER persisted or
 * interpreted as a definitive failure. All MySQL/Redis/gateway entry points are
 * mocked; no DB, network or provider call happens.
 */

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  gatewayStatus: vi.fn(),
  reservePayment: vi.fn(),
  create: vi.fn(),
  markGatewayInitiated: vi.fn(),
  markGatewayFailed: vi.fn(),
  markGatewayUncertain: vi.fn(),
  findByIdempotencyKey: vi.fn(),
  findById: vi.fn(),
  lockById: vi.fn(),
  findPendingPayments: vi.fn(),
  lockByGatewayRef: vi.fn(),
  findByGatewayRef: vi.fn(),
  markOutcome: vi.fn(),
  findOutcomeProjection: vi.fn(),
  expireConfirmed: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })),
}));
vi.mock('../../../database/database.transaction.js', () => ({
  withTransaction: mocks.withTransaction,
}));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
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
    findPendingPayments: mocks.findPendingPayments,
    lockByGatewayRef: mocks.lockByGatewayRef,
    findByGatewayRef: mocks.findByGatewayRef,
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    expireConfirmed: mocks.expireConfirmed,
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

const PENDING_ROW = {
  id: 901,
  gateway_reference: '9001',
  order_id: null,
  payment_status: 'pending',
  trace_id: 'trace-1',
  reference_type: 'wallet_topup',
  reference_id: 7,
  user_id: 1,
  amount: '250.00',
  payment_method: 'card',
  currency: 'EGP',
};

const GATEWAY_OK = {
  success: true,
  transactionId: 'int_1',
  gatewayReference: '9001',
  clientSecret: 'cs_test',
  intentionId: 'int_1',
  status: 'pending' as const,
  outcome: 'success' as const,
  rawResponse: { id: 'int_1' },
};

const UNKNOWN = {
  success: false,
  transactionId: '',
  gatewayReference: '9001',
  status: 'pending' as const,
  outcome: 'unknown' as const,
  errorMessage: 'timeout',
};

const DEFINITIVE_FAILED = {
  success: false,
  transactionId: '',
  gatewayReference: '9001',
  status: 'failed' as const,
  outcome: 'failed' as const,
  errorMessage: 'declined',
};

const PAID = {
  success: true,
  transactionId: 'txn_1',
  gatewayReference: '9001',
  status: 'paid' as const,
  outcome: 'success' as const,
};

let svc: PaymentService;

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  mocks.findByIdempotencyKey.mockResolvedValue(null);
  mocks.reservePayment.mockResolvedValue({ id: 900, created: true });
  mocks.markGatewayInitiated.mockResolvedValue(true);
  mocks.markGatewayFailed.mockResolvedValue(true);
  mocks.markGatewayUncertain.mockResolvedValue(true);
  mocks.findById.mockResolvedValue(null);
  mocks.lockById.mockResolvedValue(null);
  mocks.lockByGatewayRef.mockResolvedValue(null);
  mocks.findByGatewayRef.mockResolvedValue(null);
  mocks.findPendingPayments.mockResolvedValue([]);
  mocks.markOutcome.mockResolvedValue({ affectedRows: 1 });
  mocks.findOutcomeProjection.mockResolvedValue([]);
  mocks.expireConfirmed.mockResolvedValue(1);
  mocks.withTransaction.mockImplementation(async (fn: any) => fn({ execute: vi.fn() }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Initial gateway invocation — outcome classification', () => {
  it('an unknown outcome keeps the reservation processing (never failed)', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce(UNKNOWN);

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect(result.status).toBe('processing');
    expect(result.clientSecret).toBeUndefined();
    expect(mocks.markGatewayUncertain).toHaveBeenCalledWith(900);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
  });

  it('a definitive rejection marks the reservation failed', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce(DEFINITIVE_FAILED);

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect(mocks.markGatewayFailed).toHaveBeenCalledWith(900, undefined, undefined);
    expect(mocks.markGatewayUncertain).not.toHaveBeenCalled();
  });

  it('a provider success with a failed persistence is never returned as payable', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce(GATEWAY_OK);
    mocks.markGatewayInitiated.mockRejectedValueOnce(new Error('db down'));

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect(result.unknown).toBe(true);
    expect(result.clientSecret).toBeUndefined();
    expect(result.status).toBe('processing');
    expect(mocks.markGatewayUncertain).toHaveBeenCalledWith(900);
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();
  });

  it('a provider success whose UPDATE affected no row is never returned as payable', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce(GATEWAY_OK);
    mocks.markGatewayInitiated.mockResolvedValueOnce(false);

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(false);
    expect(result.unknown).toBe(true);
    expect(result.clientSecret).toBeUndefined();
    expect(mocks.markGatewayUncertain).toHaveBeenCalled();
  });

  it('a provider success persisted normally still returns the payable result', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce(GATEWAY_OK);

    const result = await svc.charge(1, CHARGE);

    expect(result).toMatchObject({ success: true, clientSecret: 'cs_test', status: 'pending' });
    expect(mocks.markGatewayUncertain).not.toHaveBeenCalled();
  });
});

describe('syncPendingPayments — never convert unknown into failure', () => {
  it('an unknown lookup leaves the payment unchanged', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    mocks.gatewayStatus.mockResolvedValueOnce(UNKNOWN);

    const result = await svc.syncPendingPayments();

    expect(result.synced).toBe(0);
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });

  it('a definitive failure is processed', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    mocks.gatewayStatus.mockResolvedValueOnce(DEFINITIVE_FAILED);
    mocks.lockByGatewayRef.mockResolvedValueOnce(PENDING_ROW);

    const result = await svc.syncPendingPayments();

    expect(result.synced).toBe(1);
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'failed', expect.anything());
  });

  it('a later authoritative success is still processable after an unknown', async () => {
    mocks.findPendingPayments.mockResolvedValue([PENDING_ROW]);
    mocks.gatewayStatus
      .mockResolvedValueOnce(UNKNOWN)
      .mockResolvedValueOnce(PAID);
    mocks.lockByGatewayRef.mockResolvedValue(PENDING_ROW);

    await svc.syncPendingPayments();
    expect(mocks.markOutcome).not.toHaveBeenCalled();

    await svc.syncPendingPayments();
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
  });

  it('a later authoritative failure is still processable after an unknown', async () => {
    mocks.findPendingPayments.mockResolvedValue([PENDING_ROW]);
    mocks.gatewayStatus
      .mockResolvedValueOnce(UNKNOWN)
      .mockResolvedValueOnce(DEFINITIVE_FAILED);
    mocks.lockByGatewayRef.mockResolvedValue(PENDING_ROW);

    await svc.syncPendingPayments();
    expect(mocks.markOutcome).not.toHaveBeenCalled();

    await svc.syncPendingPayments();
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'failed', expect.anything());
  });
});

describe('syncPendingPayments — automated outbound permission', () => {
  it('checks permission before every provider request and stops the remaining batch', async () => {
    const second = { ...PENDING_ROW, id: 902, gateway_reference: '9002' };
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW, second]);
    mocks.gatewayStatus.mockResolvedValue(UNKNOWN);
    const permission = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);

    await svc.syncPendingPayments(permission);

    expect(mocks.gatewayStatus).toHaveBeenCalledTimes(1);
    expect(permission).toHaveBeenCalledTimes(2);
  });

  it('stops before the first provider request when permission is already false', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    const permission = vi.fn(() => false);

    await svc.syncPendingPayments(permission);

    expect(mocks.gatewayStatus).not.toHaveBeenCalled();
    expect(permission).toHaveBeenCalledTimes(1);
  });

  it('without the optional callback preserves the existing behaviour', async () => {
    const second = { ...PENDING_ROW, id: 902, gateway_reference: '9002' };
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW, second]);
    mocks.gatewayStatus.mockResolvedValue(UNKNOWN);

    await svc.syncPendingPayments();

    expect(mocks.gatewayStatus).toHaveBeenCalledTimes(2);
  });
});

describe('expireStalePayments — automated outbound permission', () => {
  it('checks permission before every provider request and stops the remaining batch', async () => {
    const second = { ...PENDING_ROW, id: 902, gateway_reference: '9002' };
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW, second]);
    mocks.gatewayStatus.mockResolvedValue(UNKNOWN);
    const permission = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);

    await svc.expireStalePayments(15, permission);

    expect(mocks.gatewayStatus).toHaveBeenCalledTimes(1);
    expect(permission).toHaveBeenCalledTimes(2);
  });

  it('stops before the first provider request when permission is already false', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    const permission = vi.fn(() => false);

    await svc.expireStalePayments(15, permission);

    expect(mocks.gatewayStatus).not.toHaveBeenCalled();
  });

  it('without the optional callback preserves the existing behaviour', async () => {
    const second = { ...PENDING_ROW, id: 902, gateway_reference: '9002' };
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW, second]);
    mocks.gatewayStatus.mockResolvedValue(UNKNOWN);

    await svc.expireStalePayments(15);

    expect(mocks.gatewayStatus).toHaveBeenCalledTimes(2);
  });
});

describe('recoverPayment — never convert unknown into failure', () => {
  it('an unknown lookup performs no local state change', async () => {
    mocks.findByGatewayRef.mockResolvedValueOnce(PENDING_ROW);
    mocks.gatewayStatus.mockResolvedValueOnce(UNKNOWN);

    const result = await svc.recoverPayment('9001', 1);

    expect(result.recovered).toBe(false);
    expect(result.note).toMatch(/unknown/i);
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });

  it('a definitive failure is processed', async () => {
    mocks.findByGatewayRef.mockResolvedValueOnce(PENDING_ROW);
    mocks.gatewayStatus.mockResolvedValueOnce(DEFINITIVE_FAILED);
    mocks.lockByGatewayRef.mockResolvedValueOnce(PENDING_ROW);

    const result = await svc.recoverPayment('9001', 1);

    expect(result.recovered).toBe(true);
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'failed', expect.anything());
  });
});

describe('confirmPayment — never terminate as failed on an unknown outcome', () => {
  it('polls unknown results until the budget expires and leaves the payment recoverable', async () => {
    vi.useFakeTimers();
    mocks.findById.mockResolvedValue({
      id: 12,
      payment_status: 'pending',
      gateway_reference: '9001',
      trace_id: 'trace-1',
      order_id: null,
    });
    mocks.gatewayStatus.mockResolvedValue(UNKNOWN);

    const promise = svc.confirmPayment(12);
    await vi.advanceTimersByTimeAsync(61_000);
    const result = await promise;

    expect(result.confirmed).toBe(false);
    expect(result.paymentStatus).toBe('pending');
    expect(result.note).toMatch(/unknown/i);
    expect(mocks.markOutcome).not.toHaveBeenCalled();
    expect(mocks.lockById).not.toHaveBeenCalled();
  });

  it('processes a definitive failure immediately', async () => {
    mocks.findById.mockResolvedValue({
      id: 12,
      payment_status: 'pending',
      gateway_reference: '9001',
      trace_id: 'trace-1',
      order_id: null,
    });
    mocks.gatewayStatus.mockResolvedValueOnce(DEFINITIVE_FAILED);
    mocks.lockById.mockResolvedValueOnce({
      id: 12,
      payment_status: 'pending',
      gateway_reference: '9001',
      trace_id: 'trace-1',
    });

    const result = await svc.confirmPayment(12);

    expect(result.paymentStatus).toBe('failed');
    expect(mocks.markOutcome).toHaveBeenCalledWith(12, 'failed', expect.anything());
  });

  it('never calls the provider when the payment has no gateway reference', async () => {
    mocks.findById.mockResolvedValueOnce({
      id: 12,
      payment_status: 'pending',
      gateway_reference: null,
      trace_id: 'trace-1',
    });

    const result = await svc.confirmPayment(12);

    expect(result.confirmed).toBe(false);
    expect(result.paymentStatus).toBe('pending');
    expect(result.note).toMatch(/no gateway reference/i);
    expect(mocks.gatewayStatus).not.toHaveBeenCalled();
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });
});

describe('expireStalePayments — expire only on a definitive failure', () => {
  it('an unknown outcome never expires the payment', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    mocks.gatewayStatus.mockResolvedValueOnce(UNKNOWN);

    const result = await svc.expireStalePayments(15);

    expect(result.expired).toBe(0);
    expect(mocks.expireConfirmed).not.toHaveBeenCalled();
  });

  it('a definitive failure expires the payment', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    mocks.gatewayStatus.mockResolvedValueOnce(DEFINITIVE_FAILED);

    const result = await svc.expireStalePayments(15);

    expect(result.expired).toBe(1);
    expect(mocks.expireConfirmed).toHaveBeenCalledWith(901, expect.anything());
  });

  it('a paid payment is recovered, not expired', async () => {
    mocks.findPendingPayments.mockResolvedValueOnce([PENDING_ROW]);
    mocks.gatewayStatus.mockResolvedValueOnce(PAID);
    mocks.lockById.mockResolvedValueOnce(PENDING_ROW);

    const result = await svc.expireStalePayments(15);

    expect(result.recovered).toBe(1);
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
    expect(mocks.expireConfirmed).not.toHaveBeenCalled();
  });
});
