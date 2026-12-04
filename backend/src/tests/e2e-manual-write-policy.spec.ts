import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import {
  MANUAL_WRITE_POLICY_TOKEN,
  assertManualWriteAllowed,
  assertHttpRequestAllowed,
  assertManualDatabaseTarget,
  assertSqlAllowed,
  createGuardedPool,
  getManualWritePolicy,
  guardedExecute,
  guardedFetch,
  installGuardedFetch,
  isReadOnlyHttpMethod,
  isReadOnlySql,
  registerManualWritePolicy,
  resetManualWritePolicy,
} from '../../../backend/scripts/lib/manual-write-policy.mjs';

/**
 * B-06 regression suite - manual E2E script write policy.
 *
 * Covers the shared guard used by `backend/scripts/e2e-*.mjs`:
 *  - explicit registration is required before HTTP/SQL writes;
 *  - only loopback HTTP (3000/3001) and MySQL 3307/courtzon_v3 are accepted;
 *  - denied operations never reach fetch/pool.execute;
 *  - read-only HTTP and SQL stay available;
 *  - the guarded pool gates mutations and validates its config before creating.
 *
 * Pure validation + mocked transports: no network, database or Redis.
 */

const approved = {
  mode: 'approved-local' as const,
  token: MANUAL_WRITE_POLICY_TOKEN,
  campaign: 'b06-unit',
  http: { host: '127.0.0.1', port: 3000 },
  database: { host: '127.0.0.1', port: 3307, database: 'courtzon_v3' },
};

function fakeFetch() {
  return vi.fn(async () => ({ status: 200, headers: { get: () => null } }));
}

let fetchSpy: ReturnType<typeof fakeFetch>;

beforeEach(() => {
  resetManualWritePolicy();
  fetchSpy = fakeFetch();
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('missing or invalid registration fails closed', () => {
  it('blocks a write with no registration', async () => {
    expect(() => assertManualWriteAllowed('POST /x')).toThrow(
      /no write policy registered/i,
    );

    await expect(
      guardedFetch('http://127.0.0.1:3000/auth/login', { method: 'POST', body: '{}' }),
    ).rejects.toThrow(/no write policy registered/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects an invalid token / campaign / mode', () => {
    for (const override of [
      { token: 'WRONG' },
      { campaign: '   ' },
      { mode: 'allow-all' },
    ]) {
      expect(() =>
        registerManualWritePolicy({ ...approved, ...(override as object) }),
      ).toThrow();
      expect(getManualWritePolicy()).toBeNull();
    }
  });

  it('rejects unexpected HTTP and database targets', () => {
    const badTargets = [
      { http: { host: '10.0.0.5', port: 3000 } },
      { http: { host: '127.0.0.1', port: 9999 } },
      { database: { host: '10.0.0.5', port: 3307, database: 'courtzon_v3' } },
      { database: { host: '127.0.0.1', port: 3306, database: 'courtzon_v3' } },
      { database: { host: '127.0.0.1', port: 3307, database: 'courtzon_v2' } },
    ];

    for (const override of badTargets) {
      expect(() => registerManualWritePolicy({ ...approved, ...override })).toThrow();
      expect(getManualWritePolicy()).toBeNull();
    }
  });
});

describe('deny-writes mode', () => {
  it('blocks HTTP and SQL writes', async () => {
    registerManualWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b06-deny' });

    await expect(
      guardedFetch('http://127.0.0.1:3000/bookings', { method: 'POST', body: '{}' }),
    ).rejects.toThrow(/deny-writes mode/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    const execute = vi.fn();
    await expect(guardedExecute({ execute } as never, 'UPDATE users SET x = 1')).rejects.toThrow(
      /deny-writes mode/i,
    );
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('approved policy targets only the validated local target', () => {
  it('performs an approved HTTP write once', async () => {
    registerManualWritePolicy(approved);

    await guardedFetch('http://127.0.0.1:3000/bookings', {
      method: 'POST',
      body: '{"a":1}',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects an external host or wrong port before fetch', async () => {
    registerManualWritePolicy(approved);

    await expect(
      guardedFetch('http://10.0.0.5:3000/bookings', { method: 'POST', body: '{}' }),
    ).rejects.toThrow(/not a loopback host/i);
    await expect(
      guardedFetch('http://127.0.0.1:9999/bookings', { method: 'POST', body: '{}' }),
    ).rejects.toThrow(/not an approved local port/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('performs an approved SQL mutation once', async () => {
    registerManualWritePolicy(approved);
    const execute = vi.fn(async () => [{ affectedRows: 1 }]);

    await guardedExecute({ execute } as never, 'UPDATE users SET x = 1');

    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('read-only operations remain available', () => {
  it('allows GET/HEAD/OPTIONS without registration', async () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(isReadOnlyHttpMethod(method)).toBe(true);
      expect(() => assertHttpRequestAllowed(method, 'http://127.0.0.1:3000/health')).not.toThrow();
    }
  });

  it('classifies only explicit read statements as read-only', () => {
    for (const sql of ['SELECT 1', '  show tables', 'DESCRIBE users', 'EXPLAIN SELECT 1']) {
      expect(isReadOnlySql(sql)).toBe(true);
    }
    for (const sql of ['UPDATE users SET x=1', 'INSERT INTO t VALUES (1)', 'DELETE FROM t', 'WITH x AS (SELECT 1) UPDATE t SET a=1']) {
      expect(isReadOnlySql(sql)).toBe(false);
    }
  });

  it('lets a SELECT through without a policy', async () => {
    const execute = vi.fn(async () => [[]]);
    await guardedExecute({ execute } as never, 'SELECT 1');
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('guarded pool', () => {
  it('validates an explicit database target before backend modules import it', () => {
    expect(() =>
      assertManualDatabaseTarget({ host: '127.0.0.1', port: 3307, database: 'courtzon_v3' }),
    ).not.toThrow();

    for (const target of [
      { host: '10.0.0.5', port: 3307, database: 'courtzon_v3' },
      { host: '127.0.0.1', port: 3306, database: 'courtzon_v3' },
      { host: '127.0.0.1', port: 3307, database: 'courtzon_v2' },
    ]) {
      expect(() => assertManualDatabaseTarget(target)).toThrow();
    }
  });

  it('validates config before createPool and gates mutations', async () => {
    const pool = {
      execute: vi.fn(async () => [[]]),
      query: vi.fn(async () => [[]]),
    };
    const originalExecute = pool.execute;
    const createPool = vi.fn(() => pool);
    const mysql = { createPool } as never;

    expect(() =>
      createGuardedPool(mysql, { host: '10.0.0.5', port: 3307, database: 'courtzon_v3' }),
    ).toThrow(/not a loopback host/i);
    expect(createPool).not.toHaveBeenCalled();

    registerManualWritePolicy(approved);
    const guarded = createGuardedPool(mysql, {
      host: '127.0.0.1',
      port: 3307,
      database: 'courtzon_v3',
    });

    resetManualWritePolicy();
    await expect(guarded.execute('UPDATE users SET x=1')).rejects.toThrow(
      /no write policy registered/i,
    );
    expect(originalExecute).not.toHaveBeenCalled();

    await guarded.execute('SELECT 1');
    expect(originalExecute).toHaveBeenCalledTimes(1);
  });
});

describe('global fetch installation', () => {
  it('guards write calls and allows reads', async () => {
    registerManualWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b06-deny' });
    const original = globalThis.fetch;
    installGuardedFetch();

    await expect(fetch('http://127.0.0.1:3000/bookings', { method: 'POST', body: '{}' })).rejects.toThrow(
      /deny-writes mode/i,
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    await fetch('http://127.0.0.1:3000/health');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toBe(original);
  });
});
