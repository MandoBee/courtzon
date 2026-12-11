import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B39 — the replay marker is a post-processing artifact.
 *
 * These tests cover the terminal branch of `handleWebhook`: the marker is
 * written only after the payment-status update has been applied, a still-pending
 * delivery writes nothing (so a later meaningful delivery is processed), and a
 * Redis write failure never fails an otherwise applied webhook.
 *
 * No database and no provider: `withTransaction` and the payment-status
 * repository are fakes; the provider boundary is mocked.
 */

const mocks = vi.hoisted(() => {
  const get = vi.fn();
  const set = vi.fn();
  const markOutcome = vi.fn();
  const findOutcomeProjection = vi.fn();
  const emit = vi.fn();
  const findByGatewayRef = vi.fn();
  const lockByGatewayRef = vi.fn();
  return { get, set, markOutcome, findOutcomeProjection, emit, findByGatewayRef, lockByGatewayRef };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })) }));
vi.mock('../../../database/database.transaction.js', () => ({
  withTransaction: async (fn: (conn: unknown) => Promise<unknown>) => fn({ id: 'fake-connection' }),
}));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ get: mocks.get, set: mocks.set }),
}));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: mocks.emit, on: vi.fn() } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    verifyWebhook: vi.fn(async () => true),
    getTransactionStatus: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findByGatewayRef: mocks.findByGatewayRef,
    findByWebhookCorrelation: vi.fn(async () => ({ match: null, ambiguous: false, candidates: 0 })),
    findByReference: vi.fn(async () => null),
    findByReferenceCandidates: vi.fn(async () => []),
    persistGatewayReference: vi.fn(async () => true),
    lockByGatewayRef: mocks.lockByGatewayRef,
    lockById: mocks.lockByGatewayRef,
    findById: vi.fn(async () => null),
    writeGatewayTransactionId: vi.fn(async () => 'recorded'),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: mocks.markOutcome,
    findOutcomeProjection: mocks.findOutcomeProjection,
    cancelPending: vi.fn(async () => ({ affectedRows: 0 })),
  },
}));

import { PaymentService } from '../application/payment.service.js';

const PAYMENT_ROW = {
  id: 41,
  user_id: 7,
  payment_status: 'pending',
  gateway_reference: 'gw-1',
  order_id: null,
  booking_id: 9,
  reference_id: 9,
  reference_type: 'booking',
  amount: 150,
  currency: 'EGP',
  payment_method: 'card',
  trace_id: 'trace-1',
};

const PAID_PAYLOAD = { obj: { id: 'gw-1', success: true, pending: false } };
const PENDING_PAYLOAD = { obj: { id: 'gw-1', success: false, pending: true } };

let svc: PaymentService;
const store = new Map<string, string>();

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  svc = new PaymentService();

  mocks.get.mockImplementation(async (key: string) => store.get(key) ?? null);
  mocks.set.mockImplementation(async (key: string, value: string) => {
    store.set(key, value);
    return 'OK';
  });
  mocks.findByGatewayRef.mockImplementation(async () => ({ ...PAYMENT_ROW }));
  mocks.lockByGatewayRef.mockImplementation(async () => ({ ...PAYMENT_ROW }));
  mocks.markOutcome.mockImplementation(async () => ({ affectedRows: 1 }));
  mocks.findOutcomeProjection.mockImplementation(async () => [{ ...PAYMENT_ROW }]);
  mocks.emit.mockImplementation(async () => undefined);
});

describe('B39 replay marker is written after processing', () => {
  it('writes the 24h marker only after a terminal outcome is applied', async () => {
    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ idempotent: false });
    expect(mocks.markOutcome).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith('webhook:processed:gw-1', 'done', 'EX', 86400);
    expect(store.get('webhook:processed:gw-1')).toBe('done');
  });

  it('a still-pending delivery writes no marker, so a later success is processed', async () => {
    const pending = await svc.handleWebhook(PENDING_PAYLOAD, 'sig');

    expect(pending).toEqual({ received: true, note: 'ignored' });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
    expect(mocks.markOutcome).not.toHaveBeenCalled();

    const paid = await svc.handleWebhook(PAID_PAYLOAD, 'sig');
    expect(paid).toEqual({ idempotent: false });
    expect(store.get('webhook:processed:gw-1')).toBe('done');
  });

  it('a re-delivered terminal webhook after the marker exists is dropped', async () => {
    store.set('webhook:processed:gw-1', 'done');

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ received: true, note: 'duplicate (replay protected)' });
    expect(mocks.markOutcome).not.toHaveBeenCalled();
  });

  it('an already-final payment is not re-applied, and the marker is still set', async () => {
    const paidRow = { ...PAYMENT_ROW, payment_status: 'paid' };
    mocks.findByGatewayRef.mockImplementation(async () => ({ ...paidRow }));
    mocks.lockByGatewayRef.mockImplementation(async () => ({ ...paidRow }));

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ idempotent: true });
    expect(mocks.markOutcome).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
    expect(store.get('webhook:processed:gw-1')).toBe('done');
  });

  it('a Redis write failure while marking never fails an applied webhook', async () => {
    mocks.set.mockRejectedValueOnce(new Error('redis down'));

    const result = await svc.handleWebhook(PAID_PAYLOAD, 'sig');

    expect(result).toEqual({ idempotent: false });
    expect(mocks.markOutcome).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });
});
