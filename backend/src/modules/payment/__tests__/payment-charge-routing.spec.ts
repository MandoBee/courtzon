import { describe, it, expect, vi, beforeEach } from 'vitest';

// Set required env vars BEFORE any imports that trigger env.ts
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '3307';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'courtzon2026';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = '127.0.0.1';
process.env.REDIS_PORT = '6379';
process.env.PAYMENT_GATEWAY_PROVIDER = 'paymob';
process.env.PAYMOB_API_KEY = 'test';
process.env.PAYMOB_SECRET = 'test';
process.env.PAYMOB_PUBLIC_KEY = 'test_pk';
process.env.PAYMOB_MERCHANT_ID = '12345';
process.env.NODE_ENV = 'test';

const h = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  reservePayment: vi.fn(),
  markGatewayInitiated: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: vi.fn() }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: vi.fn() } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: h.gatewayCharge,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    create: vi.fn().mockResolvedValue({ id: 100 }),
    findByIdempotencyKey: vi.fn().mockResolvedValue(null),
    reservePayment: h.reservePayment,
    markGatewayInitiated: h.markGatewayInitiated,
    markGatewayFailed: vi.fn(async () => true),
    markGatewayUncertain: vi.fn(async () => true),
    findById: vi.fn(async () => null),
  },
}));

import { PaymentService } from '../application/payment.service.js';

const CHARGE = {
  referenceType: 'order' as const,
  referenceId: 42,
  amount: 100,
  currency: 'EGP',
  paymentMethod: 'card' as const,
  returnUrl: 'https://example.com/return',
  idempotencyKey: 'order-key-1',
};

let svc: PaymentService;

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  h.reservePayment.mockResolvedValue({ id: 100, created: true });
  h.markGatewayInitiated.mockResolvedValue(true);
});

describe('PaymentService.charge() routing — card payments must reach the gateway', () => {
  it('card payment returns clientSecret and paymentUrl from the real gateway', async () => {
    h.gatewayCharge.mockResolvedValue({
      success: true,
      transactionId: 'gw_txn_1',
      gatewayReference: 'gw_ref_1',
      clientSecret: 'csk_test_abc123',
      intentionId: 'int_1',
      paymentUrl: 'https://accept.paymob.com/unifiedcheckout/?clientSecret=csk_test_abc123',
      status: 'pending',
      rawResponse: { id: 1, client_secret: 'csk_test_abc123' },
    });

    const result = await svc.charge(1, CHARGE);

    expect(result.success).toBe(true);
    expect((result as any).clientSecret).toBe('csk_test_abc123');
    expect((result as any).paymentUrl).toContain('accept.paymob.com');
    expect((result as any).paymentId).toBe(100);
    expect(h.gatewayCharge).toHaveBeenCalledTimes(1);
    // B38-F1-04 — the durable reservation is written before the provider call.
    expect(h.reservePayment).toHaveBeenCalledTimes(1);
    expect(h.reservePayment.mock.invocationCallOrder[0])
      .toBeLessThan(h.gatewayCharge.mock.invocationCallOrder[0]);
  });

  it('card payment with a definitive gateway failure returns success: false with error details', async () => {
    h.gatewayCharge.mockResolvedValue({
      success: false,
      transactionId: '',
      status: 'failed',
      outcome: 'failed',
      errorMessage: 'Insufficient funds',
    });

    const result = await svc.charge(1, { ...CHARGE, referenceId: 55, amount: 500 });

    expect(result.success).toBe(false);
    expect((result as any).errorMessage).toBe('Insufficient funds');
    expect(h.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(h.reservePayment).toHaveBeenCalledTimes(1);
  });

  it('card payment never reaches chargeV2 (which lacks gateway integration)', async () => {
    h.gatewayCharge.mockResolvedValue({
      success: true,
      transactionId: 'gw_txn_3',
      clientSecret: 'csk_test_verify',
      paymentUrl: 'https://accept.paymob.com/unifiedcheckout/?clientSecret=csk_test_verify',
      gatewayReference: 'gw_ref_3',
      status: 'pending',
      rawResponse: { id: 3 },
    });

    const result = await svc.charge(1, { ...CHARGE, referenceId: 99, amount: 50 });

    // If chargeV2 ran, these would be undefined — the exact bug we fixed
    expect((result as any).clientSecret).toBeDefined();
    expect((result as any).paymentUrl).toBeDefined();
    expect(h.gatewayCharge).toHaveBeenCalled();
  });

  // B38-F1-04 — no key means no provider call and no local write.
  it('a keyless card charge fails closed before the provider', async () => {
    await expect(svc.charge(1, { ...CHARGE, idempotencyKey: undefined })).rejects.toThrow(
      /idempotencyKey is required/i,
    );

    expect(h.reservePayment).not.toHaveBeenCalled();
    expect(h.gatewayCharge).not.toHaveBeenCalled();
  });
});
