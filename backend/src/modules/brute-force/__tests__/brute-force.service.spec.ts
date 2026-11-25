import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CZ-034 Phase 2 — brute-force service contracts (unit, no real Redis/MySQL,
 * no authentication requests). Every dependency is mocked at module boundary:
 *   `backend/src/modules/brute-force/application/brute-force.service.ts:1-84`
 * Settings come from `system_settings` via getPool(); counters/lockouts live in
 * Redis via getRedisClient(). No login endpoint is invoked.
 */

const mocks = vi.hoisted(() => ({
  getPool: vi.fn(),
  getRedisClient: vi.fn(),
  execute: vi.fn(),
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

let store: Map<string, string>;
let expiries: Map<string, number>;

async function freshService() {
  // The singleton caches settings on first use; reset the module registry so
  // every scenario gets its own instance with its own DB-backed settings.
  vi.resetModules();
  const mod = await import('../application/brute-force.service.js');
  return mod.bruteForceService as {
    recordFailedAttempt(identifier: string): Promise<void>;
    isLockedOut(identifier: string): Promise<boolean>;
    getRemainingAttempts(identifier: string): Promise<number>;
    clearAttempts(identifier: string): Promise<void>;
    getLockoutTTL(identifier: string): Promise<number>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  store = new Map<string, string>();
  expiries = new Map<string, number>();

  mocks.getPool.mockReturnValue({ execute: mocks.execute });
  mocks.getRedisClient.mockReturnValue({
    multi: mocks.multi,
    get: mocks.get,
    set: mocks.set,
    del: mocks.del,
    ttl: mocks.ttl,
  });
  // No rows → the source's documented defaults (5 attempts / 15 min / 30 min).
  mocks.execute.mockResolvedValue([[]]);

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

describe('CZ-034 brute-force — counting and remaining attempts', () => {
  it('reports 5 remaining attempts before any failure (source default)', async () => {
    const svc = await freshService();
    expect(await svc.getRemainingAttempts('alice')).toBe(5);
    expect(mocks.get).toHaveBeenCalledWith('brute:login:alice');
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('increments the per-identifier Redis counter and applies the 900s window', async () => {
    const svc = await freshService();
    await svc.recordFailedAttempt('alice');

    expect(mocks.multi).toHaveBeenCalledTimes(1);
    expect(mocks.incr).toHaveBeenCalledWith('brute:login:alice');
    expect(mocks.expire).toHaveBeenCalledWith('brute:login:alice', 900);
    expect(mocks.exec).toHaveBeenCalledTimes(1);
    expect(store.get('brute:login:alice')).toBe('1');
    expect(await svc.getRemainingAttempts('alice')).toBe(4);
  });

  it('decrements remaining attempts on every failed attempt down to zero', async () => {
    const svc = await freshService();
    for (let i = 0; i < 4; i += 1) await svc.recordFailedAttempt('alice');
    expect(await svc.getRemainingAttempts('alice')).toBe(1);
    await svc.recordFailedAttempt('alice');
    expect(await svc.getRemainingAttempts('alice')).toBe(0);
    expect(Number(store.get('brute:login:alice'))).toBe(5);
  });
});

describe('CZ-034 brute-force — lockout creation, TTL and blocked state', () => {
  it('uses DB-backed thresholds and creates a lockout with the configured expiry at the threshold', async () => {
    mocks.execute.mockImplementation(async (_sql: string, params: string[]) => {
      const values: Record<string, string> = {
        'security.max_login_attempts': '3',
        'security.brute_force_window_minutes': '2',
        'security.lockout_duration_minutes': '4',
      };
      return [[values[params?.[0]] ? { value: values[params[0]] } : undefined]];
    });

    const svc = await freshService();
    for (let i = 0; i < 2; i += 1) await svc.recordFailedAttempt('bob');
    expect(await svc.isLockedOut('bob')).toBe(false);

    await svc.recordFailedAttempt('bob');
    expect(mocks.expire).toHaveBeenCalledWith('brute:login:bob', 120);
    expect(mocks.set).toHaveBeenCalledWith('brute:lockout:bob', '1', 'EX', 240);
    expect(await svc.isLockedOut('bob')).toBe(true);
    expect(await svc.getRemainingAttempts('bob')).toBe(0);
  });

  it('reports a blocked identifier and its remaining lockout TTL', async () => {
    const svc = await freshService();
    for (let i = 0; i < 5; i += 1) await svc.recordFailedAttempt('carol');

    expect(await svc.isLockedOut('carol')).toBe(true);
    expect(await svc.getLockoutTTL('carol')).toBe(1800);
    expect(mocks.ttl).toHaveBeenCalledWith('brute:lockout:carol');
  });

  it('observed lockout expiry returns to the unlocked state', async () => {
    const svc = await freshService();
    for (let i = 0; i < 5; i += 1) await svc.recordFailedAttempt('dave');
    expect(await svc.isLockedOut('dave')).toBe(true);

    // Simulate Redis key expiry (no timers, no waiting).
    store.delete('brute:lockout:dave');
    expiries.delete('brute:lockout:dave');
    expect(await svc.isLockedOut('dave')).toBe(false);
    // D2 fix: Redis -2 (missing/expired key) is normalized to 0.
    expect(await svc.getLockoutTTL('dave')).toBe(0);
  });
});

describe('CZ-034 brute-force — reset and identifier isolation', () => {
  it('clearAttempts deletes both the counter and the lockout key', async () => {
    const svc = await freshService();
    for (let i = 0; i < 5; i += 1) await svc.recordFailedAttempt('erin');
    expect(await svc.isLockedOut('erin')).toBe(true);

    await svc.clearAttempts('erin');
    expect(mocks.del).toHaveBeenCalledWith('brute:login:erin');
    expect(mocks.del).toHaveBeenCalledWith('brute:lockout:erin');
    expect(await svc.isLockedOut('erin')).toBe(false);
    expect(await svc.getRemainingAttempts('erin')).toBe(5);
  });

  it('isolates counters and lockouts between different identifiers', async () => {
    const svc = await freshService();
    for (let i = 0; i < 5; i += 1) await svc.recordFailedAttempt('alice');

    expect(await svc.isLockedOut('alice')).toBe(true);
    expect(await svc.isLockedOut('frank')).toBe(false);
    expect(await svc.getRemainingAttempts('frank')).toBe(5);
    expect(store.has('brute:login:frank')).toBe(false);
  });
});

describe('CZ-034 brute-force — D2 Redis TTL normalization', () => {
  it.each([
    [120, 120],   // positive TTL is preserved
    [0, 0],       // explicit zero is preserved
    [-1, -1],     // key without expiry is a deliberate Redis sentinel, preserved
    [-2, 0],      // missing/expired key is normalized to zero
  ])('maps Redis TTL %s to service value %s', async (rawTtl, expected) => {
    const svc = await freshService();
    mocks.ttl.mockImplementation(async () => rawTtl);

    expect(await svc.getLockoutTTL('ttl-user')).toBe(expected);
    expect(mocks.ttl).toHaveBeenCalledWith('brute:lockout:ttl-user');
  });
});
