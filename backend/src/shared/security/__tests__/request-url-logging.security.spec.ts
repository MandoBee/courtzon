import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { requestCompletedHook, requestLogSerializers } from '../request-log-redaction.js';

/**
 * Phase 1F-4 — sensitive request-query logging regression.
 *
 * Tests use the SAME serializer and onResponse hook registered by app.ts, and
 * capture the real pino output through an in-memory Writable stream. Before the
 * fix (default Fastify serializer + raw-URL hook) tests A/B/C/E/F failed with
 * the sentinel values present in the logs.
 *
 * SAFETY: only Fastify.inject and an in-memory Writable stream are used. Health
 * service, build info and realtime are mocked. No MySQL, Redis, Docker, Live or
 * network access occurs.
 */

const savedNodeEnv = process.env.NODE_ENV;
const savedToken = process.env.API_DOCS_TOKEN;

const PLAIN_SECRET = 'PLAIN_QUERY_SENTINEL_0123456789';
const ENCODED_SECRET = 'ENCODED%5FQUERY%5FSENTINEL%5F0123456789';
const DECODED_SECRET = 'ENCODED_QUERY_SENTINEL_0123456789';
const FIRST_SECRET = 'FIRST_QUERY_SENTINEL_0123456789';
const SECOND_SECRET = 'SECOND_QUERY_SENTINEL_0123456789';
const THIRD_SECRET = 'THIRD_QUERY_SENTINEL_0123456789';
const MALFORMED_SECRET = 'MALFORMED%ZZQUERY%5FSENTINEL';
const FRAGMENT_SECRET = 'FRAGMENT_QUERY_SENTINEL_0123456789';
const HEALTH_SECRET = 'HEALTH_QUERY_SENTINEL_0123456789';
const TEST_DOCS_TOKEN = 'logging-regression-docs-token-0123456789';

vi.mock('../../../infrastructure/health/health.service.js', () => ({
  getHealth: vi.fn(async () => ({ status: 'ok', checks: {} })),
  healthDatabase: vi.fn(async () => ({ status: 'ok' })),
  healthRedis: vi.fn(async () => ({ status: 'ok' })),
  healthStorage: vi.fn(async () => ({ status: 'ok' })),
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

const { registerHealthRoutes } = await import('../../../infrastructure/health/routes.js');

let apps: FastifyInstance[] = [];

beforeEach(() => {
  process.env.NODE_ENV = 'production';
  process.env.API_DOCS_TOKEN = TEST_DOCS_TOKEN;
  apps = [];
});

afterEach(async () => {
  for (const app of apps) await app.close();
  apps = [];
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = savedNodeEnv;
  if (savedToken === undefined) delete process.env.API_DOCS_TOKEN;
  else process.env.API_DOCS_TOKEN = savedToken;
});

function createCaptureApp(useHealthRoutes = false) {
  const logs: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logs.push(chunk.toString());
      callback();
    },
  });

  // Exact production path: app.ts registers these same serializer/hook exports.
  const app = Fastify({
    logger: { level: 'info', stream, serializers: requestLogSerializers },
  });
  apps.push(app);

  app.addHook('onResponse', requestCompletedHook);

  if (useHealthRoutes) registerHealthRoutes(app);
  else app.get('/probe', async () => ({ ok: true }));

  return { app, logs };
}

function assertNoLeak(logs: string[], secrets: string[]): void {
  const raw = logs.join('\n');
  for (const secret of secrets) expect(raw).not.toContain(secret);
}

describe('Phase 1F-4 — request query secrets must never reach logs', () => {
  it('A — plain token query value is not logged', async () => {
    const { app, logs } = createCaptureApp();
    await app.inject({ method: 'GET', url: `/probe?token=${PLAIN_SECRET}&page=2` });

    assertNoLeak(logs, [PLAIN_SECRET]);
  });

  it('B — URL-encoded token name and value are not logged', async () => {
    const { app, logs } = createCaptureApp();
    await app.inject({ method: 'GET', url: `/probe?%74ok%65n=${ENCODED_SECRET}&page=2` });

    assertNoLeak(logs, [ENCODED_SECRET, DECODED_SECRET]);
  });

  it('C — repeated token parameters never expose a value', async () => {
    const { app, logs } = createCaptureApp();
    await app.inject({
      method: 'GET',
      url: `/probe?token=${FIRST_SECRET}&token=${SECOND_SECRET}&%74oken=${THIRD_SECRET}`,
    });

    assertNoLeak(logs, [FIRST_SECRET, SECOND_SECRET, THIRD_SECRET]);
  });

  it('D — ordinary query parameters remain useful and preserved', async () => {
    const { app, logs } = createCaptureApp();
    await app.inject({ method: 'GET', url: '/probe?page=2&sort=asc' });

    expect(logs.join('\n')).toContain('/probe?page=2&sort=asc');
  });

  it('E — malformed query strings fail closed', async () => {
    const { app, logs } = createCaptureApp();
    await app.inject({ method: 'GET', url: `/probe?token=${MALFORMED_SECRET}&page=2` });
    await app.inject({ method: 'GET', url: `/probe?token=${FRAGMENT_SECRET}#fragment` });

    assertNoLeak(logs, [MALFORMED_SECRET, 'MALFORMED', '%ZZ', FRAGMENT_SECRET]);
  });

  it('F — health endpoint still rejects query tokens and never logs them', async () => {
    const { app, logs } = createCaptureApp(true);
    const res = await app.inject({
      method: 'GET',
      url: `/health/version?token=${HEALTH_SECRET}`,
    });

    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain(HEALTH_SECRET);
    assertNoLeak(logs, [HEALTH_SECRET]);
  });

  it('G — normal request logging remains useful', async () => {
    const { app, logs } = createCaptureApp(true);
    await app.inject({ method: 'GET', url: '/health/live?foo=bar' });

    const parsed = logs.map((line) => JSON.parse(line));
    const messages = parsed.map((entry) => entry.msg);
    expect(messages).toContain('incoming request');
    expect(messages).toContain('request completed');

    const incoming = parsed.find((entry) => entry.msg === 'incoming request');
    const completed = parsed.find((entry) => entry.msg === 'request completed');
    expect(incoming?.req?.url).toContain('/health/live?foo=bar');
    expect(completed?.statusCode).toBe(200);
  });
});
