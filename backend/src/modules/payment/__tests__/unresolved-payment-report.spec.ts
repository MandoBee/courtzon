import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R3-C / B38-F1-02 — unresolved payment visibility (read-only report).
 *
 * No DB, no provider call. The repository is mocked; these tests prove the safe
 * field mapping, candidate classification and the absence of secrets or raw
 * provider payloads.
 */

const mocks = vi.hoisted(() => ({
  findOpenPaymentsWithoutReference: vi.fn(),
  findLegacyFailedCandidates: vi.fn(),
  gatewayCharge: vi.fn(),
  gatewayStatus: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(() => ({ execute: vi.fn(), query: vi.fn() })),
}));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: vi.fn() }));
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
    verifyWebhook: vi.fn(),
    charge: mocks.gatewayCharge,
    getTransactionStatus: mocks.gatewayStatus,
  },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findOpenPaymentsWithoutReference: mocks.findOpenPaymentsWithoutReference,
    findLegacyFailedCandidates: mocks.findLegacyFailedCandidates,
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: { markOutcome: vi.fn(), findOutcomeProjection: vi.fn(), expireConfirmed: vi.fn() },
}));

import { PaymentService } from '../application/payment.service.js';

let svc: PaymentService;

function failedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 20,
    user_id: 4,
    reference_type: 'wallet_topup',
    reference_id: 9,
    payment_status: 'failed',
    gateway_provider: 'paymob',
    idempotency_key: 'key-legacy',
    gateway_reference: null,
    gateway_response: null,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:05:00.000Z',
    age_minutes: 44000,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  svc = new PaymentService();
  mocks.findOpenPaymentsWithoutReference.mockResolvedValue([]);
  mocks.findLegacyFailedCandidates.mockResolvedValue([]);
});

describe('B38-R3-C — unresolved payments report', () => {
  it('maps an open no-reference row with a provider payload without exposing secrets', async () => {
    mocks.findOpenPaymentsWithoutReference.mockResolvedValueOnce([{
      id: 10,
      user_id: 2,
      reference_type: 'wallet_topup',
      reference_id: 7,
      booking_id: null,
      order_id: null,
      payment_status: 'created',
      idempotency_key: 'key-1',
      gateway_reference: null,
      gateway_response: JSON.stringify({
        requestFingerprint: 'fp-1',
        provider: {
          id: 'pi_secret_intention',
          intention_order_id: 9001,
          special_reference: 'wallet_topup_key-1',
          client_secret: 'cs_top_secret',
          token: 'auth-token-secret',
          order: { id: 9001 },
        },
      }),
      created_at: '2026-12-01T00:00:00.000Z',
      age_minutes: 3,
    }]);

    const report = await svc.getUnresolvedPayments(9999);

    expect(mocks.findOpenPaymentsWithoutReference).toHaveBeenCalledWith(500);
    expect(report.openWithoutReference).toHaveLength(1);
    expect(report.openWithoutReference[0]).toMatchObject({
      paymentId: 10,
      userId: 2,
      referenceType: 'wallet_topup',
      referenceId: 7,
      paymentStatus: 'created',
      ageMinutes: 3,
      idempotencyKey: 'key-1',
      hasGatewayReference: false,
      hasProviderPayload: true,
      providerReference: '9001',
      specialReference: 'wallet_topup_key-1',
      requestFingerprintPresent: true,
      outcome: 'unknown',
      classification: 'provider_payload_present',
      recoverableAutomatically: false,
    });

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('cs_top_secret');
    expect(serialized).not.toContain('auth-token-secret');
    expect(serialized).not.toContain('client_secret');
    expect(serialized).not.toContain('"token"');
    expect(report.openWithoutReference[0]).not.toHaveProperty('gateway_response');
  });

  it('labels a row with no provider payload as an unknown outcome, not a proven no-attempt', async () => {
    mocks.findOpenPaymentsWithoutReference.mockResolvedValueOnce([{
      id: 11,
      user_id: 3,
      reference_type: 'wallet_topup',
      reference_id: 8,
      payment_status: 'processing',
      idempotency_key: 'key-2',
      gateway_reference: '',
      gateway_response: null,
      created_at: '2026-12-01T00:00:00.000Z',
      age_minutes: 42,
    }]);

    const report = await svc.getUnresolvedPayments();

    expect(report.openWithoutReference[0]).toMatchObject({
      paymentId: 11,
      hasGatewayReference: false,
      hasProviderPayload: false,
      providerReference: null,
      classification: 'unknown_outcome_no_reference',
      outcome: 'unknown',
      recoverableAutomatically: false,
    });
    expect(report.limitations.join(' ')).toMatch(/does not prove the provider was never called/i);
  });

  it('returns only the rows supplied by the repository (terminal exclusion is a query concern)', async () => {
    const report = await svc.getUnresolvedPayments();

    expect(report.openWithoutReference).toEqual([]);
    expect(report.legacyFailedCandidates).toEqual([]);
    expect(report.limits).toMatchObject({ perCategory: 100, legacySinceDays: 30 });
  });
});

describe('B38-F1-02 — legacy failed candidates', () => {
  // Test A — no reference remains visible.
  it('A: a failed row without a gateway reference stays visible', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([failedRow()]);

    const report = await svc.getUnresolvedPayments(50);

    expect(mocks.findLegacyFailedCandidates).toHaveBeenCalledWith(50, 30);
    expect(report.legacyFailedCandidates[0]).toMatchObject({
      paymentId: 20,
      paymentStatus: 'failed',
      gatewayProvider: 'paymob',
      hasGatewayReference: false,
      classification: 'failed_without_gateway_reference',
      candidateOnly: true,
      updatedAt: '2026-11-01T00:05:00.000Z',
    });
    expect(report.legacyFailedCandidates[0].inclusionReason).toMatch(/definitive rejection or a path that never reached the provider/i);
  });

  // Test B — ref-bearing failed rows are now discoverable.
  it('B: a failed row with a non-empty gateway reference is now visible', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([
      failedRow({ id: 21, gateway_reference: '900123', gateway_response: null }),
    ]);

    const report = await svc.getUnresolvedPayments();

    expect(report.legacyFailedCandidates).toHaveLength(1);
    expect(report.legacyFailedCandidates[0]).toMatchObject({
      paymentId: 21,
      hasGatewayReference: true,
      classification: 'failed_with_gateway_reference',
      candidateOnly: true,
    });
    expect(report.legacyFailedCandidates[0].inclusionReason).toMatch(/proves? success or a timeout/i);
  });

  // Test C — NULL / empty / whitespace references are consistent and unique.
  it('C: NULL, empty and whitespace-only references classify as no-reference without duplicates', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([
      failedRow({ id: 30, gateway_reference: null }),
      failedRow({ id: 31, gateway_reference: '' }),
      failedRow({ id: 32, gateway_reference: '   ' }),
      failedRow({ id: 33, gateway_reference: '  900333  ' }),
    ]);

    const report = await svc.getUnresolvedPayments();

    const rows = report.legacyFailedCandidates;
    expect(rows).toHaveLength(4);
    expect(new Set(rows.map((r) => r.paymentId)).size).toBe(4);
    expect(rows.filter((r) => r.classification === 'failed_without_gateway_reference').map((r) => r.paymentId))
      .toEqual([30, 31, 32]);
    expect(rows.find((r) => r.paymentId === 33)).toMatchObject({
      hasGatewayReference: true,
      classification: 'failed_with_gateway_reference',
    });
  });

  // Test D — candidate only; no unproven certainty.
  it('D: never asserts a misclassification or provider success', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([failedRow({ gateway_reference: '900123' })]);

    const report = await svc.getUnresolvedPayments();
    const candidate = report.legacyFailedCandidates[0];

    expect(candidate.classification).not.toBe('misclassified');
    expect(candidate).not.toHaveProperty('misclassified');
    expect(candidate).not.toHaveProperty('providerSuccess');
    expect(candidate.candidateOnly).toBe(true);
    expect(candidate.note).toMatch(/cannot prove/i);
    expect(candidate.note).toMatch(/never reopened automatically/i);
    expect(report.limitations.join(' ')).toMatch(/does not prove provider success/i);
    expect(report.limitations.join(' ')).toMatch(/does not prove a timeout/i);
    expect(report.limitations.join(' ')).toMatch(/never verifies with the provider/i);
  });

  // Test E — limit and lookback preserved.
  it('E: preserves the limit and 30-day lookback bounds', async () => {
    await svc.getUnresolvedPayments(9999);

    expect(mocks.findLegacyFailedCandidates).toHaveBeenCalledWith(500, 30);
    expect(mocks.findOpenPaymentsWithoutReference).toHaveBeenCalledWith(500);
    expect((await svc.getUnresolvedPayments(0)).limits).toMatchObject({ perCategory: 100, legacySinceDays: 30 });
  });

  // Test F — secrets/raw payloads never leave the report.
  it('F: excludes client secrets, tokens and raw provider payloads', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([
      failedRow({
        id: 40,
        gateway_reference: '900440',
        gateway_response: JSON.stringify({
          requestFingerprint: 'fp-40',
          provider: {
            id: 'int_secret_40',
            intention_order_id: 900440,
            special_reference: 'wallet_topup_key-legacy',
            client_secret: 'cs_super_secret',
            access_token: 'access-token-secret',
            credentials: { api_key: 'key-secret' },
          },
        }),
      }),
    ]);

    const report = await svc.getUnresolvedPayments();
    const serialized = JSON.stringify(report);

    expect(report.legacyFailedCandidates[0]).not.toHaveProperty('gateway_response');
    expect(serialized).not.toContain('cs_super_secret');
    expect(serialized).not.toContain('access-token-secret');
    expect(serialized).not.toContain('key-secret');
    expect(serialized).not.toContain('client_secret');
    // Only the safe derived provider reference/special reference are exposed.
    expect(report.legacyFailedCandidates[0]).toMatchObject({
      providerReference: '900440',
      specialReference: 'wallet_topup_key-legacy',
    });
  });

  // Test G — strictly read-only.
  it('G: performs no provider call, event emission or state mutation', async () => {
    mocks.findLegacyFailedCandidates.mockResolvedValueOnce([failedRow({ gateway_reference: '900123' })]);

    await svc.getUnresolvedPayments();

    // Only the two SELECT-style report queries ran (any other repository method
    // would be undefined in this mock and would throw).
    expect(mocks.findOpenPaymentsWithoutReference).toHaveBeenCalledTimes(1);
    expect(mocks.findLegacyFailedCandidates).toHaveBeenCalledTimes(1);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(mocks.gatewayStatus).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
