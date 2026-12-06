import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R2-F1 — `bank_transfer` must never be accepted by the gateway-backed
 * `POST /payments/charge` endpoint.
 *
 * Before this hardening, `charge()` routed any non-card method to `chargeV2`,
 * which creates a payment row WITHOUT the idempotency key and immediately emits
 * `payment:succeeded` / `payment:completed`. Repeated bank-transfer requests
 * were therefore recorded as independent successful payments even though no
 * transfer had been verified.
 *
 * These are mocked unit tests (no MySQL, Redis or Paymob). They prove the
 * rejection happens BEFORE any reservation, persistence, provider call or
 * success event, and that card behaviour is unchanged.
 */

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  reservePayment: vi.fn(),
  markGatewayInitiated: vi.fn(),
  markGatewayFailed: vi.fn(),
  markGatewayUncertain: vi.fn(),
  findById: vi.fn(),
  create: vi.fn(),
  commandExecute: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })) }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: vi.fn() }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: mocks.commandExecute },
}));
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
    create: mocks.create,
    findByIdempotencyKey: vi.fn(async () => null),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: vi.fn(),
    findOutcomeProjection: vi.fn(),
    expireConfirmed: vi.fn(),
  },
}));

import { PaymentService } from '../application/payment.service.js';
import { ChargeRequestSchema } from '../presentation/payment.dto.js';
import { ValidationError } from '../../../shared/errors/app-error.js';
import { RecordPayoutSchema } from '../../refund/presentation/refund.dto.js';
import { WithdrawSchema } from '../../wallet/presentation/wallet.dto.js';

const SUCCESS = {
  success: true,
  transactionId: 'txn_1',
  gatewayReference: 'gref_1',
  status: 'pending' as const,
  clientSecret: 'cs_test',
  intentionId: 'int_1',
  rawResponse: { id: 'gref_1' },
};

function chargeInput(overrides: Record<string, unknown> = {}) {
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

const bankTransfer = (overrides: Record<string, unknown> = {}) =>
  chargeInput({ paymentMethod: 'bank_transfer', ...overrides });

const emittedEventNames = () => mocks.emit.mock.calls.map((call) => call[0]);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.emit.mockReset();
  mocks.reservePayment.mockResolvedValue({ id: 500, created: true });
  mocks.markGatewayInitiated.mockResolvedValue(true);
  mocks.gatewayCharge.mockResolvedValue(SUCCESS);
  mocks.create.mockResolvedValue({ id: 900 });
  mocks.commandExecute.mockResolvedValue({ status: 'ok' });
});

describe('B38-R2-F1 — POST /payments/charge rejects bank_transfer', () => {
  it('rejects bank_transfer at the API contract while card stays valid', () => {
    const body = { referenceType: 'order', referenceId: 42, amount: 100, idempotencyKey: 'op-key-1' };

    expect(() => ChargeRequestSchema.parse({ ...body, paymentMethod: 'bank_transfer' }))
      .toThrow(/Bank transfer is not supported/);
    expect(() => ChargeRequestSchema.parse({ ...body, paymentMethod: 'card' })).not.toThrow();
    expect(() => ChargeRequestSchema.parse(body)).not.toThrow();
  });

  it('returns a 400-class validation error, never a paid result', async () => {
    const svc = new PaymentService();

    let caught: any = null;
    try {
      await svc.charge(1, bankTransfer());
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught.statusCode).toBe(400);
    expect(caught.errorCode).toBe('VALIDATION_ERROR');
  });

  it('rejects before any reservation, row creation, provider call or event', async () => {
    const svc = new PaymentService();

    await expect(svc.charge(1, bankTransfer())).rejects.toBeInstanceOf(ValidationError);

    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(mocks.markGatewayInitiated).not.toHaveBeenCalled();
    expect(mocks.commandExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('repeated bank_transfer requests create zero payment rows and zero success events', async () => {
    const svc = new PaymentService();

    // Same key twice + a different key: none of them may create a payment.
    for (const key of ['bank-op-key-1', 'bank-op-key-1', 'bank-op-key-2']) {
      await expect(svc.charge(1, bankTransfer({ idempotencyKey: key })))
        .rejects.toBeInstanceOf(ValidationError);
    }

    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.reservePayment).not.toHaveBeenCalled();
    expect(emittedEventNames()).not.toContain('payment:succeeded');
    expect(emittedEventNames()).not.toContain('payment:completed');
  });

  it('card initiation is unchanged: one reservation then exactly one provider call', async () => {
    const svc = new PaymentService();

    const result: any = await svc.charge(1, chargeInput());

    expect(result.success).toBe(true);
    expect(result.status).toBe('pending');
    expect(mocks.reservePayment).toHaveBeenCalledTimes(1);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(mocks.commandExecute).not.toHaveBeenCalled();
    expect(emittedEventNames()).not.toContain('payment:succeeded');
  });

  it('valid bank-transfer payout workflows keep accepting bank_transfer', () => {
    // Refund payout (admin) and wallet withdrawal are separate flows and must
    // not be affected by the charge-endpoint rejection.
    expect(() => RecordPayoutSchema.parse({
      method: 'bank_transfer',
      amountCents: 5000,
      idempotencyKey: 'payout-key-1',
    })).not.toThrow();

    expect(() => WithdrawSchema.parse({ amount: 100, method: 'bank_transfer' })).not.toThrow();
  });
});
