import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B39 — webhook replay durability.
 *
 * Fixed contract: the Redis "done" marker is written only AFTER a terminal
 * outcome has been applied. A failed, interrupted or still-pending delivery
 * therefore leaves no marker, so the gateway's retry is processed normally
 * instead of being answered as a duplicate for 24 hours. Redis unavailability is
 * logged with an explicit code and processing continues on the durable
 * payment-status guard.
 *
 * This file replaces the P5-03 characterization spec, which asserted the
 * defective ordering (marker written before processing).
 */

const mocks = vi.hoisted(() => {
  const get = vi.fn();
  const set = vi.fn();
  return {
    get,
    set,
    findByGatewayRef: vi.fn(),
    callOrder: [] as string[],
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })) }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ get: mocks.get, set: mocks.set }),
}));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: vi.fn(), on: vi.fn() } }));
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
    lockByGatewayRef: vi.fn(async () => null),
    lockById: vi.fn(async () => null),
    findById: vi.fn(async () => null),
    writeGatewayTransactionId: vi.fn(async () => 'recorded'),
  },
}));

import { PaymentService } from '../application/payment.service.js';

const PAYLOAD = { obj: { id: 'gw-1', success: true, pending: false } };

let svc: PaymentService;
const store = new Map<string, string>();

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  mocks.callOrder.length = 0;
  svc = new PaymentService();

  mocks.get.mockImplementation(async (key: string) => {
    const value = store.get(key) ?? null;
    mocks.callOrder.push(`redis:get:${value ?? 'null'}`);
    return value;
  });
  mocks.set.mockImplementation(async (key: string, value: string) => {
    store.set(key, value);
    mocks.callOrder.push('redis:set');
    return 'OK';
  });
  mocks.findByGatewayRef.mockImplementation(async () => {
    mocks.callOrder.push('repo:find');
    return null;
  });
});

describe('B39 webhook replay durability', () => {
  it('never writes the replay marker before processing', async () => {
    await expect(svc.handleWebhook(PAYLOAD, 'sig')).rejects.toThrow(/Payment transaction/);

    const setIdx = mocks.callOrder.indexOf('redis:set');
    const repoIdx = mocks.callOrder.indexOf('repo:find');
    expect(repoIdx).toBeGreaterThanOrEqual(0);
    expect(setIdx).toBe(-1);
    expect(store.size).toBe(0);
  });

  it('a processing failure leaves no marker, so the retry is processed', async () => {
    mocks.findByGatewayRef.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(svc.handleWebhook(PAYLOAD, 'sig')).rejects.toThrow(/database unavailable/);
    expect(store.get('webhook:processed:gw-1')).toBeUndefined();

    // The gateway retries the same webhook: it must reach the payment path again.
    await expect(svc.handleWebhook(PAYLOAD, 'sig')).rejects.toThrow(/Payment transaction/);
    expect(mocks.findByGatewayRef).toHaveBeenCalledTimes(2);
  });

  it('a legacy "1" marker still answers duplicate without processing', async () => {
    store.set('webhook:processed:gw-1', '1');

    const result = await svc.handleWebhook(PAYLOAD, 'sig');

    expect(result).toEqual({ received: true, note: 'duplicate (replay protected)' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
  });

  it('a "done" marker answers duplicate without processing', async () => {
    store.set('webhook:processed:gw-1', 'done');

    const result = await svc.handleWebhook(PAYLOAD, 'sig');

    expect(result).toEqual({ received: true, note: 'duplicate (replay protected)' });
    expect(mocks.findByGatewayRef).not.toHaveBeenCalled();
  });

  it('Redis unavailable still processes the delivery and stores no marker', async () => {
    mocks.get.mockRejectedValueOnce(new Error('redis down'));

    await expect(svc.handleWebhook(PAYLOAD, 'sig')).rejects.toThrow(/Payment transaction/);

    expect(mocks.findByGatewayRef).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
  });
});
