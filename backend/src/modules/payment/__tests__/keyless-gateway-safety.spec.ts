import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * B38-F1-04 — durable-reservation invariant for EVERY gateway initiation.
 *
 * Mocked unit tests: they prove the service decision/order logic (reserve →
 * provider, fail-closed without a key). They do NOT prove real InnoDB locking
 * or Paymob behaviour.
 */

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, '../../../..');
const readBackend = (rel: string) => readFileSync(resolve(backendRoot, rel), 'utf8');

const calls: string[] = [];
const store = new Map<string, any>();
let nextId = 500;

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  reservePayment: vi.fn(),
  markGatewayInitiated: vi.fn(),
  markGatewayFailed: vi.fn(),
  markGatewayUncertain: vi.fn(),
  findById: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })) }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: vi.fn() }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: vi.fn(), on: vi.fn() } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: mocks.gatewayCharge,
    getTransactionStatus: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    reservePayment: mocks.reservePayment,
    markGatewayInitiated: mocks.markGatewayInitiated,
    markGatewayFailed: mocks.markGatewayFailed,
    markGatewayUncertain: mocks.markGatewayUncertain,
    findById: mocks.findById,
    findByIdempotencyKey: vi.fn(async () => null),
    create: vi.fn(async () => ({ id: 1 })),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: { markOutcome: vi.fn(), findOutcomeProjection: vi.fn(), expireConfirmed: vi.fn() },
}));

import { PaymentService } from '../application/payment.service.js';
import { ChargeRequestSchema } from '../presentation/payment.dto.js';
import { DepositRequestSchema } from '../../wallet/presentation/wallet.dto.js';

const SUCCESS = {
  success: true,
  transactionId: 'txn_1',
  gatewayReference: 'gref_1',
  status: 'pending' as const,
  clientSecret: 'cs_test',
  intentionId: 'int_1',
  rawResponse: { id: 'gref_1' },
};

function input(overrides: Record<string, unknown> = {}) {
  return {
    referenceType: 'order' as const,
    referenceId: 42,
    amount: 100,
    currency: 'EGP',
    paymentMethod: 'card' as const,
    idempotencyKey: 'op-key-1',
    ...overrides,
  } as any;
}

let svc: PaymentService;

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  store.clear();
  nextId = 500;
  svc = new PaymentService();

  mocks.reservePayment.mockImplementation(async (data: any) => {
    calls.push('reserve');
    const existing = store.get(data.idempotencyKey);
    if (existing) return { id: existing.id, created: false, existing };
    const row = {
      id: nextId++,
      user_id: data.userId,
      idempotency_key: data.idempotencyKey,
      payment_status: 'created',
      amount: String(data.amount),
      currency: data.currency,
      reference_type: data.referenceType,
      reference_id: data.referenceId,
      booking_id: data.bookingId,
      order_id: data.orderId,
      payment_method: data.paymentMethod,
      request_fingerprint: data.requestFingerprint ?? null,
      gateway_reference: null,
    };
    store.set(data.idempotencyKey, row);
    return { id: row.id, created: true };
  });

  mocks.markGatewayInitiated.mockImplementation(async (id: number) => {
    for (const row of store.values()) if (row.id === id) row.payment_status = 'pending';
    return true;
  });
  mocks.markGatewayFailed.mockImplementation(async (id: number) => {
    for (const row of store.values()) if (row.id === id) row.payment_status = 'failed';
    return true;
  });
  mocks.markGatewayUncertain.mockImplementation(async (id: number) => {
    for (const row of store.values()) if (row.id === id && row.payment_status === 'created') row.payment_status = 'processing';
    return true;
  });
  mocks.findById.mockImplementation(async (id: number) => {
    for (const row of store.values()) if (row.id === id) return row;
    return null;
  });

  mocks.gatewayCharge.mockImplementation(async () => {
    calls.push('gateway');
    return SUCCESS;
  });
});

describe('B38-F1-04 — API boundary requires the key (Tests A & C)', () => {
  const chargeBody = {
    referenceType: 'order', referenceId: 42, amount: 100, paymentMethod: 'card',
  } as const;

  it('POST /payments/charge rejects a body without idempotencyKey', () => {
    expect(() => ChargeRequestSchema.parse(chargeBody)).toThrow();
    expect(() => ChargeRequestSchema.parse({ ...chargeBody, idempotencyKey: 'op-key-1' })).not.toThrow();
  });

  it('POST /wallet/deposit rejects a body without idempotencyKey', () => {
    expect(() => DepositRequestSchema.parse({ amount: 250, paymentMethod: 'card' })).toThrow();
    expect(() => DepositRequestSchema.parse({ amount: 250, paymentMethod: 'card', idempotencyKey: 'topup-key-1' })).not.toThrow();
  });
});

describe('B38-F1-04 — keyless charge/intention fail closed (Tests C & D)', () => {
  it('C: charge without a key rejects before reservation and provider', async () => {
    await expect(svc.charge(1, input({ idempotencyKey: undefined }))).rejects.toThrow(/idempotencyKey is required/i);

    expect(calls).toEqual([]);
    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('D: createGatewayIntention without a key rejects before reservation and provider', async () => {
    await expect(
      svc.createGatewayIntention(1, input({ idempotencyKey: undefined, referenceType: 'booking_prepare', referenceId: undefined })),
    ).rejects.toThrow(/idempotencyKey is required/i);

    expect(calls).toEqual([]);
    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('C: a keyed charge reserves BEFORE the provider and returns the session', async () => {
    const result = await svc.charge(1, input());

    expect(calls).toEqual(['reserve', 'gateway']);
    expect(result.success).toBe(true);
    expect((result as any).clientSecret).toBe('cs_test');
  });

  it('D: a keyed intention reserves BEFORE the provider and returns the client secret', async () => {
    const result = await svc.createGatewayIntention(1, input());

    expect(calls).toEqual(['reserve', 'gateway']);
    expect((result as any).clientSecret).toBe('cs_test');
    expect((result as any).intentionId).toBe('int_1');
  });

  it('C: a reservation failure prevents the provider call entirely', async () => {
    mocks.reservePayment.mockRejectedValueOnce(new Error('db down'));

    await expect(svc.charge(1, input())).rejects.toThrow('db down');

    expect(mocks.reservePayment).toHaveBeenCalledTimes(1);
    expect(calls).not.toContain('gateway');
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });
});

describe('B38-F1-04 — replay / conflict / unknown (Tests E, F, G)', () => {
  it('E: two attempts with the same key initiate at most one gateway call', async () => {
    const first = await svc.charge(1, input());
    const retry = await svc.charge(1, input());

    expect(first.success).toBe(true);
    expect((retry as any).idempotent).toBe(true);
    expect((retry as any).inProgress).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c === 'reserve')).toHaveLength(2);
  });

  it('F: same key with a different payload returns 409 and never charges again', async () => {
    await svc.charge(1, input());

    await expect(svc.charge(1, input({ amount: 250 }))).rejects.toThrow(/different payment payload/i);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
  });

  it('G: an unknown outcome keeps the reservation and a retry cannot charge again', async () => {
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: false,
      transactionId: '',
      status: 'pending',
      outcome: 'unknown',
      errorMessage: 'gateway timeout',
    });

    const result = await svc.charge(1, input());

    expect(result.success).toBe(false);
    expect((result as any).unknown).toBe(true);
    expect((result as any).status).toBe('processing');
    expect(mocks.markGatewayUncertain).toHaveBeenCalledTimes(1);
    // No terminal failure was written.
    expect(mocks.markGatewayFailed).not.toHaveBeenCalled();

    const retry = await svc.charge(1, input());
    expect((retry as any).inProgress).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
  });
});

describe('B38-F1-04 — static gateway-call inventory (Test I)', () => {
  const serviceSrc = readBackend('src/modules/payment/application/payment.service.ts');

  it('has exactly ONE direct provider charge call in the payment service', () => {
    const occurrences = serviceSrc.match(/paymentGateway\.charge\(/g) ?? [];
    expect(occurrences).toHaveLength(1);
  });

  it('the only provider call lives inside executeReservedGatewayOperation and follows the reservation', () => {
    const start = serviceSrc.indexOf('async executeReservedGatewayOperation(');
    expect(start).toBeGreaterThan(-1);

    const nextMember = serviceSrc.indexOf('\n  /**', start);
    const body = serviceSrc.slice(start, nextMember === -1 ? undefined : nextMember);

    expect(body).toContain('paymentGateway.charge({');
    // No insert-after-the-gateway inside the provider method.
    expect(body).not.toMatch(/paymentRepository\.create\(/);
    // The reservation is a separate, earlier step by construction.
    expect(serviceSrc.indexOf('async reserveGatewayOperation(')).toBeLessThan(start);
  });

  it('contains no gateway-first legacy method anywhere in the backend', () => {
    expect(serviceSrc).not.toMatch(/chargeByGatewayLegacy|createGatewayIntentionLegacy/);

    const legacyRefs = [
      'src/modules/payment/application/payment.service.ts',
      'src/modules/booking/application/booking.service.ts',
    ].filter((rel) => /chargeByGatewayLegacy|createGatewayIntentionLegacy/.test(readBackend(rel)));
    expect(legacyRefs).toEqual([]);
  });

  it('every keyed gateway initiator still supplies a stable idempotency key (Test H)', () => {
    const callers = [
      'src/modules/marketplace/application/marketplace.service.ts',
      'src/modules/academy/application/player-academy-payment.service.ts',
      'src/modules/tournaments/application/tournament.service.ts',
      'src/modules/tournaments/application/participant-draw.service.ts',
      'src/modules/booking/application/recurring-payment.service.ts',
      'src/modules/booking/application/booking.service.ts',
      'src/modules/organisations/application/org-portal.service.ts',
      'src/modules/auth/application/auth.service.ts',
    ];

    for (const rel of callers) {
      const source = readBackend(rel);
      expect(source, rel).toMatch(/paymentService\.(charge|createGatewayIntention)/);
      expect(source, rel).toContain('idempotencyKey');
    }
  });
});
