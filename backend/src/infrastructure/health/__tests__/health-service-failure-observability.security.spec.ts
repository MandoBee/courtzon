import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Phase 1F-6 — internal observability for health failures.
 *
 * SAFETY: MySQL pool, Redis client, filesystem access and the module logger are
 * mocked. The real health.service.ts runs in-process; no DB/Redis/file write.
 */

const SENTINEL_MESSAGE =
  "Access denied for user 'courtzon'@'internal-db:3307' (using password: YES) /srv/courtzon/app/uploads";

const mocks = vi.hoisted(() => ({
  getPool: vi.fn(),
  redisPing: vi.fn(),
  accessSync: vi.fn(),
  statfsSync: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../redis/redis.client.js', () => ({
  getRedisClient: () => ({ ping: mocks.redisPing }),
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    accessSync: mocks.accessSync,
    statfsSync: mocks.statfsSync,
  };
});

vi.mock('../../../shared/utils/logger.js', () => {
  const child = {
    warn: mocks.warn,
    error: mocks.error,
    info: mocks.info,
    debug: mocks.debug,
  };
  return { createModuleLogger: () => child, logger: child };
});

const { healthDatabase, healthRedis, healthStorage } = await import('../health.service.js');

const savedNoDbMode = process.env.COURTZON_NO_DB_MODE;

function failureError(code: string): Error & { code: string } {
  const error = new Error(SENTINEL_MESSAGE) as Error & { code: string };
  error.name = 'Error';
  error.code = code;
  return error;
}

function assertNoSentinelLogged(): void {
  const logged = JSON.stringify(mocks.warn.mock.calls);
  expect(logged).not.toContain(SENTINEL_MESSAGE);
  expect(logged).not.toContain('courtzon');
  expect(logged).not.toContain('internal-db:3307');
  expect(logged).not.toContain('/srv/courtzon/app/uploads');
}

beforeEach(() => {
  process.env.COURTZON_NO_DB_MODE = '0';
  mocks.warn.mockReset();
  mocks.error.mockReset();
  mocks.info.mockReset();
  mocks.debug.mockReset();
  mocks.getPool.mockReset();
  mocks.redisPing.mockReset();
  mocks.accessSync.mockReset();
  mocks.statfsSync.mockReset();
  mocks.statfsSync.mockReturnValue({ bsize: 1024, bavail: 1024 });
});

afterAll(() => {
  if (savedNoDbMode === undefined) delete process.env.COURTZON_NO_DB_MODE;
  else process.env.COURTZON_NO_DB_MODE = savedNoDbMode;
});

describe('Phase 1F-6 — health service failure observability', () => {
  it('logs safe database error metadata once per failure transition', async () => {
    const execute = vi.fn();
    execute
      .mockResolvedValueOnce([[{ ok: 1 }]])
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(failureError('ER_ACCESS_DENIED_ERROR'))
      .mockRejectedValueOnce(failureError('ER_ACCESS_DENIED_ERROR'))
      .mockResolvedValueOnce([[{ ok: 1 }]])
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(failureError('ER_ACCESS_DENIED_ERROR'));
    mocks.getPool.mockReturnValue({ execute });

    // Clear any prior transition state, then start measuring.
    await healthDatabase();
    mocks.warn.mockClear();

    const first = await healthDatabase();
    const second = await healthDatabase();
    expect(first.error).toBe(SENTINEL_MESSAGE);
    expect(second.error).toBe(SENTINEL_MESSAGE);
    expect(mocks.warn).toHaveBeenCalledTimes(1);
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'database',
        errorName: 'Error',
        errorCode: 'ER_ACCESS_DENIED_ERROR',
      }),
      expect.stringContaining('detailed error withheld from public responses'),
    );
    assertNoSentinelLogged();

    // Recovery followed by the same failure is observable again, but not per probe.
    await healthDatabase();
    await healthDatabase();
    expect(mocks.warn).toHaveBeenCalledTimes(2);
    assertNoSentinelLogged();
  });

  it('logs safe Redis error metadata once per failure transition', async () => {
    mocks.redisPing
      .mockResolvedValueOnce('PONG')
      .mockRejectedValueOnce(failureError('ECONNREFUSED'))
      .mockRejectedValueOnce(failureError('ECONNREFUSED'));

    await healthRedis();
    mocks.warn.mockClear();

    const result = await healthRedis();
    expect(result.error).toBe(SENTINEL_MESSAGE);
    expect(mocks.warn).toHaveBeenCalledTimes(1);
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'redis',
        errorName: 'Error',
        errorCode: 'ECONNREFUSED',
      }),
      expect.stringContaining('detailed error withheld from public responses'),
    );
    assertNoSentinelLogged();
  });

  it('logs safe storage error metadata without recording the filesystem path', async () => {
    mocks.accessSync.mockImplementation(() => undefined);
    await healthStorage();
    mocks.warn.mockClear();

    mocks.accessSync.mockImplementation(() => {
      throw failureError('EACCES');
    });

    const result = await healthStorage();
    expect(result.error).toBe(SENTINEL_MESSAGE);
    expect(mocks.warn).toHaveBeenCalledTimes(1);
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        component: 'storage',
        errorName: 'Error',
        errorCode: 'EACCES',
      }),
      expect.stringContaining('detailed error withheld from public responses'),
    );
    assertNoSentinelLogged();
  });
});
