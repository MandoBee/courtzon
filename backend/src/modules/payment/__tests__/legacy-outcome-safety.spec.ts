import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R3-C / B38-F1-04 — legacy caller safety + keyless fail-closed.
 *
 * B38-F1-04 removed the gateway-first legacy methods entirely. The keyless
 * branches in `charge`/`createGatewayIntention` now fail closed BEFORE any
 * provider call or local write, so an ambiguous provider outcome can never
 * leave a charged operation with no durable local record.
 *
 * MOCKED unit tests: no MySQL, Redis or provider I/O.
 */

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  gatewayStatus: vi.fn(),
  findByIdempotencyKey: vi.fn(),
  create: vi.fn(),
  reservePayment: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })),
}));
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
    getTransactionStatus: mocks.gatewayStatus,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findByIdempotencyKey: mocks.findByIdempotencyKey,
    create: mocks.create,
    reservePayment: mocks.reservePayment,
    markGatewayInitiated: vi.fn(async () => true),
    markGatewayFailed: vi.fn(async () => true),
    markGatewayUncertain: vi.fn(async () => true),
    findById: vi.fn(async () => null),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: { markOutcome: vi.fn(), findOutcomeProjection: vi.fn(), expireConfirmed: vi.fn() },
}));

import { PaymentService } from '../application/payment.service.js';
import { isUnknownPaymentOutcome } from '../application/payment-outcome.util.js';

const CHARGE = {
  referenceType: 'booking' as const,
  referenceId: 55,
  amount: 250,
  currency: 'EGP',
  paymentMethod: 'card' as const,
  idempotencyKey: undefined as string | undefined,
};

const INTENTION = {
  ...CHARGE,
  referenceType: 'booking_prepare' as any,
  referenceId: undefined as any,
};

let svc: PaymentService;

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  mocks.findByIdempotencyKey.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: 700, traceId: 'trace-1' });
});

describe('B38-R3-C — unknown outcome helper', () => {
  it.each([
    [{ success: false, unknown: true }, true],
    [{ success: false, outcome: 'unknown' }, true],
    [{ success: false, status: 'processing' }, true],
    [{ success: false, status: 'failed', outcome: 'failed' }, false],
    [{ success: true, status: 'pending' }, false],
    [{}, false],
  ])('classifies %j as unknown=%s', (result, expected) => {
    expect(isUnknownPaymentOutcome(result)).toBe(expected);
  });

  it('never treats null/undefined as an unknown outcome', () => {
    expect(isUnknownPaymentOutcome(null)).toBe(false);
    expect(isUnknownPaymentOutcome(undefined)).toBe(false);
  });
});

describe('B38-F1-04 — keyless gateway paths fail closed', () => {
  it('charge without a key rejects before any reservation or provider call', async () => {
    await expect(svc.charge(1, CHARGE)).rejects.toThrow(/idempotencyKey is required/i);

    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('createGatewayIntention without a key rejects before any reservation or provider call', async () => {
    await expect(svc.createGatewayIntention(1, INTENTION)).rejects.toThrow(/idempotencyKey is required/i);

    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a keyed charge reserves first (gateway-first legacy code is gone)', async () => {
    mocks.reservePayment.mockResolvedValueOnce({ id: 901, created: true });
    mocks.gatewayCharge.mockResolvedValueOnce({
      success: true,
      transactionId: 'txn_1',
      gatewayReference: 'gref_1',
      status: 'pending',
      rawResponse: { id: 'gref_1' },
    });

    const result = await svc.charge(1, { ...CHARGE, idempotencyKey: 'key-abc-123' });

    expect(result.success).toBe(true);
    expect(mocks.reservePayment).toHaveBeenCalledTimes(1);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(mocks.reservePayment.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.gatewayCharge.mock.invocationCallOrder[0]);
  });
});
