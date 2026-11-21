import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

/**
 * Isolated Auth Batch 1D HTTP regression.
 *
 * Boots a minimal Fastify harness with the real GET /auth/me route, controller,
 * auth middleware and SessionRepository. MySQL, mysql2 and Redis are mocked at
 * their module boundaries; infrastructure modules that can create timers,
 * workers or queues are replaced with inert test doubles. No full application
 * import is performed.
 */

const {
  savedEnv,
  fakePool,
  fakeExecute,
  fakeQuery,
  redisGuard,
  mysql2Guard,
  state,
  sessionLookupSql,
  refreshProbeSql,
  lastActivitySql,
} = vi.hoisted(() => {
  const keys = [
    'NODE_ENV',
    'LOG_LEVEL',
    'COURTZON_NO_DB_MODE',
    'DB_HOST',
    'DB_PORT',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
    'REDIS_HOST',
    'REDIS_PORT',
  ];
  const savedEnv: Record<string, string | undefined> = {};
  for (const key of keys) savedEnv[key] = process.env[key];

  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'silent';
  process.env.COURTZON_NO_DB_MODE = '0';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'not-a-real-user';
  process.env.DB_PASSWORD = 'not-a-real-password';
  process.env.DB_NAME = 'auth_me_probe_never_connected';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';

  const normalize = (value: unknown): string => String(value).replace(/\s+/g, ' ').trim();

  const sessionLookupSql = normalize(
    `SELECT us.user_id FROM user_sessions us
     JOIN users u ON u.id = us.user_id AND u.deleted_at IS NULL AND u.account_status = 'active'
     WHERE us.session_token_hash = ? AND us.is_revoked = FALSE AND us.expires_at > NOW()
     LIMIT 1`,
  );

  const refreshProbeSql = normalize(
    `SELECT us.user_id FROM user_sessions us
     JOIN users u ON u.id = us.user_id AND u.deleted_at IS NULL AND u.account_status = 'active'
     WHERE us.refresh_token_hash = ? AND us.is_revoked = FALSE AND us.refresh_token_expires_at > NOW()
     LIMIT 1`,
  );

  const lastActivitySql = normalize(
    `UPDATE user_sessions SET last_activity_at = NOW() WHERE session_token_hash = ? AND is_revoked = FALSE`,
  );

  const writeSql = /^\s*(INSERT|UPDATE|DELETE|REPLACE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|SET|CALL|LOAD|LOCK|UNLOCK)\b/i;

  const state: { mode: 'active' | 'empty' | 'error'; error: Error | null } = {
    mode: 'active',
    error: null,
  };

  const assertReadOnly = (sql: unknown): string => {
    const text = normalize(sql);
    if (writeSql.test(text)) {
      throw new Error(`Write SQL attempted in isolated Auth 1D test: ${text}`);
    }
    return text;
  };

  const fakeExecute = vi.fn(async (sql: unknown, params?: unknown) => {
    const text = assertReadOnly(sql);
    if (!Array.isArray(params) || params.length !== 1) {
      throw new Error(`Unexpected bound parameters for SQL: ${text}`);
    }
    if (text === sessionLookupSql) {
      return [[]];
    }
    if (text === refreshProbeSql) {
      if (state.mode === 'error') throw state.error ?? new Error('forced probe failure');
      if (state.mode === 'empty') return [[]];
      return [[{ user_id: 7 }]];
    }
    throw new Error(`Unrecognised SQL in isolated Auth 1D test: ${text}`);
  });

  const fakeQuery = vi.fn(async (sql: unknown) => {
    const text = assertReadOnly(sql);
    throw new Error(`Unrecognised query SQL in isolated Auth 1D test: ${text}`);
  });

  const fakePool = {
    execute: fakeExecute,
    query: fakeQuery,
    end: vi.fn(async () => undefined),
    getConnection: vi.fn(() => {
      throw new Error('Direct connections are forbidden in this test');
    }),
    config: { connectionLimit: 10 },
  };

  const redisGuard = vi.fn(() => {
    throw new Error('Redis access is forbidden in this test');
  });

  const mysql2Guard = {
    createPool: vi.fn(() => {
      throw new Error('mysql2.createPool is forbidden in this test');
    }),
    createConnection: vi.fn(() => {
      throw new Error('mysql2.createConnection is forbidden in this test');
    }),
  };

  return {
    savedEnv,
    fakePool,
    fakeExecute,
    fakeQuery,
    redisGuard,
    mysql2Guard,
    state,
    sessionLookupSql,
    refreshProbeSql,
    lastActivitySql,
  };
});

vi.mock('mysql2/promise', () => ({
  default: mysql2Guard,
  ...mysql2Guard,
}));

vi.mock('../../../database/mysql.js', () => ({
  createPool: vi.fn(() => fakePool),
  getPool: vi.fn(() => fakePool),
  closePool: vi.fn(async () => undefined),
  acquireConnection: vi.fn(() => {
    throw new Error('Connection acquisition is forbidden in this test');
  }),
}));

vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: redisGuard,
  closeRedisClient: vi.fn(async () => {
    throw new Error('Redis close is forbidden in this test');
  }),
}));

vi.mock('../../../shared/utils/logger.js', () => {
  const makeLogger = () => {
    const log: Record<string, unknown> = {};
    for (const method of ['trace', 'debug', 'info', 'warn', 'error', 'fatal']) {
      log[method] = () => undefined;
    }
    log.child = () => log;
    return log;
  };
  return {
    createModuleLogger: () => makeLogger(),
    logger: makeLogger(),
  };
});

vi.mock('../../../infrastructure/metrics/metrics.js', () => {
  const makeMetric = () => {
    const metric: Record<string, unknown> = {
      inc: () => undefined,
      observe: () => undefined,
      set: () => undefined,
      startTimer: () => () => undefined,
    };
    metric.labels = () => metric;
    return metric;
  };
  return {
    registry: {
      registerMetric: () => undefined,
      getSingleMetric: () => undefined,
      metrics: new Map(),
      clear: () => undefined,
    },
    httpRequestDuration: makeMetric(),
    httpRequestsTotal: makeMetric(),
    aggregateVersionConflictsTotal: makeMetric(),
    registerMetrics: () => undefined,
  };
});

vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBus: { emit: () => undefined, subscribe: () => undefined },
  eventBusV2: { emit: () => undefined, subscribe: () => undefined },
  OutboxPoller: class {},
  createSubscriberWorker: () => () => undefined,
  createEnvelope: (event: unknown) => event,
  generateUlid: () => 'test-ulid',
}));

vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: {
    add: async () => {
      throw new Error('Queue access is forbidden in this test');
    },
    getQueue: () => {
      throw new Error('Queue access is forbidden in this test');
    },
  },
  DEFAULT_QUEUE_NAME: 'default',
  NOTIFICATION_QUEUE_NAME: 'notifications',
  customBackoff: () => 0,
}));

const RAW_REFRESH_TOKEN = 'raw-refresh-cookie-value';
const WRITE_SQL = /^\s*(INSERT|UPDATE|DELETE|REPLACE|TRUNCATE|DROP|ALTER|CREATE|GRANT|REVOKE|SET|CALL|LOAD|LOCK|UNLOCK)\b/i;

const normalize = (value: unknown): string => String(value).replace(/\s+/g, ' ').trim();

let app: any;
let probeSpy: ReturnType<typeof vi.spyOn>;
let getProfileSpy: ReturnType<typeof vi.spyOn>;
let hashToken: (token: string) => string;

beforeAll(async () => {
  const { SessionRepository, sessionRepository } = await import('../infrastructure/repositories/session.repository.js');
  expect((sessionRepository as any).pool).toBe(fakePool);
  probeSpy = vi.spyOn(SessionRepository.prototype, 'findActiveSessionByRefreshTokenHash');

  const { authService } = await import('../application/auth.service.js');
  getProfileSpy = vi.spyOn(authService, 'getProfile');

  const tokenModule = await import('../../../shared/utils/token.js');
  hashToken = tokenModule.hashToken;

  const { getSessionToken } = await import('../../../shared/utils/auth-cookies.js');
  const { getPool } = await import('../../../database/mysql.js');
  const { initAuthMiddleware, authMiddleware } = await import('../../../shared/middleware/auth.middleware.js');
  const { authRoutes } = await import('../presentation/auth.routes.js');

  expect(mysql2Guard.createPool).not.toHaveBeenCalled();
  expect(mysql2Guard.createConnection).not.toHaveBeenCalled();

  // 1. Fresh Fastify instance.
  app = Fastify();

  // 2. Real cookie plugin, test-only secret.
  await app.register(cookie, { secret: 'auth-me-refresh-cookie-test-only-secret-0123456789' });

  // 3. Real middleware singleton, initialized exactly once.
  initAuthMiddleware({
    resolveUser: async (request) => {
      const sessionToken = getSessionToken(request);
      if (!sessionToken) return null;
      const sessionTokenHash = hashToken(sessionToken);
      const pool = getPool();
      const [rows] = await pool.execute<any[]>(sessionLookupSql, [sessionTokenHash]);
      const userId = rows.length ? Number(rows[0].user_id) : null;
      if (userId) {
        pool.execute(lastActivitySql, [sessionTokenHash]).catch(() => {});
      }
      return userId;
    },
    checkRole: async () => false,
    checkPermission: async () => false,
    checkOrgApproved: async () => false,
    checkFinancialReportsAccess: async () => false,
  });

  // 4. Real global auth hook, matching app.ts.
  app.addHook('preHandler', authMiddleware);

  // 5. Real auth route registration.
  await app.register(authRoutes, { requireFeatureFlag: () => async () => {} });

  // 6. Boot the harness.
  await app.ready();
});

beforeEach(() => {
  state.mode = 'active';
  state.error = null;
  fakeExecute.mockClear();
  fakeQuery.mockClear();
  fakePool.getConnection.mockClear();
  redisGuard.mockClear();
  mysql2Guard.createPool.mockClear();
  mysql2Guard.createConnection.mockClear();
  probeSpy?.mockClear();
  getProfileSpy?.mockClear();
});

afterAll(async () => {
  if (app) await app.close();
  probeSpy?.mockRestore();
  getProfileSpy?.mockRestore();
  vi.restoreAllMocks();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function clearedCookie(response: any, name: 'session_token' | 'refresh_token'): boolean {
  return response.cookies.some(
    (cookie: { name: string; value?: string }) => cookie.name === name && cookie.value === '',
  );
}

function observedSql(): string[] {
  return [...fakeExecute.mock.calls, ...fakeQuery.mock.calls].map(([sql]) => normalize(sql));
}

function writeAttempted(): boolean {
  return [...fakeExecute.mock.calls, ...fakeQuery.mock.calls].some(([sql]) =>
    WRITE_SQL.test(normalize(sql)),
  );
}

describe('Auth Batch 1D — isolated GET /auth/me refresh-session probe', () => {
  it('GET /auth/me keeps cookies when an active refresh session exists', async () => {
    const expectedHash = hashToken(RAW_REFRESH_TOKEN);

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
      cookies: { refresh_token: RAW_REFRESH_TOKEN },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user: null });
    expect(Object.keys(response.json())).toEqual(['user']);

    expect(probeSpy).toHaveBeenCalledTimes(1);
    expect(probeSpy).toHaveBeenCalledWith(expectedHash);
    expect(expectedHash).not.toBe(RAW_REFRESH_TOKEN);

    expect(fakeExecute).toHaveBeenCalledTimes(1);
    expect(observedSql()).toEqual([refreshProbeSql]);
    expect(fakeExecute.mock.calls[0][1]).toEqual([expectedHash]);
    expect(fakeQuery).not.toHaveBeenCalled();
    expect(observedSql()).not.toContain(sessionLookupSql);
    expect(observedSql()).not.toContain(lastActivitySql);

    expect(clearedCookie(response, 'session_token')).toBe(false);
    expect(clearedCookie(response, 'refresh_token')).toBe(false);
    expect(getProfileSpy).not.toHaveBeenCalled();
    expect(writeAttempted()).toBe(false);
    expect(fakePool.getConnection).not.toHaveBeenCalled();
    expect(redisGuard).not.toHaveBeenCalled();
    expect(mysql2Guard.createPool).not.toHaveBeenCalled();
    expect(mysql2Guard.createConnection).not.toHaveBeenCalled();
  });

  it('GET /auth/me clears cookies when the refresh session probe finds no active session', async () => {
    state.mode = 'empty';
    const expectedHash = hashToken(RAW_REFRESH_TOKEN);

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
      cookies: { refresh_token: RAW_REFRESH_TOKEN },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user: null });
    expect(Object.keys(response.json())).toEqual(['user']);
    expect(probeSpy).toHaveBeenCalledTimes(1);
    expect(probeSpy).toHaveBeenCalledWith(expectedHash);

    expect(fakeExecute).toHaveBeenCalledTimes(1);
    expect(observedSql()).toEqual([refreshProbeSql]);
    expect(fakeExecute.mock.calls[0][1]).toEqual([expectedHash]);
    expect(fakeQuery).not.toHaveBeenCalled();
    expect(observedSql()).not.toContain(sessionLookupSql);
    expect(observedSql()).not.toContain(lastActivitySql);

    expect(clearedCookie(response, 'session_token')).toBe(true);
    expect(clearedCookie(response, 'refresh_token')).toBe(true);
    expect(writeAttempted()).toBe(false);
    expect(fakePool.getConnection).not.toHaveBeenCalled();
    expect(redisGuard).not.toHaveBeenCalled();
    expect(mysql2Guard.createPool).not.toHaveBeenCalled();
    expect(mysql2Guard.createConnection).not.toHaveBeenCalled();
  });

  it('GET /auth/me propagates repository failures without a false success or cookie clearing', async () => {
    state.mode = 'error';
    state.error = new Error('db down');

    const response = await app.inject({
      method: 'GET',
      url: '/auth/me',
      cookies: { refresh_token: RAW_REFRESH_TOKEN },
    });

    expect(response.statusCode).toBe(500);
    const body = response.json();
    expect(body.error).toBe('INTERNAL_ERROR');
    expect(body.code).toBe('SYSTEM_INTERNAL_ERROR');
    expect(body.message).toBe('db down');
    expect(body).not.toEqual({ user: null });

    expect(probeSpy).toHaveBeenCalledTimes(1);
    expect(probeSpy).toHaveBeenCalledWith(hashToken(RAW_REFRESH_TOKEN));

    expect(fakeExecute).toHaveBeenCalledTimes(1);
    expect(observedSql()).toEqual([refreshProbeSql]);
    expect(fakeExecute.mock.calls[0][1]).toEqual([hashToken(RAW_REFRESH_TOKEN)]);
    expect(fakeQuery).not.toHaveBeenCalled();
    expect(observedSql()).not.toContain(sessionLookupSql);
    expect(observedSql()).not.toContain(lastActivitySql);

    expect(clearedCookie(response, 'session_token')).toBe(false);
    expect(clearedCookie(response, 'refresh_token')).toBe(false);
    expect(writeAttempted()).toBe(false);
    expect(fakePool.getConnection).not.toHaveBeenCalled();
    expect(redisGuard).not.toHaveBeenCalled();
    expect(mysql2Guard.createPool).not.toHaveBeenCalled();
    expect(mysql2Guard.createConnection).not.toHaveBeenCalled();
  });
});
