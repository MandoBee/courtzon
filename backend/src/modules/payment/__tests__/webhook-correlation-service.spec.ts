import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R3-C — webhook correlation safety at the service boundary.
 *
 * The provider is verified through the existing HMAC interface (mocked true), the
 * repository/status writes are mocked, and Redis is mocked. No DB, no network.
 */

const mocks = vi.hoisted(() => ({
  verifyWebhook: vi.fn(),
  findByGatewayRef: vi.fn(),
  findByWebhookCorrelation: vi.fn(),
  findByReferenceCandidates: vi.fn(),
  persistGatewayReference: vi.fn(),
  lockByGatewayRef: vi.fn(),
  lockById: vi.fn(),
  markOutcome: vi.fn(),
  findOutcomeProjection: vi.fn(),
  emit: vi.fn(),
  withTransaction: vi.fn(),
  redisGet: vi.fn(),
  redisSet: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })),
}));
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
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    verifyWebhook: mocks.verifyWebhook,
    charge: vi.fn(),
    getTransactionStatus: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findByGatewayRef: mocks.findByGatewayRef,
    findByWebhookCorrelation: mocks.findByWebhookCorrelation,
    findByReferenceCandidates: mocks.findByReferenceCandidates,
    persistGatewayReference: mocks.persistGatewayReference,
    lockByGatewayRef: mocks.lockByGatewayRef,
    lockById: mocks.lockById,
    findById: vi.fn(),
    writeGatewayTransactionId: vi.fn(async () => 'recorded'),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    cancelPending: vi.fn(),
    expireConfirmed: vi.fn(),
  },
}));

import { PaymentService } from '../application/payment.service.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';

const ROW = {
  id: 901,
  payment_status: 'processing',
  gateway_reference: '9001',
  trace_id: 'trace-1',
  reference_type: 'wallet_topup',
  reference_id: 7,
  user_id: 1,
  amount: '250.00',
  payment_method: 'card',
  currency: 'EGP',
  gateway_response: null,
};

const PAID_PAYLOAD = {
  obj: {
    id: 'pi_1',
    intention_id: 'pi_1',
    intention_order_id: 9001,
    success: true,
    pending: false,
    amount_cents: 25000,
    order: { id: 9001, merchant_order_id: 'wallet_topup_key-1' },
  },
};

let svc: PaymentService;

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  mocks.verifyWebhook.mockResolvedValue(true);
  mocks.findByGatewayRef.mockResolvedValue(null);
  mocks.findByWebhookCorrelation.mockResolvedValue({ match: null, ambiguous: false, candidates: 0 });
  mocks.findByReferenceCandidates.mockResolvedValue([]);
  mocks.persistGatewayReference.mockResolvedValue(true);
  mocks.lockByGatewayRef.mockResolvedValue(null);
  mocks.lockById.mockResolvedValue(null);
  mocks.markOutcome.mockResolvedValue({ affectedRows: 1 });
  mocks.findOutcomeProjection.mockResolvedValue([]);
  mocks.redisGet.mockResolvedValue(null);
  mocks.redisSet.mockResolvedValue('OK');
  mocks.withTransaction.mockImplementation(async (fn: any) => fn({ execute: vi.fn() }));
});

describe('B38-R3-C — webhook correlation safety', () => {
  it('quarantines an ambiguous correlation without any payment state change', async () => {
    mocks.findByWebhookCorrelation.mockResolvedValueOnce({ match: null, ambiguous: true, candidates: 2 });

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ received: true, note: 'ambiguous correlation', ambiguous: true });
    expect(mocks.withTransaction).not.toHaveBeenCalled();
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });

  it('throws NotFound for an authenticated webhook with no local match', async () => {
    mocks.findByWebhookCorrelation.mockResolvedValueOnce({ match: null, ambiguous: false, candidates: 0 });

    await expect(svc.handleWebhook(PAID_PAYLOAD, 'sig')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('processes a paid webhook for a recoverable processing payment', async () => {
    mocks.findByGatewayRef.mockImplementation(async (ref: string) => (ref === '9001' ? ROW : null));
    mocks.lockByGatewayRef.mockResolvedValueOnce(ROW);

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ idempotent: false });
    expect(mocks.markOutcome).toHaveBeenCalledWith(901, 'paid', expect.anything());
    expect(mocks.emit).toHaveBeenCalledWith('payment:succeeded', expect.anything(), undefined, expect.anything());
  });

  it('duplicate paid webhook is idempotent and does not re-apply the outcome', async () => {
    const paidRow = { ...ROW, payment_status: 'paid' };
    mocks.findByGatewayRef.mockImplementation(async (ref: string) => (ref === '9001' ? paidRow : null));
    mocks.lockByGatewayRef.mockResolvedValueOnce(paidRow);

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ idempotent: true });
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });

  it('locks a correlated no-reference row by id and never calls the provider list', async () => {
    const noRefRow = { ...ROW, id: 902, gateway_reference: null };
    mocks.findByWebhookCorrelation.mockResolvedValueOnce({ match: noRefRow, ambiguous: false, candidates: 1 });
    mocks.lockById.mockResolvedValueOnce(noRefRow);

    const payload = {
      obj: {
        intention_id: 'pi_no_ref',
        success: true,
        pending: false,
        amount_cents: 10000,
      },
    };

    const result = await svc.handleWebhook(payload, 'sig');

    expect(result).toEqual({ idempotent: false });
    expect(mocks.lockById).toHaveBeenCalledWith(902, expect.anything());
    expect(mocks.lockByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.markOutcome).toHaveBeenCalledWith(902, 'paid', expect.anything());
  });

  it('rejects an invalid signature before any correlation or state change', async () => {
    mocks.verifyWebhook.mockResolvedValueOnce(false);

    await expect(svc.handleWebhook(PAID_PAYLOAD, 'bad')).rejects.toThrow(/Invalid webhook signature/);
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });

  it('replay-protected duplicate webhooks are ignored before correlation', async () => {
    mocks.redisGet.mockResolvedValueOnce('1');

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ received: true, note: 'duplicate (replay protected)' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
    expect(mocks.withTransaction).not.toHaveBeenCalled();
  });
});
