import { describe, it, expect, vi } from 'vitest';

import {
  APPROVED_TEST_DATABASE,
  DESTRUCTIVE_CLEANUP_CONFIRMATION,
  E2E_PROHIBITED_DATABASE,
  assertApprovedTestTarget,
  assertDestructiveCleanupAuthorized,
  assertE2ETarget,
  isApprovedTestDatabase,
  isApprovedTestTarget,
  isDestructiveCleanupAuthorized,
  isE2ETarget,
  runSafeCleanup,
  type DestructiveCleanupAuthorization,
} from '../../../e2e/helpers/cleanup-guard.js';

/**
 * CZ-033 E1-R — guard contract separation.
 *
 * Integration policy (`assertApprovedTestTarget`) keeps its original
 * `courtzon_v3` @ loopback:3307 contract. E2E policy (`assertE2ETarget`) is a
 * separate, always-failing contract because the owner has not approved any E2E
 * database. Destructive global cleanup is permanently disabled.
 *
 * These tests use only pure validation and mock connections: no MySQL driver,
 * network, database, or environment configuration is touched.
 */

const validTarget = { host: '127.0.0.1', port: 3307, database: APPROVED_TEST_DATABASE };

const validAuthorization: DestructiveCleanupAuthorization = {
  database: APPROVED_TEST_DATABASE,
  campaign: 'cztest-2026-10-26-final',
  confirmation: DESTRUCTIVE_CLEANUP_CONFIRMATION,
};

describe('integration database target guard (unchanged contract)', () => {
  it('accepts the approved local target (courtzon_v3 on loopback:3307)', () => {
    expect(isApprovedTestTarget(validTarget)).toBe(true);
    expect(() => assertApprovedTestTarget(validTarget)).not.toThrow();
    expect(isApprovedTestDatabase('courtzon_v3')).toBe(true);
  });

  it('rejects any other database name (including the rejected _e2e proposal)', () => {
    for (const database of ['courtzon_v2', 'courtzon_v3_e2e', 'courtzon_v3_test', 'test', '', '   ']) {
      const target = { ...validTarget, database };
      expect(isApprovedTestTarget(target)).toBe(false);
      expect(() => assertApprovedTestTarget(target)).toThrow(/refused/i);
    }
  });

  it('rejects invalid database names before any connection', () => {
    for (const database of ['courtzon_v3;DROP', 'courtzon-v3', 'courtzon_v3`']) {
      expect(() => assertApprovedTestTarget({ ...validTarget, database })).toThrow(
        /invalid database name/i,
      );
    }
  });

  it('rejects non-loopback hosts to prevent remote/production targeting', () => {
    for (const host of ['10.0.0.5', 'db.internal', 'mysql', '0.0.0.0', '']) {
      const target = { ...validTarget, host };
      expect(isApprovedTestTarget(target)).toBe(false);
      expect(() => assertApprovedTestTarget(target)).toThrow(/loopback/i);
    }
  });

  it('rejects every port except the local Docker test port 3307', () => {
    for (const port of [3306, 3000, 3308, 0, Number.NaN]) {
      const target = { ...validTarget, port };
      expect(isApprovedTestTarget(target)).toBe(false);
      expect(() => assertApprovedTestTarget(target)).toThrow(/port/i);
    }
  });
});

describe('E2E database target policy (always fail closed)', () => {
  it('rejects the development database as an E2E target', () => {
    expect(isE2ETarget(validTarget)).toBe(false);
    expect(() => assertE2ETarget(validTarget)).toThrow(/disabled/i);
  });

  it('rejects an arbitrary e2e-looking target (no database is approved)', () => {
    const candidate = { host: '127.0.0.1', port: 3308, database: 'courtzon_e2e' };
    expect(isE2ETarget(candidate)).toBe(false);
    expect(() => assertE2ETarget(candidate)).toThrow(/disabled/i);
  });

  it('rejects missing or incomplete configuration', () => {
    for (const target of [
      { host: '', port: 0, database: '' },
      { host: '127.0.0.1', port: Number.NaN, database: 'courtzon_v3' },
      { host: 'db.internal', port: 3307, database: 'courtzon_v3' },
    ]) {
      expect(isE2ETarget(target)).toBe(false);
      expect(() => assertE2ETarget(target)).toThrow(/disabled/i);
    }
  });

  it('cannot be bypassed by the isolation marker environment variable', () => {
    const previous = process.env.COURTZON_E2E_ISOLATED;
    process.env.COURTZON_E2E_ISOLATED = '1';
    try {
      expect(isE2ETarget(validTarget)).toBe(false);
      expect(() => assertE2ETarget(validTarget)).toThrow(/disabled/i);
    } finally {
      if (previous === undefined) {
        delete process.env.COURTZON_E2E_ISOLATED;
      } else {
        process.env.COURTZON_E2E_ISOLATED = previous;
      }
    }
  });

  it('names the prohibited development database in the rejection message', () => {
    expect(E2E_PROHIBITED_DATABASE).toBe('courtzon_v3');
    expect(() => assertE2ETarget(validTarget)).toThrow(/courtzon_v3/);
  });
});

describe('destructive cleanup authorization (permanently disabled)', () => {
  it('returns false even for the legacy exact authorization', () => {
    expect(isDestructiveCleanupAuthorized(APPROVED_TEST_DATABASE, validAuthorization)).toBe(false);
  });

  it('rejects even the legacy exact authorization', () => {
    expect(() =>
      assertDestructiveCleanupAuthorized(APPROVED_TEST_DATABASE, validAuthorization),
    ).toThrow(/disabled/i);
  });

  it('rejects when no authorization is supplied', () => {
    expect(isDestructiveCleanupAuthorized(APPROVED_TEST_DATABASE, undefined)).toBe(false);
    expect(() => assertDestructiveCleanupAuthorized(APPROVED_TEST_DATABASE, undefined)).toThrow(
      /disabled/i,
    );
  });

  it('rejects for any database name, including the approved integration database', () => {
    for (const database of [APPROVED_TEST_DATABASE, 'courtzon_v2', 'courtzon_e2e', '']) {
      expect(() =>
        assertDestructiveCleanupAuthorized(database, validAuthorization),
      ).toThrow(/disabled/i);
    }
  });
});

describe('runSafeCleanup (disabled before connect)', () => {
  it('rejects with the legacy exact authorization and never connects', async () => {
    const query = vi.fn(async () => undefined);
    const connect = vi.fn(async () => ({ query }));

    await expect(
      runSafeCleanup(APPROVED_TEST_DATABASE, validAuthorization, connect, ['users']),
    ).rejects.toThrow(/disabled/i);

    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects without authorization and never connects', async () => {
    const query = vi.fn(async () => undefined);
    const connect = vi.fn(async () => ({ query }));

    await expect(runSafeCleanup(APPROVED_TEST_DATABASE, undefined, connect, ['users'])).rejects.toThrow(
      /disabled/i,
    );

    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('cannot execute TRUNCATE for any table list', async () => {
    const query = vi.fn(async () => undefined);
    const connect = vi.fn(async () => ({ query }));

    await expect(
      runSafeCleanup(APPROVED_TEST_DATABASE, validAuthorization, connect, ['users', 'wallets']),
    ).rejects.toThrow(/disabled/i);

    expect(query).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });
});
