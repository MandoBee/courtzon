import { readFileSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Phase 1F-6 — public health error disclosure regression.
 *
 * SAFETY: health.service, the admin controller, auth middleware and build-info
 * are mocked. Real route handlers are registered and exercised through Fastify
 * in-process injection. No MySQL, Redis, Docker, Live or network access.
 */

const mocks = vi.hoisted(() => ({
  getHealth: vi.fn(),
  healthDatabase: vi.fn(),
  healthRedis: vi.fn(),
  healthStorage: vi.fn(),
  isDiagnosticHealthStatus: vi.fn(),
  adminAuthenticated: { value: false },
  adminPermitted: { value: false },
}));

const DB_SENTINEL = 'Access denied for user \'courtzon\'@\'internal-db:3307\' (using password: YES)';
const REDIS_SENTINEL = 'ECONNREFUSED internal-redis:6379 password=sentinel-secret';
const STORAGE_SENTINEL = '/srv/courtzon/private/uploads/secret-key';
const STORAGE_PATH_SENTINEL = '/srv/courtzon/app/uploads';
const VERSION_SENTINEL = 'BUILD_METADATA_SENTINEL';
const TEST_TOKEN = 'cz1f6-diagnostics-test-token-0123456789abcdef';

vi.mock('../health.service.js', () => ({
  getHealth: mocks.getHealth,
  healthDatabase: mocks.healthDatabase,
  healthRedis: mocks.healthRedis,
  healthStorage: mocks.healthStorage,
  isDiagnosticHealthStatus: mocks.isDiagnosticHealthStatus,
}));

vi.mock('../../../shared/utils/build-info.js', () => ({
  getBuildTime: () => VERSION_SENTINEL,
  getAppVersion: () => VERSION_SENTINEL,
  getExpectedMigration: () => VERSION_SENTINEL,
  getGitCommit: () => VERSION_SENTINEL,
  getGitCommitInfo: () => ({
    commit: VERSION_SENTINEL,
    source: 'image',
    consistent: true,
    mismatch: false,
    imageCommit: VERSION_SENTINEL,
    platformCommit: VERSION_SENTINEL,
  }),
}));

vi.mock('../../../shared/middleware/auth.middleware.js', () => ({
  authMiddleware: async (_request: any, reply: any) => {
    if (!mocks.adminAuthenticated.value) {
      return reply.status(401).send({ error: 'AUTHENTICATION_ERROR' });
    }
  },
  requirePermission: (_keys: string[]) => async (_request: any, reply: any) => {
    if (!mocks.adminPermitted.value) {
      return reply.status(403).send({ error: 'FORBIDDEN' });
    }
  },
}));

vi.mock('../../../modules/admin/presentation/admin.controller.js', () => {
  const stub = async (_request: any, reply: any) => reply.send({ ok: true });
  const names = [
    'getSettingsHandler', 'getSettingsMetadataHandler', 'getSettingsHistoryHandler',
    'getSettingCategoriesHandler', 'getSettingByKeyHandler', 'updateSettingHandler',
    'listProfilesHandler', 'createProfileHandler', 'applyProfileHandler',
    'archiveProfileHandler', 'deleteProfileHandler', 'listFeatureFlagsHandler',
    'createFeatureFlagHandler', 'updateFeatureFlagHandler', 'toggleFeatureFlagHandler',
    'deleteFeatureFlagHandler', 'getCacheStatsHandler', 'clearCacheHandler',
    'getQueueStatusHandler', 'getQueueJobsHandler', 'retryJobHandler',
    'drainQueueHandler', 'pauseQueueHandler', 'resumeQueueHandler',
    'getPublicSettingsHandler',
  ];
  const handlers: Record<string, unknown> = Object.fromEntries(names.map((name) => [name, stub]));
  handlers.getSystemHealthHandler = async (_request: any, reply: any) => reply.send({
    success: true,
    data: { database: { status: 'down', error: DB_SENTINEL }, detail: 'authorized-only detail' },
  });
  return handlers;
});

const { registerHealthRoutes } = await import('../routes.js');
const { adminRoutes } = await import('../../../modules/admin/presentation/admin.routes.js');

const savedToken = process.env.API_DOCS_TOKEN;
let healthApp: FastifyInstance;
let adminApp: FastifyInstance;

function okHealth() {
  return {
    status: 'ok',
    service: 'courtzon-v2-backend',
    uptime: 12,
    timestamp: '2026-01-01T00:00:00.000Z',
    checks: {
      database: { status: 'ok', latencyMs: 1 },
      redis: { status: 'ok', latencyMs: 1 },
      memory: { status: 'ok', usagePercent: 10, freeMb: 100, totalMb: 1000 },
    },
  };
}

function downHealth(error = DB_SENTINEL) {
  return {
    ...okHealth(),
    status: 'down',
    checks: {
      ...okHealth().checks,
      database: { status: 'down', error, latencyMs: 3 },
    },
  };
}

function assertNoSentinel(body: string): void {
  for (const sentinel of [DB_SENTINEL, REDIS_SENTINEL, STORAGE_SENTINEL, STORAGE_PATH_SENTINEL]) {
    expect(body).not.toContain(sentinel);
  }
}

beforeAll(async () => {
  healthApp = Fastify();
  registerHealthRoutes(healthApp);
  await healthApp.ready();

  adminApp = Fastify();
  await adminRoutes(adminApp);
  await adminApp.ready();
});

beforeEach(() => {
  process.env.API_DOCS_TOKEN = TEST_TOKEN;
  mocks.getHealth.mockReset().mockResolvedValue(okHealth());
  mocks.healthDatabase.mockReset().mockResolvedValue({ status: 'ok', database: 'connected', tables: 2 });
  mocks.healthRedis.mockReset().mockResolvedValue({ status: 'ok', connected: true });
  mocks.healthStorage.mockReset().mockResolvedValue({
    status: 'ok',
    uploadDir: STORAGE_PATH_SENTINEL,
    writable: true,
    freeDiskMb: 512,
  });
  mocks.isDiagnosticHealthStatus.mockReset().mockImplementation(
    (value: any) => value?.mode === 'no-database',
  );
  mocks.adminAuthenticated.value = true;
  mocks.adminPermitted.value = true;
});

afterAll(async () => {
  if (healthApp) await healthApp.close();
  if (adminApp) await adminApp.close();
  if (savedToken === undefined) delete process.env.API_DOCS_TOKEN;
  else process.env.API_DOCS_TOKEN = savedToken;
});

describe('Phase 1F-6 — public composite health', () => {
  it('A — MySQL failure returns a stable code, 503 and safe operational fields', async () => {
    mocks.getHealth.mockResolvedValue(downHealth());

    const res = await healthApp.inject({ method: 'GET', url: '/health' });
    const body = res.json();

    expect(res.statusCode).toBe(503);
    expect(body.status).toBe('down');
    expect(body.checks.database.status).toBe('down');
    expect(body.checks.database.latencyMs).toBe(3);
    expect(body.checks.database.error).toBe('DATABASE_UNAVAILABLE');
    expect(body.checks.redis.status).toBe('ok');
    assertNoSentinel(res.body);
  });

  it('B — Redis failure is sanitized on /health', async () => {
    mocks.getHealth.mockResolvedValue({
      ...okHealth(),
      status: 'down',
      checks: {
        ...okHealth().checks,
        redis: { status: 'down', connected: false, error: REDIS_SENTINEL, latencyMs: 4 },
      },
    });

    const res = await healthApp.inject({ method: 'GET', url: '/health' });
    const body = res.json();

    expect(res.statusCode).toBe(503);
    expect(body.checks.redis.error).toBe('REDIS_UNAVAILABLE');
    expect(body.checks.redis.status).toBe('down');
    assertNoSentinel(res.body);
  });
});

describe('Phase 1F-6 — public component diagnostics', () => {
  it('B/C — /health/redis hides raw Redis errors', async () => {
    mocks.healthRedis.mockResolvedValue({
      status: 'down',
      connected: false,
      error: REDIS_SENTINEL,
      latencyMs: 4,
    });

    const res = await healthApp.inject({ method: 'GET', url: '/health/redis' });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'down',
      connected: false,
      error: 'REDIS_UNAVAILABLE',
    });
    assertNoSentinel(res.body);
  });

  it('C — /health/database hides raw MySQL errors', async () => {
    mocks.healthDatabase.mockResolvedValue({
      status: 'down',
      database: 'disconnected',
      tables: 0,
      error: DB_SENTINEL,
      latencyMs: 5,
    });

    const res = await healthApp.inject({ method: 'GET', url: '/health/database' });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'down',
      database: 'disconnected',
      tables: 0,
      error: 'DATABASE_UNAVAILABLE',
    });
    assertNoSentinel(res.body);
  });

  it('E — /health/storage hides raw errors and absolute paths on failure', async () => {
    mocks.healthStorage.mockResolvedValue({
      status: 'down',
      uploadDir: STORAGE_PATH_SENTINEL,
      writable: false,
      freeDiskMb: 0,
      error: STORAGE_SENTINEL,
    });

    const res = await healthApp.inject({ method: 'GET', url: '/health/storage' });
    const body = res.json();

    expect(res.statusCode).toBe(503);
    expect(body).toMatchObject({ status: 'down', writable: false, freeDiskMb: 0 });
    expect(body.error).toBe('STORAGE_UNAVAILABLE');
    expect(body).not.toHaveProperty('uploadDir');
    assertNoSentinel(res.body);
  });

  it('F — /health/storage does not disclose uploadDir on success', async () => {
    const res = await healthApp.inject({ method: 'GET', url: '/health/storage' });
    const body = res.json();

    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ status: 'ok', writable: true, freeDiskMb: 512 });
    expect(body).not.toHaveProperty('uploadDir');
    assertNoSentinel(res.body);
  });
});

describe('Phase 1F-6 — readiness and no-DB contracts', () => {
  it('D — /health/ready keeps 503, status and ready:false while hiding the raw error', async () => {
    mocks.getHealth.mockResolvedValue(downHealth());

    const res = await healthApp.inject({ method: 'GET', url: '/health/ready' });
    const body = res.json();

    expect(res.statusCode).toBe(503);
    expect(body.status).toBe('down');
    expect(body.ready).toBe(false);
    expect(body.checks.database.error).toBe('DATABASE_UNAVAILABLE');
    expect(body.checks.database.status).toBe('down');
    assertNoSentinel(res.body);
  });

  it('I/J — no-DB mode keeps its fixed safe response fields', async () => {
    const diagnostic = {
      status: 'degraded',
      service: 'courtzon-v2-backend-diagnostic',
      mode: 'no-database',
      ready: false,
      uptime: 3,
      timestamp: '2026-01-01T00:00:00.000Z',
      checks: {
        database: { status: 'disabled', error: 'COURTZON_NO_DB_MODE=1 - database access is disabled' },
        redis: { status: 'disabled', error: 'COURTZON_NO_DB_MODE=1 - external services are not started' },
        memory: { status: 'ok', usagePercent: 10, freeMb: 100, totalMb: 1000 },
      },
    };
    mocks.getHealth.mockResolvedValue(diagnostic);
    mocks.healthDatabase.mockResolvedValue({
      status: 'disabled',
      database: 'not-connected',
      tables: 0,
      error: 'COURTZON_NO_DB_MODE=1',
      mode: 'no-database',
    });

    const [health, ready, database] = await Promise.all([
      healthApp.inject({ method: 'GET', url: '/health' }),
      healthApp.inject({ method: 'GET', url: '/health/ready' }),
      healthApp.inject({ method: 'GET', url: '/health/database' }),
    ]);

    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ mode: 'no-database', ready: false, status: 'degraded' });
    expect(health.json().checks.database.error).toBe('COURTZON_NO_DB_MODE=1 - database access is disabled');

    expect(ready.statusCode).toBe(503);
    expect(ready.json()).toMatchObject({ mode: 'no-database', ready: false, status: 'degraded' });

    expect(database.statusCode).toBe(200);
    expect(database.json()).toMatchObject({ mode: 'no-database', error: 'COURTZON_NO_DB_MODE=1' });
    assertNoSentinel(health.body);
    assertNoSentinel(ready.body);
    assertNoSentinel(database.body);
  });
});

describe('Phase 1F-6 — authorized admin diagnostics', () => {
  it('G — authorized /admin/health retains detailed diagnostics', async () => {
    const res = await adminApp.inject({ method: 'GET', url: '/admin/health' });

    expect(res.statusCode).toBe(200);
    expect(res.json().data.database.error).toBe(DB_SENTINEL);
    expect(res.json().data.detail).toBe('authorized-only detail');
  });

  it('G — unauthenticated and insufficiently authorized callers are rejected', async () => {
    mocks.adminAuthenticated.value = false;
    const unauthenticated = await adminApp.inject({ method: 'GET', url: '/admin/health' });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.body).not.toContain(DB_SENTINEL);

    mocks.adminAuthenticated.value = true;
    mocks.adminPermitted.value = false;
    const forbidden = await adminApp.inject({ method: 'GET', url: '/admin/health' });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.body).not.toContain(DB_SENTINEL);
  });

  it('G — real admin route sources retain their existing authorization guards', () => {
    const adminRoutesSource = readFileSync(
      new URL('../../../modules/admin/presentation/admin.routes.ts', import.meta.url),
      'utf-8',
    );
    const securityRoutesSource = readFileSync(
      new URL('../../../modules/security/presentation/security.routes.ts', import.meta.url),
      'utf-8',
    );

    expect(adminRoutesSource).toContain(
      "app.get('/admin/health', { preHandler: [requirePermission(['security.system-health'])] }",
    );
    expect(securityRoutesSource).toContain(
      "app.get('/admin/security/system-health', { preHandler: [superAdminGuard] }",
    );
  });
});

describe('Phase 1F-6 — unchanged probe contracts', () => {
  it('H/J — /health/live remains unchanged', async () => {
    const res = await healthApp.inject({ method: 'GET', url: '/health/live' });

    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
    expect(typeof res.json().uptime).toBe('number');
  });

  it('H — /health/version public response remains minimal', async () => {
    const res = await healthApp.inject({ method: 'GET', url: '/health/version' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    expect(res.body).not.toContain(VERSION_SENTINEL);
  });

  it('H — strong Bearer token still returns detailed /health/version diagnostics', async () => {
    const res = await healthApp.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      applicationVersion: VERSION_SENTINEL,
      expectedMigration: VERSION_SENTINEL,
      gitCommit: VERSION_SENTINEL,
    });
    expect(res.body).not.toContain(TEST_TOKEN);
  });

  it('H — query-token authentication remains rejected', async () => {
    const res = await healthApp.inject({
      method: 'GET',
      url: `/health/version?token=${TEST_TOKEN}`,
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    expect(res.body).not.toContain(TEST_TOKEN);
  });
});
