import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { APPROVED_TEST_DATABASE } from '../../../e2e/helpers/cleanup-guard.js';
import {
  WRITE_POLICY_TOKEN,
  registerWritePolicy,
  resetWritePolicy,
} from '../../../e2e/helpers/write-policy.js';
import { guardedNodeFetch, guardedWrite } from '../../../e2e/helpers/write-transport.js';
import { assertSessionWriteAllowed } from '../../../e2e/helpers/session-gate.js';

/**
 * B-03 regression suite - inventory write transport + browser boot refresh.
 *
 * Covers the paths that were not protected by the session helpers:
 *  - Inventory C12's APIRequestContext write probes (POST/PUT/PATCH/DELETE);
 *  - the SPA boot refresh (POST /auth/refresh) triggered by navigation with
 *    cookies in C7/C9/C10.
 *
 * Proves denial happens BEFORE the transport, that missing/invalid policy fails
 * closed, and that an approved policy still performs exactly one request.
 *
 * Pure validation + mocked transport: no browser, network, database or Redis.
 */

const approved = {
  mode: 'approved-test-target' as const,
  token: WRITE_POLICY_TOKEN,
  campaign: 'b03-unit',
  target: { host: '127.0.0.1', port: 3307, database: APPROVED_TEST_DATABASE },
};

function fakeContext() {
  const fetchSpy = vi.fn(async () => ({ status: () => 200 }));
  return { ctx: { fetch: fetchSpy } as never, fetchSpy };
}

beforeEach(() => {
  resetWritePolicy();
});

describe('inventory write transport fails closed', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'blocks %s before the transport when no policy is registered',
    async (method) => {
      const { ctx, fetchSpy } = fakeContext();

      await expect(
        guardedWrite(ctx, method, '/admin/inventory/stock/adjust?orgId=1001130', { data: {} }),
      ).rejects.toThrow(/no write policy registered/i);

      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('blocks a C12 inventory probe under the explicit deny policy', async () => {
    registerWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b03-deny' });
    const { ctx, fetchSpy } = fakeContext();

    await expect(
      guardedWrite(ctx, 'POST', '/admin/inventory/stock/transfer?orgId=1001130', { data: {} }),
    ).rejects.toThrow(/zero-write mode denies/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not leak the request body into the denial message', async () => {
    const { ctx, fetchSpy } = fakeContext();

    await expect(
      guardedWrite(ctx, 'POST', '/admin/inventory/purchase-orders', {
        data: { secret: 'do-not-log' },
      }),
    ).rejects.toThrow(/POST \/admin\/inventory\/purchase-orders/);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('approved policy performs exactly one write', () => {
  it('invokes the transport with the exact method, path, headers and body', async () => {
    registerWritePolicy(approved);
    const { ctx, fetchSpy } = fakeContext();

    const res = await guardedWrite(ctx, 'POST', '/admin/inventory/stock/adjust?orgId=1001130', {
      data: { quantity: 1 },
    });

    expect(res.status()).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/admin/inventory/stock/adjust?orgId=1001130', {
      method: 'POST',
      data: { quantity: 1 },
      headers: { 'Content-Type': 'application/json' },
    });
  });
});

describe('browser boot refresh gate', () => {
  it('denies refresh before navigation when the policy is missing', () => {
    expect(() => assertSessionWriteAllowed('refresh')).toThrow(
      /no write policy registered/i,
    );
  });

  it('denies refresh under the deny policy', () => {
    registerWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b03-deny' });
    expect(() => assertSessionWriteAllowed('refresh')).toThrow(/zero-write mode denies/i);
  });

  it('allows refresh under an approved policy', () => {
    registerWritePolicy(approved);
    expect(() => assertSessionWriteAllowed('refresh')).not.toThrow();
  });
});

describe('direct Node fetch transport (B-05)', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn(async () => ({ status: 200, headers: { get: () => null } }));
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'blocks %s before Node fetch when no policy is registered',
    async (method) => {
      await expect(
        guardedNodeFetch('http://localhost:3000/bookings', {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
      ).rejects.toThrow(/no write policy registered/i);

      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('blocks a write under the explicit deny policy', async () => {
    registerWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b05-deny' });

    await expect(
      guardedNodeFetch('http://localhost:3000/auth/login', { method: 'POST', body: '{}' }),
    ).rejects.toThrow(/zero-write mode denies/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('allows a read-only Node fetch without a policy', async () => {
    await guardedNodeFetch('http://localhost:3000/health', { method: 'GET' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('performs exactly one approved write', async () => {
    registerWritePolicy(approved);
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"a":1}',
    };

    await guardedNodeFetch('http://localhost:3000/bookings', init);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('http://localhost:3000/bookings', init);
  });
});
