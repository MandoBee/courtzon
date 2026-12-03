import { describe, it, expect, beforeEach, vi } from 'vitest';

import {
  APPROVED_TEST_DATABASE,
  type TestDatabaseTarget,
} from '../../../e2e/helpers/cleanup-guard.js';
import {
  WRITE_POLICY_TOKEN,
  assertWriteAllowed,
  getWritePolicy,
  installLocalZeroWritePolicy,
  isWritePolicyRegistered,
  registerWritePolicy,
  requiresWritePolicy,
  resetWritePolicy,
  type WritePolicyRegistration,
} from '../../../e2e/helpers/write-policy.js';
import { api } from '../../../e2e/scenarios/p6/p6-helpers.js';

/**
 * B-01 regression suite - P6/C4 write-before-gate.
 *
 * Proves:
 *  1. a write before policy authorisation is rejected;
 *  2. the gate rejects before the transport is called (no backend write);
 *  3. an explicitly authorised/approved policy behaves as declared;
 *  4. read-only requests are untouched;
 *  5. every write method used by P6/C4 is covered;
 *  6. missing/invalid registration fails closed.
 *
 * Pure validation + mocked transport: no Playwright browser, no network, no
 * database, no Redis, no environment configuration.
 */

const validTarget: TestDatabaseTarget = {
  host: '127.0.0.1',
  port: 3307,
  database: APPROVED_TEST_DATABASE,
};

const approvedRegistration: WritePolicyRegistration = {
  mode: 'approved-test-target',
  token: WRITE_POLICY_TOKEN,
  campaign: 'b01-unit',
  target: validTarget,
};

beforeEach(() => {
  resetWritePolicy();
});

describe('missing or invalid policy registration fails closed', () => {
  it('blocks a write when no policy is registered', () => {
    expect(isWritePolicyRegistered()).toBe(false);
    expect(() => assertWriteAllowed('POST /org/1/membership/plans')).toThrow(
      /no write policy registered/i,
    );
  });

  it('rejects an invalid token and leaves the gate closed', () => {
    expect(() =>
      registerWritePolicy({ ...approvedRegistration, token: 'WRONG_TOKEN' as never }),
    ).toThrow(/invalid policy token/i);
    expect(isWritePolicyRegistered()).toBe(false);
    expect(() => assertWriteAllowed('POST /x')).toThrow(/no write policy registered/i);
  });

  it('rejects an empty campaign id', () => {
    expect(() =>
      registerWritePolicy({ ...approvedRegistration, campaign: '   ' }),
    ).toThrow(/campaign id is required/i);
    expect(() => assertWriteAllowed('POST /x')).toThrow(/no write policy registered/i);
  });

  it('rejects an unknown mode', () => {
    expect(() =>
      registerWritePolicy({ ...approvedRegistration, mode: 'allow-all' as never }),
    ).toThrow(/unknown mode/i);
    expect(() => assertWriteAllowed('POST /x')).toThrow(/no write policy registered/i);
  });

  it.each([
    ['non-loopback host', { host: '10.0.0.5' }],
    ['unapproved database', { database: 'courtzon_v2' }],
    ['wrong port', { port: 3306 }],
  ])('rejects an unapproved target (%s)', (_label, override) => {
    expect(() =>
      registerWritePolicy({ ...approvedRegistration, target: { ...validTarget, ...override } }),
    ).toThrow();
    expect(isWritePolicyRegistered()).toBe(false);
    expect(() => assertWriteAllowed('POST /x')).toThrow(/no write policy registered/i);
  });
});

describe('deny-writes mode (local P6 policy)', () => {
  it('blocks every write-capable method', () => {
    installLocalZeroWritePolicy('b01-unit');

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(() => assertWriteAllowed(`${method} /org/1/thing`)).toThrow(
        /zero-write mode denies/i,
      );
    }
  });

  it('stores a frozen registration', () => {
    installLocalZeroWritePolicy('b01-unit');
    const stored = getWritePolicy();
    expect(stored?.mode).toBe('deny-writes');
    expect(stored?.campaign).toBe('b01-unit');
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored?.target)).toBe(true);
  });
});

describe('approved-test-target mode', () => {
  it('allows an explicitly approved local target', () => {
    registerWritePolicy(approvedRegistration);
    expect(() => assertWriteAllowed('POST /org/1/membership/plans')).not.toThrow();
  });

  it('keeps an immutable copy of the registration', () => {
    const mutable = {
      ...approvedRegistration,
      target: { ...validTarget },
    } as WritePolicyRegistration;
    registerWritePolicy(mutable);

    (mutable.target as TestDatabaseTarget).database = 'courtzon_v2';

    expect(getWritePolicy()?.target.database).toBe(APPROVED_TEST_DATABASE);
    expect(() => assertWriteAllowed('POST /x')).not.toThrow();
  });
});

describe('method classification', () => {
  it('treats only mutating methods as write-capable', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(requiresWritePolicy(method)).toBe(false);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
      expect(requiresWritePolicy(method)).toBe(true);
    }
  });
});

describe('P6 api() transport gating', () => {
  const fakeTransport = () =>
    vi.fn(async () => ({
      text: async () => JSON.stringify({ ok: true }),
      status: () => 200,
    }));

  it('rejects a write before calling the transport (no backend write)', async () => {
    installLocalZeroWritePolicy('b01-unit');
    const fetchSpy = fakeTransport();
    const ctx = { fetch: fetchSpy } as never;

    await expect(
      api(ctx, 'POST', '/org/1001130/membership/plans', { name: 'x' }),
    ).rejects.toThrow(/zero-write mode denies/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lets a read-only request through unchanged', async () => {
    installLocalZeroWritePolicy('b01-unit');
    const fetchSpy = fakeTransport();
    const ctx = { fetch: fetchSpy } as never;

    const result = await api<{ ok: boolean }>(ctx, 'GET', '/org/1001130/membership/plans');

    expect(result.status).toBe(200);
    expect(result.data).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('still fails closed when the policy is missing', async () => {
    resetWritePolicy();
    const fetchSpy = fakeTransport();
    const ctx = { fetch: fetchSpy } as never;

    await expect(api(ctx, 'DELETE', '/org/1/thing')).rejects.toThrow(
      /no write policy registered/i,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
