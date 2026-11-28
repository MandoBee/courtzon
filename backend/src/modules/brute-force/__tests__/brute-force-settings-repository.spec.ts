// ============================================================================
// P7-03 Wave B — Module 27 (BRUTE-FORCE) application repository boundary.
// SAFETY: getPool and Redis are mocked; no database, Docker, migration, seed,
// Live or financial environment is accessed. These specs pin the moved SQL,
// bind order, parse/fallback rules, silent error handling, setting cache and
// lockout flow after extracting all data access into the named repository.
// ============================================================================
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SETTINGS_SQL = 'SELECT value FROM system_settings WHERE `key` = ? LIMIT 1';

const mocks = vi.hoisted(() => ({
  getPool: vi.fn(),
  execute: vi.fn(),
  getRedisClient: vi.fn(),
  multi: vi.fn(),
  incr: vi.fn(),
  expire: vi.fn(),
  exec: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  ttl: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: mocks.getRedisClient }));

import { bruteForceSettingsRepository } from '../infrastructure/repositories/brute-force-settings.repository.js';

type Service = {
  recordFailedAttempt(identifier: string): Promise<void>;
  isLockedOut(identifier: string): Promise<boolean>;
  getRemainingAttempts(identifier: string): Promise<number>;
  clearAttempts(identifier: string): Promise<void>;
  getLockoutTTL(identifier: string): Promise<number>;
};

let values: Record<string, string>;
let failKeys: Set<string>;
let store: Map<string, string>;
let expiries: Map<string, number>;

async function freshService(): Promise<Service> {
  // The singleton caches settings on first use; re-import for a fresh instance.
  vi.resetModules();
  const mod = await import('../application/brute-force.service.js');
  return mod.bruteForceService as Service;
}

beforeEach(() => {
  vi.clearAllMocks();
  values = {};
  failKeys = new Set();
  store = new Map();
  expiries = new Map();

  mocks.getPool.mockReturnValue({ execute: mocks.execute });
  mocks.execute.mockImplementation(async (_sql: string, params: string[]) => {
    const key = params?.[0];
    if (failKeys.has(key)) throw new Error(`forced DB error: ${key}`);
    const value = values[key];
    return [value === undefined ? [] : [{ value }], []];
  });

  mocks.getRedisClient.mockReturnValue({
    multi: mocks.multi,
    get: mocks.get,
    set: mocks.set,
    del: mocks.del,
    ttl: mocks.ttl,
  });
  mocks.get.mockImplementation(async (key: string) => store.get(key) ?? null);
  mocks.set.mockImplementation(async (key: string, value: string, mode?: string, ttl?: number) => {
    store.set(key, String(value));
    if (mode === 'EX') expiries.set(key, Number(ttl));
    return 'OK';
  });
  mocks.del.mockImplementation(async (key: string) => { store.delete(key); expiries.delete(key); return 1; });
  mocks.ttl.mockImplementation(async (key: string) => expiries.get(key) ?? -2);
  mocks.multi.mockImplementation(() => {
    const queued: Array<() => void> = [];
    const chain: any = { incr: mocks.incr, expire: mocks.expire, exec: mocks.exec };
    mocks.incr.mockImplementation((key: string) => {
      queued.push(() => store.set(key, String(Number(store.get(key) ?? 0) + 1)));
      return chain;
    });
    mocks.expire.mockImplementation((key: string, seconds: number) => {
      queued.push(() => expiries.set(key, Number(seconds)));
      return chain;
    });
    mocks.exec.mockImplementation(async () => { queued.forEach((fn) => fn()); return []; });
    return chain;
  });
});

describe('Module 27 — named business-data repository', () => {
  it('executes the verbatim settings SQL with the key as the only bind', async () => {
    values['security.max_login_attempts'] = '7';
    await expect(bruteForceSettingsRepository.findValueByKey('security.max_login_attempts')).resolves.toBe('7');
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.execute).toHaveBeenCalledWith(SETTINGS_SQL, ['security.max_login_attempts']);
  });

  it('returns undefined when the settings lookup yields no rows', async () => {
    await expect(bruteForceSettingsRepository.findValueByKey('missing.key')).resolves.toBeUndefined();
    expect(mocks.execute).toHaveBeenCalledWith(SETTINGS_SQL, ['missing.key']);
  });

  it('propagates DB errors from the repository to its caller', async () => {
    failKeys.add('broken.key');
    await expect(bruteForceSettingsRepository.findValueByKey('broken.key')).rejects.toThrow('forced DB error');
  });

  it('keeps all SQL and getPool out of the application service', () => {
    const serviceSource = readFileSync(
      new URL('../application/brute-force.service.ts', import.meta.url), 'utf8'
    );
    const repoSource = readFileSync(
      new URL('../infrastructure/repositories/brute-force-settings.repository.ts', import.meta.url), 'utf8'
    );
    expect(serviceSource).not.toMatch(/getPool|pool\s*\.\s*(execute|query)|SELECT\s/);
    expect(repoSource).toContain(SETTINGS_SQL);
    expect(repoSource).toContain('getPool()');
  });
});

describe('Module 27 — setting lookup and fallback semantics', () => {
  it('loads all three setting keys in order with the exact SQL and binds', async () => {
    const svc = await freshService();
    expect(await svc.getRemainingAttempts('alice')).toBe(5);
    expect(mocks.execute.mock.calls).toEqual([
      [SETTINGS_SQL, ['security.max_login_attempts']],
      [SETTINGS_SQL, ['security.brute_force_window_minutes']],
      [SETTINGS_SQL, ['security.lockout_duration_minutes']],
    ]);
  });

  it('uses 5/15/30 defaults when every lookup returns empty rows', async () => {
    const svc = await freshService();
    expect(await svc.getRemainingAttempts('alice')).toBe(5);
    await svc.recordFailedAttempt('alice');
    expect(mocks.expire).toHaveBeenCalledWith('brute:login:alice', 900);
    for (let i = 1; i < 5; i += 1) await svc.recordFailedAttempt('alice');
    expect(mocks.set).toHaveBeenCalledWith('brute:lockout:alice', '1', 'EX', 1800);
  });

  it('applies parseInt semantics: invalid and zero values fall back, trailing text is parsed', async () => {
    values['security.max_login_attempts'] = 'abc';
    values['security.brute_force_window_minutes'] = '0';
    values['security.lockout_duration_minutes'] = '9abc';
    const svc = await freshService();

    expect(await svc.getRemainingAttempts('bob')).toBe(5);
    await svc.recordFailedAttempt('bob');
    expect(mocks.expire).toHaveBeenCalledWith('brute:login:bob', 900);
    for (let i = 1; i < 5; i += 1) await svc.recordFailedAttempt('bob');
    expect(mocks.set).toHaveBeenCalledWith('brute:lockout:bob', '1', 'EX', 540);
  });

  it('silently falls back to the defaults when a DB query throws', async () => {
    failKeys.add('security.brute_force_window_minutes');
    values['security.max_login_attempts'] = '3';
    values['security.lockout_duration_minutes'] = '4';
    const svc = await freshService();

    await expect(svc.recordFailedAttempt('carol')).resolves.toBeUndefined();
    expect(mocks.expire).toHaveBeenCalledWith('brute:login:carol', 900);
    for (let i = 1; i < 3; i += 1) await svc.recordFailedAttempt('carol');
    expect(mocks.set).toHaveBeenCalledWith('brute:lockout:carol', '1', 'EX', 240);
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });

  it('caches loaded settings so later operations do not query again', async () => {
    const svc = await freshService();
    await svc.getRemainingAttempts('dave');
    await svc.recordFailedAttempt('dave');
    await svc.getRemainingAttempts('dave');
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });
});

describe('Module 27 — locked and unlocked flows', () => {
  it('creates the lockout with >= threshold and clears both Redis keys', async () => {
    values['security.max_login_attempts'] = '2';
    values['security.brute_force_window_minutes'] = '1';
    values['security.lockout_duration_minutes'] = '2';
    const svc = await freshService();

    await svc.recordFailedAttempt('erin');
    expect(await svc.isLockedOut('erin')).toBe(false);
    await svc.recordFailedAttempt('erin');
    expect(await svc.isLockedOut('erin')).toBe(true);
    expect(mocks.set).toHaveBeenCalledWith('brute:lockout:erin', '1', 'EX', 120);
    // Existing behaviour: every attempt at/above the threshold refreshes the lockout.
    await svc.recordFailedAttempt('erin');
    expect(mocks.set).toHaveBeenCalledTimes(2);

    await svc.clearAttempts('erin');
    expect(mocks.del).toHaveBeenCalledWith('brute:login:erin');
    expect(mocks.del).toHaveBeenCalledWith('brute:lockout:erin');
    expect(await svc.isLockedOut('erin')).toBe(false);
    expect(await svc.getRemainingAttempts('erin')).toBe(2);
  });

  it('normalizes only the missing-TTL sentinel and preserves Redis -1', async () => {
    const svc = await freshService();
    mocks.ttl.mockResolvedValueOnce(-2).mockResolvedValueOnce(-1);
    expect(await svc.getLockoutTTL('frank')).toBe(0);
    expect(await svc.getLockoutTTL('frank')).toBe(-1);
    expect(mocks.ttl).toHaveBeenCalledWith('brute:lockout:frank');
  });
});
