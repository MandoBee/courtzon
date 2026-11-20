// ============================================================================
// CZ-022 — fail-fast pool guards (NO DATABASE, NO CONNECTION).
//
// mysql2's createPool is mocked with a spy. In diagnostic mode every entry
// point must throw BEFORE the spy is called, which proves no pool object is
// created and therefore no connection can be acquired or SQL executed.
// ============================================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createPoolSpy } = vi.hoisted(() => ({ createPoolSpy: vi.fn() }));
vi.mock('mysql2/promise', () => ({ default: { createPool: createPoolSpy } }));

const KEYS = [
  'NODE_ENV',
  'COURTZON_MIGRATION_ENV',
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
  'REDIS_HOST',
  'REDIS_PORT',
  'COURTZON_NO_DB_MODE',
] as const;

const saved = new Map<string, string | undefined>(
  KEYS.map((key) => [key, process.env[key]]),
);

function setSafeTestEnv(noDb: '1' | '0'): void {
  process.env.NODE_ENV = 'test';
  process.env.COURTZON_MIGRATION_ENV = 'local';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3306';
  process.env.DB_USER = 'unit-test-user';
  process.env.DB_PASSWORD = 'unit-test-password';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
  process.env.COURTZON_NO_DB_MODE = noDb;
}

beforeEach(() => {
  createPoolSpy.mockClear();
  vi.resetModules();
});

afterEach(() => {
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
});

async function loadMysql(): Promise<typeof import('../mysql.js')> {
  return import('../mysql.js');
}

describe('database/mysql.ts — diagnostic-mode fail-fast guards', () => {
  it('createPool throws before mysql2.createPool is called', async () => {
    setSafeTestEnv('1');
    const mysqlModule = await loadMysql();

    expect(() => mysqlModule.createPool()).toThrow(
      /COURTZON_NO_DB_MODE.*creating a MySQL pool is forbidden/,
    );
    expect(createPoolSpy).not.toHaveBeenCalled();
  });

  it('getPool throws before a pool can be created or acquired', async () => {
    setSafeTestEnv('1');
    const mysqlModule = await loadMysql();

    expect(() => mysqlModule.getPool()).toThrow(
      /COURTZON_NO_DB_MODE.*acquiring the MySQL pool is forbidden/,
    );
    expect(createPoolSpy).not.toHaveBeenCalled();
  });

  it('acquireConnection throws before resolving a pool or calling getConnection', async () => {
    setSafeTestEnv('1');
    const mysqlModule = await loadMysql();

    await expect(mysqlModule.acquireConnection()).rejects.toThrow(
      /COURTZON_NO_DB_MODE.*acquiring a MySQL connection is forbidden/,
    );
    expect(createPoolSpy).not.toHaveBeenCalled();
  });

  it('normal mode still reaches mysql2.createPool (behaviour unchanged)', async () => {
    setSafeTestEnv('0');
    const mysqlModule = await loadMysql();

    expect(() => mysqlModule.createPool()).not.toThrow();
    expect(createPoolSpy).toHaveBeenCalledTimes(1);
  });
});
