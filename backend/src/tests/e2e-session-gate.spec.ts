import { describe, it, expect, beforeEach, vi } from 'vitest';

import {
  APPROVED_TEST_DATABASE,
} from '../../../e2e/helpers/cleanup-guard.js';
import {
  WRITE_POLICY_TOKEN,
  registerWritePolicy,
  requiresWritePolicy,
  resetWritePolicy,
} from '../../../e2e/helpers/write-policy.js';
import {
  assertSessionWriteAllowed,
  guardedLogin,
  guardedLogout,
  guardedRefresh,
} from '../../../e2e/helpers/session-gate.js';
import { LoginPage } from '../../../e2e/pages/LoginPage.js';

/**
 * B-02 regression suite - session writes before the E2E write-policy gate.
 *
 * Covers every session-writing path used by C7-C10 and the Simulation suite:
 *   POST /auth/login, POST /auth/refresh, POST /auth/logout, and the UI login /
 *   logout methods on the LoginPage page object.
 *
 * Asserts that a denied policy aborts BEFORE the transport (or the page) is
 * touched, that missing registration fails closed, and that an explicitly
 * approved policy still invokes the transport exactly once.
 *
 * Pure validation + mocked transport/page: no browser, no network, no database,
 * no Redis, no environment configuration.
 */

const approved = {
  mode: 'approved-test-target' as const,
  token: WRITE_POLICY_TOKEN,
  campaign: 'b02-unit',
  target: { host: '127.0.0.1', port: 3307, database: APPROVED_TEST_DATABASE },
};

function fakeContext() {
  const post = vi.fn(async () => ({
    status: () => 200,
    json: async () => ({}),
  }));
  return { ctx: { post } as never, post };
}

/** A page whose every property access throws: proves the gate runs first. */
function untouchablePage(): never {
  return new Proxy(
    {},
    {
      get() {
        throw new Error('page was touched before the session gate');
      },
    },
  ) as never;
}

beforeEach(() => {
  resetWritePolicy();
});

describe('denied policy blocks every session write before the transport', () => {
  it('blocks login', async () => {
    const { ctx, post } = fakeContext();
    await expect(guardedLogin(ctx, { phoneNumber: '0100', password: 'x' })).rejects.toThrow(
      /no write policy registered/i,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('blocks refresh', async () => {
    const { ctx, post } = fakeContext();
    await expect(guardedRefresh(ctx)).rejects.toThrow(/no write policy registered/i);
    expect(post).not.toHaveBeenCalled();
  });

  it('blocks logout', async () => {
    const { ctx, post } = fakeContext();
    await expect(guardedLogout(ctx)).rejects.toThrow(/no write policy registered/i);
    expect(post).not.toHaveBeenCalled();
  });

  it('blocks login under the explicit local deny policy', async () => {
    registerWritePolicy({
      ...approved,
      mode: 'deny-writes',
      campaign: 'b02-deny',
    });
    const { ctx, post } = fakeContext();
    await expect(guardedLogin(ctx, { phoneNumber: '0100', password: 'x' })).rejects.toThrow(
      /zero-write mode denies/i,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('blocks the UI login before the page is touched', async () => {
    await expect(new LoginPage(untouchablePage()).login('0100', 'x')).rejects.toThrow(
      /no write policy registered/i,
    );
  });

  it('blocks the UI logout before the page is touched', async () => {
    await expect(new LoginPage(untouchablePage()).logout()).rejects.toThrow(
      /no write policy registered/i,
    );
  });

  it('exposes the operation name without leaking credentials', () => {
    expect(() => assertSessionWriteAllowed('login')).toThrow(/POST \/auth\/login/);
    expect(() => assertSessionWriteAllowed('refresh')).toThrow(/POST \/auth\/refresh/);
    expect(() => assertSessionWriteAllowed('logout')).toThrow(/POST \/auth\/logout/);
  });
});

describe('approved policy still works', () => {
  it('invokes the transport exactly once for an approved login', async () => {
    registerWritePolicy(approved);
    const { ctx, post } = fakeContext();

    const res = await guardedLogin(ctx, {
      phoneNumber: '0100',
      password: 'secret-value',
      countryCode: '+20',
    });

    expect(res.status()).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/auth/login', {
      data: { phoneNumber: '0100', password: 'secret-value', countryCode: '+20' },
    });
  });

  it('invokes the transport for approved refresh/logout', async () => {
    registerWritePolicy(approved);
    const loginCtx = fakeContext();
    const refreshCtx = fakeContext();
    const logoutCtx = fakeContext();

    await guardedRefresh(refreshCtx.ctx);
    await guardedLogout(logoutCtx.ctx);

    expect(refreshCtx.post).toHaveBeenCalledWith('/auth/refresh', {});
    expect(logoutCtx.post).toHaveBeenCalledWith('/auth/logout', {});
    expect(loginCtx.post).not.toHaveBeenCalled();
  });
});

describe('read-only requests are untouched', () => {
  it('does not classify GET/HEAD/OPTIONS as session writes', () => {
    expect(requiresWritePolicy('GET')).toBe(false);
    expect(requiresWritePolicy('HEAD')).toBe(false);
    expect(requiresWritePolicy('OPTIONS')).toBe(false);
  });

  it('does not consult the session gate for a read-only method', () => {
    // No registration on purpose: reads must not require a write policy.
    expect(() => {
      if (requiresWritePolicy('GET')) assertSessionWriteAllowed('login');
    }).not.toThrow();
  });
});
