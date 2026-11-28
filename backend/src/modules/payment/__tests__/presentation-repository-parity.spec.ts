// P7-03 Wave A batch 7 — payment presentation/repository parity.
// Unit-only: getPool, services and external clients are mocked; no real DB,
// Docker, gateway or Live access.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3307';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  findById: vi.fn(),
  refund: vi.fn(),
  resolveScope: vi.fn(),
  assertOrgAccess: vi.fn(),
  countryScope: vi.fn(),
  settlementGuard: vi.fn(),
  audit: vi.fn(),
  redisPing: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/payment.service.js', () => ({
  paymentService: {
    charge: vi.fn(), refund: mocks.refund, getPaymentStatus: vi.fn(),
    confirmPayment: vi.fn(), handleWebhook: vi.fn(), getTransactions: vi.fn(),
    syncPendingPayments: vi.fn(), expireStalePayments: vi.fn(), recoverPayment: vi.fn(),
  },
}));
vi.mock('../application/reconciliation.service.js', () => ({
  reconciliationService: { run: vi.fn(), getHistory: vi.fn() },
}));
vi.mock('../infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: { findById: mocks.findById },
}));
vi.mock('../application/payment-refund-scope.js', () => ({
  resolvePaymentRefundScope: mocks.resolveScope,
}));
vi.mock('../../financial/application/financial-entitlement.service.js', () => ({
  financialEntitlementService: { assertNoActiveSettlementReservation: mocks.settlementGuard },
}));
vi.mock('../../settlement/presentation/unified-settlement.controller.js', () => ({
  assertOrgAccess: mocks.assertOrgAccess,
}));
vi.mock('../../rbac/application/user-country-scope.js', () => ({
  getUserCountryScope: mocks.countryScope,
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.audit }));
vi.mock('../../../shared/utils/build-info.js', () => ({
  getAppVersion: () => 'test-version',
  getExpectedMigration: () => '164_test',
  getGitCommit: () => 'test-commit',
}));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ ping: mocks.redisPing }),
}));

const { healthHandler, productionReadinessHandler, refundHandler } =
  await import('../presentation/payment.controller.js');

function req(overrides: any = {}): any {
  return {
    query: {}, params: {}, body: {}, userId: 1, ip: '127.0.0.1', headers: { 'user-agent': 'vitest' },
    ...overrides,
  };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('PAYMENT_GATEWAY_PROVIDER', 'mock');
  vi.stubEnv('NODE_ENV', 'test');
  mocks.redisPing.mockRejectedValue(new Error('redis unavailable'));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('payment presentation has zero direct database access', () => {
  it('payment.controller.ts contains no pool/connection calls or raw SQL', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/payment.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'mysql.js', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('paymentPresentationRepository');
  });
});

describe('payment health output', () => {
  it('owns the six aggregate queries and preserves the health response shape', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ payment_status: 'pending', cnt: 3 }, { payment_status: 'processing', cnt: 1 }]])
      .mockResolvedValueOnce([[{ cnt: 2 }]])
      .mockResolvedValueOnce([[{ cnt: 4 }]])
      .mockResolvedValueOnce([[{ last_at: '2026-11-25T10:00:00Z' }]])
      .mockResolvedValueOnce([[{ total: 10, paid: 7, failed: 2, refunded: 1 }]])
      .mockResolvedValueOnce([[{ filename: '164_test_up.sql' }]]);
    const reply = res();

    await healthHandler(req(), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(6);
    expect(String(mocks.execute.mock.calls[0][0])).toContain("payment_status IN ('created','pending','processing')");
    expect(String(mocks.execute.mock.calls[4][0])).toContain('FROM payment_transactions');
    expect(String(mocks.execute.mock.calls[5][0])).toBe('SELECT filename FROM migration_history ORDER BY id DESC LIMIT 1');
    expect(reply.out.sent).toMatchObject({
      status: 'ok',
      applicationVersion: 'test-version',
      gitCommit: 'test-commit',
      provider: 'mock',
      gatewayConfigured: true,
      gatewayConnectivity: 'unknown',
      pending: { pending: 3, processing: 1 },
      staleOver15min: 2,
      failedLastHour: 4,
      lastWebhookAt: '2026-11-25T10:00:00Z',
      metrics: {
        totalPayments7d: 10, successCount7d: 7, failedCount7d: 2,
        successRate7d: 70, refundedCount7d: 1,
      },
      databaseMigrationVersion: '164_test_up.sql',
      expectedMigrationVersion: '164_test',
      migrationSynced: true,
    });
  });

  it('uses zero defaults for empty aggregate rows', async () => {
    mocks.execute.mockResolvedValue([[]]);
    const reply = res();
    await healthHandler(req(), reply);
    expect(reply.out.sent.pending).toEqual({});
    expect(reply.out.sent.metrics).toMatchObject({
      totalPayments7d: 0, successCount7d: 0, failedCount7d: 0,
      successRate7d: null, refundedCount7d: 0,
    });
    expect(reply.out.sent.databaseMigrationVersion).toBe('none');
  });

  it('propagates database errors without responding', async () => {
    const error = new Error('db down');
    mocks.execute.mockRejectedValueOnce(error);
    const reply = res();
    await expect(healthHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });
});

describe('production readiness output', () => {
  it('reads schema/migration state through the repository and keeps check semantics', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ COLUMN_TYPE: "enum('created','pending','processing','paid','failed')" }]])
      .mockResolvedValueOnce([[{ filename: '164_test_up.sql' }]]);
    const reply = res();

    await productionReadinessHandler(req(), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('information_schema.COLUMNS');
    expect(String(mocks.execute.mock.calls[1][0])).toBe('SELECT filename FROM migration_history ORDER BY id DESC LIMIT 1');
    expect(reply.out.sent.checks.db_schema_aligned.status).toBe('PASS');
    expect(reply.out.sent.checks.migrations_applied).toEqual({
      status: 'PASS', detail: 'Last migration: 164_test_up.sql',
    });
    expect(reply.out.sent.checks.replay_protection.status).toBe('WARNING');
    expect(reply.out.sent.provider).toBe('mock');
    expect(reply.out.sent.overall).toBe('NOT_READY');
  });

  it('fails the schema check when the enum is incomplete', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ COLUMN_TYPE: "enum('created','paid')" }]])
      .mockResolvedValueOnce([[]]);
    const reply = res();
    await productionReadinessHandler(req(), reply);
    expect(reply.out.sent.checks.db_schema_aligned.status).toBe('FAIL');
    expect(reply.out.sent.checks.migrations_applied.status).toBe('WARNING');
  });
});

describe('refund country-scope data access', () => {
  const payment = {
    id: 900, amount: '100.00', payment_status: 'paid', reference_type: 'booking',
    reference_id: 55, booking_id: 55, order_id: null,
  };

  beforeEach(() => {
    mocks.findById.mockResolvedValue(payment);
    mocks.resolveScope.mockReturnValue({
      paymentId: 900, referenceType: 'booking', hasEntitlements: true,
      entitlementScopes: [{ sourceType: 'booking', sourceIds: [55] }],
      organisationIds: [7, 8],
    });
    mocks.assertOrgAccess.mockResolvedValue(undefined);
    mocks.settlementGuard.mockResolvedValue(undefined);
    mocks.countryScope.mockResolvedValue({ isSystem: false, countryId: 3 });
    mocks.refund.mockResolvedValue({ refunded: true });
  });

  it('binds role and organisation ids and fails closed outside the country scope', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ '1': 1 }]])
      .mockResolvedValueOnce([[{ id: 7, country_id: 3 }, { id: 8, country_id: 9 }]]);
    const reply = res();

    await expect(refundHandler(req({
      params: { id: '900' },
      body: { transactionId: 900, amount: 100, reason: 'test' },
    }), reply)).rejects.toMatchObject({ name: 'ForbiddenError', statusCode: 403 });

    expect(mocks.execute.mock.calls[0][1]).toEqual([1]);
    expect(mocks.execute.mock.calls[1][0]).toContain('WHERE id IN (?,?)');
    expect(mocks.execute.mock.calls[1][1]).toEqual([7, 8]);
    expect(mocks.refund).not.toHaveBeenCalled();
    expect(reply.out.sent).toBeUndefined();
  });

  it('skips scope SQL for system scope and still refunds/audits', async () => {
    mocks.countryScope.mockResolvedValue({ isSystem: true, countryId: null });
    const reply = res();
    await refundHandler(req({
      params: { id: '900' },
      body: { transactionId: 900, amount: 100, reason: 'test' },
    }), reply);

    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.refund).toHaveBeenCalledWith(900, 100, 'test');
    expect(mocks.audit.mock.calls[0][0]).toMatchObject({ action: 'PAYMENT.REFUND', entityId: 900 });
    expect(reply.out.sent).toEqual({ refunded: true });
  });
});
