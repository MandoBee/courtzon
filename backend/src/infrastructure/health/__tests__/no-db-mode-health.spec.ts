// ============================================================================
// CZ-022 — diagnostic health response (NO DATABASE, NO REDIS).
// mysql2 pool and Redis client are mocked; diagnostic mode must not call them.
// ============================================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getPoolSpy, redisPingSpy } = vi.hoisted(() => ({
  getPoolSpy: vi.fn(),
  redisPingSpy: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: getPoolSpy }));
vi.mock('../../redis/redis.client.js', () => ({
  getRedisClient: () => ({ ping: redisPingSpy }),
}));

const KEY = 'COURTZON_NO_DB_MODE';
const saved = process.env[KEY];

beforeEach(() => {
  getPoolSpy.mockReset();
  redisPingSpy.mockReset();
  delete process.env[KEY];
  vi.resetModules();
});

afterEach(() => {
  if (saved === undefined) delete process.env[KEY];
  else process.env[KEY] = saved;
  vi.resetModules();
});

describe('diagnostic health — pure module', () => {
  it('reports diagnostic mode and never-full readiness', async () => {
    const { getDiagnosticHealth, isDiagnosticHealthStatus } = await import(
      '../diagnostic-health.service.js'
    );
    const health = getDiagnosticHealth();

    expect(health.status).toBe('degraded');
    expect(health.mode).toBe('no-database');
    expect(health.ready).toBe(false);
    expect(health.service).toBe('courtzon-v2-backend-diagnostic');
    expect(health.checks.database.status).toBe('disabled');
    expect(health.checks.redis.status).toBe('disabled');
    expect(isDiagnosticHealthStatus(health)).toBe(true);
    expect(isDiagnosticHealthStatus({ mode: 'normal' })).toBe(false);
  });
});

describe('health.service.ts — explicit diagnostic branch', () => {
  it('getHealth() returns the diagnostic body without calling DB or Redis', async () => {
    process.env[KEY] = '1';
    const { getHealth } = await import('../health.service.js');

    const result = await getHealth();

    expect((result as any).mode).toBe('no-database');
    expect(result).toHaveProperty('ready', false);
    expect(result.status).toBe('degraded');
    expect(result.checks.database.status).toBe('disabled');
    expect(result.checks.redis.status).toBe('disabled');
    expect(getPoolSpy).not.toHaveBeenCalled();
    expect(redisPingSpy).not.toHaveBeenCalled();
  });

  it('healthDatabase() returns disabled state without calling getPool', async () => {
    process.env[KEY] = '1';
    const { healthDatabase } = await import('../health.service.js');

    const result = await healthDatabase();

    expect(result.status).toBe('disabled');
    expect(result.database).toBe('not-connected');
    expect(result.tables).toBe(0);
    expect((result as any).mode).toBe('no-database');
    expect(getPoolSpy).not.toHaveBeenCalled();
  });

  it('normal mode still uses the existing DB and Redis health checks', async () => {
    process.env[KEY] = '0';
    const execute = vi.fn().mockResolvedValue([[{ ok: 1 }]]);
    getPoolSpy.mockReturnValue({ execute } as any);
    redisPingSpy.mockResolvedValue('PONG');
    const { getHealth } = await import('../health.service.js');

    const result = await getHealth();

    expect(result.status).toBe('ok');
    expect(result).not.toHaveProperty('mode');
    expect(getPoolSpy).toHaveBeenCalled();
    expect(execute).toHaveBeenCalledWith('SELECT 1 AS ok');
    expect(redisPingSpy).toHaveBeenCalled();
  });
});
