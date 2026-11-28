import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { isStrongProductionToken } from '../../../shared/security/token-strength.js';

/**
 * CZ-015 — /health/version information disclosure regression + health-probe
 * compatibility.
 *
 * SAFETY: health.service.ts and build-info.ts are mocked. The real route
 * handlers registered by production (registerHealthRoutes) run in-process.
 * No MySQL, Redis, Docker, Live or network access is used.
 */

const savedToken = process.env.API_DOCS_TOKEN;
const savedStorage = process.env.STORAGE_PROVIDER;
const TEST_TOKEN = 'cz015-diagnostics-test-token-0123456789abcdef';
const WEAK_TOKEN_31 = '1234567890123456789012345678901';
const PLACEHOLDER_TOKEN_34 = 'replace-with-strong-api-docs-token';
const SENSITIVE_TOKENS = [
  'BUILD_TIME_SENTINEL',
  'APP_VERSION_SENTINEL',
  'MIGRATION_SENTINEL',
  'GIT_COMMIT_SENTINEL',
  'IMAGE_COMMIT_SENTINEL',
  'PLATFORM_COMMIT_SENTINEL',
  process.version,
  String(process.pid),
  String(process.ppid),
  'storage-sentinel-value',
];

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
});

vi.mock('../health.service.js', () => ({
  getHealth: vi.fn(async () => ({
    status: 'ok',
    service: 'courtzon-v2-backend',
    uptime: 12,
    timestamp: '2026-01-01T00:00:00.000Z',
    checks: {
      database: { status: 'ok', latencyMs: 1 },
      redis: { status: 'ok', latencyMs: 1 },
      memory: { status: 'ok', usagePercent: 10, freeMb: 100, totalMb: 1000 },
    },
  })),
  healthDatabase: vi.fn(async () => ({ status: 'ok', database: 'connected', tables: 1 })),
  healthRedis: vi.fn(async () => ({ status: 'ok', connected: true })),
  healthStorage: vi.fn(async () => ({ status: 'ok', writable: true })),
  isDiagnosticHealthStatus: vi.fn(() => false),
}));

vi.mock('../../../shared/utils/build-info.js', () => ({
  getBuildTime: () => 'BUILD_TIME_SENTINEL',
  getAppVersion: () => 'APP_VERSION_SENTINEL',
  getExpectedMigration: () => 'MIGRATION_SENTINEL',
  getGitCommit: () => 'GIT_COMMIT_SENTINEL',
  getGitCommitInfo: () => ({
    commit: 'GIT_COMMIT_SENTINEL',
    source: 'image',
    consistent: true,
    mismatch: false,
    imageCommit: 'IMAGE_COMMIT_SENTINEL',
    platformCommit: 'PLATFORM_COMMIT_SENTINEL',
  }),
}));

vi.mock('../../../realtime/index.js', () => ({
  getIO: () => { throw new Error('Socket.IO not initialized'); },
}));

const { registerHealthRoutes } = await import('../routes.js');

let app: FastifyInstance;

beforeAll(async () => {
  app = Fastify();
  registerHealthRoutes(app);
  await app.ready();
});

beforeEach(() => {
  process.env.API_DOCS_TOKEN = TEST_TOKEN;
  process.env.STORAGE_PROVIDER = 'storage-sentinel-value';
});

afterAll(async () => {
  if (app) await app.close();
  if (savedToken === undefined) delete process.env.API_DOCS_TOKEN;
  else process.env.API_DOCS_TOKEN = savedToken;
  if (savedStorage === undefined) delete process.env.STORAGE_PROVIDER;
  else process.env.STORAGE_PROVIDER = savedStorage;
});

function assertNoSensitiveData(raw: string): void {
  for (const secret of SENSITIVE_TOKENS) {
    expect(raw).not.toContain(secret);
  }
}

describe('CZ-015 — public /health/version', () => {
  it('unauthenticated response contains ONLY the approved minimal field', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/version' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    assertNoSensitiveData(res.body);
  });

  it('does not expose commit, build, migration, runtime, process or storage fields', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/version' });
    const body = res.json();

    const forbidden = [
      'buildTime', 'gitCommit', 'gitCommitSource', 'gitCommitConsistent',
      'gitCommitMismatch', 'imageGitCommit', 'platformGitCommit',
      'applicationVersion', 'expectedMigration', 'nodeVersion',
      'user', 'pid', 'ppid', 'storageProvider',
    ];
    for (const key of forbidden) expect(body).not.toHaveProperty(key);
    assertNoSensitiveData(res.body);
  });
});

describe('CZ-015 — authenticated diagnostics on /health/version', () => {
  it('valid Bearer API_DOCS_TOKEN returns the detailed diagnostics payload', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.applicationVersion).toBe('APP_VERSION_SENTINEL');
    expect(body.expectedMigration).toBe('MIGRATION_SENTINEL');
    expect(body.gitCommit).toBe('GIT_COMMIT_SENTINEL');
    expect(body.buildTime).toBe('BUILD_TIME_SENTINEL');
    expect(body.nodeVersion).toBe(process.version);
  });

  it('wrong Bearer token is rejected with a generic error', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: 'Bearer wrong-diagnostics-token' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    assertNoSensitiveData(res.body);
    expect(res.body).not.toContain(TEST_TOKEN);
    expect(res.body).not.toContain('wrong-diagnostics-token');
  });

  it('empty Bearer credential is rejected', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: 'Bearer ' },
    });

    expect(res.statusCode).toBe(401);
    assertNoSensitiveData(res.body);
  });

  it('a token in the query string is never accepted', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/health/version?token=${TEST_TOKEN}`,
    });

    expect(res.statusCode).toBe(401);
    assertNoSensitiveData(res.body);
    expect(res.body).not.toContain(TEST_TOKEN);
  });

  it('fails closed when no diagnostic token is configured', async () => {
    delete process.env.API_DOCS_TOKEN;
    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(401);
    assertNoSensitiveData(res.body);
  });
});

describe('Phase 1F-3 — detailed diagnostics token strength', () => {
  it('A — strong configured token with matching Bearer exposes detailed diagnostics', async () => {
    expect(isStrongProductionToken(TEST_TOKEN)).toBe(true);

    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      applicationVersion: 'APP_VERSION_SENTINEL',
      expectedMigration: 'MIGRATION_SENTINEL',
    });
    expect(res.body).not.toContain(TEST_TOKEN);
  });

  it('B — weak 31-character token is rejected even when supplied correctly', async () => {
    process.env.API_DOCS_TOKEN = WEAK_TOKEN_31;

    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${WEAK_TOKEN_31}` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    expect(res.body).not.toContain(WEAK_TOKEN_31);
    assertNoSensitiveData(res.body);
  });

  it('B2 — known placeholder of 32+ characters is rejected by the shared policy', async () => {
    process.env.API_DOCS_TOKEN = PLACEHOLDER_TOKEN_34;

    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${PLACEHOLDER_TOKEN_34}` },
    });

    expect(isStrongProductionToken(PLACEHOLDER_TOKEN_34)).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain(PLACEHOLDER_TOKEN_34);
    assertNoSensitiveData(res.body);
  });

  it('C — missing configured token is rejected', async () => {
    delete process.env.API_DOCS_TOKEN;

    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    assertNoSensitiveData(res.body);
  });

  it('D — incorrect Bearer token is rejected', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health/version',
      headers: { authorization: `Bearer ${WEAK_TOKEN_31}` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    expect(res.body).not.toContain(WEAK_TOKEN_31);
    assertNoSensitiveData(res.body);
  });

  it('E — missing Bearer token exposes only the public minimal contract', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/version' });

    // Detailed diagnostics are rejected; the pre-existing public health probe
    // contract is preserved (no sensitive build/process fields).
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    assertNoSensitiveData(res.body);
  });

  it('F — query-string token is rejected even with a valid Bearer header', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/health/version?token=${TEST_TOKEN}`,
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    expect(res.body).not.toContain(TEST_TOKEN);
    assertNoSensitiveData(res.body);
  });

  it('G — /health, /health/live and /health/ready retain existing behavior', async () => {
    const [health, live, ready] = await Promise.all([
      app.inject({ method: 'GET', url: '/health' }),
      app.inject({ method: 'GET', url: '/health/live' }),
      app.inject({ method: 'GET', url: '/health/ready' }),
    ]);

    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ status: 'ok', checks: { database: { status: 'ok' } } });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toMatchObject({ status: 'ok' });
    expect(typeof live.json().uptime).toBe('number');
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toMatchObject({ status: 'ok', checks: { redis: { status: 'ok' } } });
  });

  it('H — timing-safe comparison remains in use', () => {
    const docsAccess = readFileSync(
      new URL('../../../shared/security/docs-access.ts', import.meta.url),
      'utf-8',
    );
    const versionHealth = readFileSync(
      new URL('../version-health.ts', import.meta.url),
      'utf-8',
    );

    expect(docsAccess).toContain("from 'node:crypto'");
    expect(docsAccess).toContain('timingSafeEqual(a, b)');
    expect(versionHealth).toContain('isValidDocsBearerToken(bearer, expected)');
    expect(isStrongProductionToken(TEST_TOKEN)).toBe(true);
    expect(isStrongProductionToken(WEAK_TOKEN_31)).toBe(false);
  });
});

describe('CZ-015 — health probes remain operational', () => {
  it('GET /health stays operational with database/redis/memory checks', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      service: 'courtzon-v2-backend',
      checks: { database: { status: 'ok' }, redis: { status: 'ok' }, memory: { status: 'ok' } },
    });
  });

  it('GET /health/live stays operational', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/live' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
    expect(typeof res.json().uptime).toBe('number');
  });

  it('GET /health/ready stays operational', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', checks: { database: { status: 'ok' } } });
  });
});

describe('CZ-015 — consumer compatibility (static configuration)', () => {
  const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf-8');

  it('Docker, Coolify-compatible probes and Prometheus config are unchanged', () => {
    expect(read('../../../../Dockerfile')).toContain('/health/live');
    expect(read('../../../../../docker-compose.yml')).toContain('healthcheck:');
    expect(read('../../../../../monitoring/prometheus.yml')).toContain('"/metrics"');
  });

  it('repo validation scripts use the minimal public version contract', () => {
    expect(read('../../../../scripts/e2e-validation.mjs')).toContain('r.body.status');
    expect(read('../../../../../scripts/ci-arch-check.sh')).toContain('/health/version');
  });
});
