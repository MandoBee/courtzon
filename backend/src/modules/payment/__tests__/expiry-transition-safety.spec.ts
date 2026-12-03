import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * F1-01 — expiry must emit `payment:expired-event` ONLY after its conditional
 * UPDATE demonstrably transitioned the payment row.
 *
 * MOCK-LEVEL ORDERING TEST: this proves the service decision logic (event and
 * counter are gated by the repository's affected-row result). It does NOT prove
 * real InnoDB row locking / concurrent transaction visibility.
 */

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  gatewayStatus: vi.fn(),
  verifyWebhook: vi.fn(),
  findPendingPayments: vi.fn(),
  lockById: vi.fn(),
  lockByGatewayRef: vi.fn(),
  findById: vi.fn(),
  expireConfirmed: vi.fn(),
  markOutcome: vi.fn(),
  findOutcomeProjection: vi.fn(),
  cancelPending: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })),
}));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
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
    verifyWebhook: mocks.verifyWebhook,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findPendingPayments: mocks.findPendingPayments,
    lockById: mocks.lockById,
    lockByGatewayRef: mocks.lockByGatewayRef,
    findById: mocks.findById,
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    expireConfirmed: mocks.expireConfirmed,
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    cancelPending: mocks.cancelPending,
  },
}));

import { PaymentService } from '../application/payment.service.js';

const PENDING_ROW = {
  id: 901,
  gateway_reference: '9001',
  order_id: null,
  payment_status: 'pending',
  trace_id: 'trace-1',
  reference_type: 'booking',
  reference_id: 501,
  booking_id: 501,
  user_id: 1,
  amount: '250.00',
  payment_method: 'card',
  currency: 'EGP',
  created_at: '2026-12-01T00:00:00.000Z',
  gateway_response: null,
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
  mocks.findPendingPayments.mockResolvedValue([PENDING_ROW]);
  mocks.gatewayStatus.mockResolvedValue(DEFINITIVE_FAILED);
  mocks.lockById.mockResolvedValue(PENDING_ROW);
  mocks.lockByGatewayRef.mockResolvedValue(PENDING_ROW);
  mocks.findById.mockResolvedValue(PENDING_ROW);
  mocks.expireConfirmed.mockResolvedValue(1);
  mocks.markOutcome.mockResolvedValue({ affectedRows: 1 });
  mocks.findOutcomeProjection.mockResolvedValue([]);
  mocks.cancelPending.mockResolvedValue({ affectedRows: 1 });
  mocks.emit.mockResolvedValue(undefined);
  mocks.withTransaction.mockImplementation(async (fn: any) => fn({ execute: vi.fn() }));
});

describe('F1-01 — expiry transition gating', () => {
  it('A. expiry wins: a one-row transition emits exactly one expiry event and counts one expiry', async () => {
    const result = await svc.expireStalePayments(15);

    expect(mocks.expireConfirmed).toHaveBeenCalledWith(901, expect.anything());
    expect(result.expired).toBe(1);
    expect(mocks.emit).toHaveBeenCalledTimes(1);
    expect(mocks.emit).toHaveBeenCalledWith(
      'payment:expired-event',
      {
        paymentId: 901,
        userId: 1,
        referenceType: 'booking',
        referenceId: 501,
        metadata: { userId: 1, paymentMethod: 'card' },
      },
      undefined,
      expect.anything(),
    );
  });

  it('B. webhook wins: a zero-row transition emits no expiry event and counts zero', async () => {
    mocks.expireConfirmed.mockResolvedValueOnce(0);

    const result = await svc.expireStalePayments(15);

    expect(result.expired).toBe(0);
    expect(result.total).toBe(1);
    expect(mocks.emit).not.toHaveBeenCalled();
    // The event contract is unchanged for a real transition; this test proves it
    // is not emitted when the conditional UPDATE did not transition the row.
  });

  it('C. concurrent outcome: a paid webhook committing before the conditional UPDATE keeps the booking confirmed', async () => {
    // Model the shared state: the webhook commits `paid` before expiry's UPDATE.
    let paymentStatus = 'pending';
    let bookingStatus = 'confirmed';

    mocks.expireConfirmed.mockImplementation(async () => {
      paymentStatus = 'paid';
      return paymentStatus === 'expired' ? 1 : 0;
    });
    mocks.emit.mockImplementation(async (event: string) => {
      if (event === 'payment:expired-event') bookingStatus = 'cancelled';
    });

    const result = await svc.expireStalePayments(15);

    expect(paymentStatus).toBe('paid');
    expect(result.expired).toBe(0);
    expect(bookingStatus).toBe('confirmed');
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('E. a genuinely pending payment that Paymob definitively failed still expires (regression)', async () => {
    mocks.expireConfirmed.mockResolvedValueOnce(1);

    const result = await svc.expireStalePayments(15);

    expect(result.expired).toBe(1);
    expect(mocks.emit).toHaveBeenCalledWith('payment:expired-event', expect.anything(), undefined, expect.anything());
  });

  it('E. a provider-paid result recovers instead of expiring (final-state protection)', async () => {
    mocks.gatewayStatus.mockResolvedValueOnce(PAID);

    const result = await svc.expireStalePayments(15);

    expect(result.recovered).toBe(1);
    expect(mocks.expireConfirmed).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalledWith('payment:expired-event', expect.anything(), undefined, expect.anything());
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
  });

  it('E. the webhook outcome pipeline still skips an already-final payment', async () => {
    const fakeConn = { execute: vi.fn() } as any;

    const result = await (svc as any)._processPaymentOutcome(
      fakeConn,
      { id: 1, payment_status: 'paid' },
      'paid',
      'gref',
      'trace',
      'webhook',
    );

    expect(result).toEqual({ idempotent: true });
    expect(fakeConn.execute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
