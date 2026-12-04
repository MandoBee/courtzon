import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { APPROVED_TEST_DATABASE } from '../../../e2e/helpers/cleanup-guard.js';
import {
  WRITE_POLICY_TOKEN,
  registerWritePolicy,
  resetWritePolicy,
} from '../../../e2e/helpers/write-policy.js';
import { api } from '../../../e2e/helpers/api.js';

/**
 * B-04 regression suite - direct Node `fetch` write transport.
 *
 * Covers every write-capable method exposed by `e2e/helpers/api.ts`:
 * login, registerPlayer, createBooking, prepareBooking, markAsRead, and the
 * generic `raw` escape hatch (POST/PUT/PATCH/DELETE). Read-only `fetch`
 * consumers (health, notifications list, raw GET) must keep working.
 *
 * Proves that a denied/missing policy aborts BEFORE global `fetch`, and that an
 * approved policy performs exactly one real transport call.
 *
 * Pure validation + mocked global fetch: no network, database or Redis.
 */

const BASE_URL = process.env.BACKEND_URL || 'http://localhost:3000';

const approved = {
  mode: 'approved-test-target' as const,
  token: WRITE_POLICY_TOKEN,
  campaign: 'b04-unit',
  target: { host: '127.0.0.1', port: 3307, database: APPROVED_TEST_DATABASE },
};

function fakeFetch() {
  return vi.fn(async () => ({
    status: 200,
    headers: { get: () => null },
    text: async () => '{}',
  }));
}

let fetchSpy: ReturnType<typeof fakeFetch>;

beforeEach(() => {
  resetWritePolicy();
  fetchSpy = fakeFetch();
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('denied writes never invoke Node fetch', () => {
  it('blocks login when no policy is registered', async () => {
    await expect(api.login('01000000000', 'secret')).rejects.toThrow(
      /no write policy registered/i,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['POST /auth/login', () => api.login('01000000000', 'secret')],
    ['POST /auth/register-player', () => api.registerPlayer({ fullName: 'x' })],
    ['POST /bookings', () => api.createBooking({ resourceId: 1 })],
    ['POST /bookings/prepare', () => api.prepareBooking({ resourceId: 1 })],
    ['PUT /notifications/1/read', () => api.markAsRead(1)],
    ['POST /tournaments/1/teams', () => api.raw('POST', '/tournaments/1/teams', { name: 'x' })],
    ['PATCH /bookings/1/confirm', () => api.raw('PATCH', '/bookings/1/confirm')],
    ['DELETE /bookings/1', () => api.raw('DELETE', '/bookings/1')],
  ])('blocks %s under the explicit deny policy', async (_label, call) => {
    registerWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b04-deny' });
    await expect(call()).rejects.toThrow(/zero-write mode denies/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks a raw write with a query string without leaking it', async () => {
    registerWritePolicy({ ...approved, mode: 'deny-writes', campaign: 'b04-deny' });
    await expect(
      api.raw('POST', '/bookings?token=do-not-log', { secret: true }),
    ).rejects.toThrow(/POST \/bookings/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('approved policy performs the write exactly once', () => {
  it('invokes Node fetch for login with the production URL', async () => {
    registerWritePolicy(approved);

    const res = await api.login('01000000000', 'secret');

    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/auth/login`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      phoneNumber: '01000000000',
      password: 'secret',
      countryCode: '+20',
    });
  });
});

describe('read-only requests are unaffected', () => {
  it('allows health without any policy registration', async () => {
    const res = await api.health();
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('allows the notifications list without any policy registration', async () => {
    const res = await api.getNotifications(undefined, { page: 1, limit: 5 });
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url] = fetchSpy.mock.calls[0] as unknown as [string];
    expect(url).toBe(`${BASE_URL}/notifications?page=1&limit=5`);
  });

  it('allows a raw GET without any policy registration', async () => {
    await api.raw('GET', '/public/pages/home');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
