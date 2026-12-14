import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {
  API_RATE_LIMIT_MAX,
  PUBLIC_REFERENCE_RATE_LIMIT_MAX,
  isPublicReferencePath,
  resolveRateLimitKey,
  resolveRateLimitMax,
} from '../rate-limit-policy.js';
import { parseTrustProxy, toFastifyTrustProxy } from '../trust-proxy.js';

/**
 * Regression coverage for the live 429 incident: rapid navigation drained the
 * single global bucket because read-only `/public/*` calls shared it with the
 * authenticated API, and `/auth/me` then answered 429 (→ user bounced to login).
 */
describe('rate-limit policy', () => {
  it('treats /public and /public/* as public reference reads', () => {
    expect(isPublicReferencePath('/public')).toBe(true);
    expect(isPublicReferencePath('/public/')).toBe(true);
    expect(isPublicReferencePath('/public/countries')).toBe(true);
    expect(isPublicReferencePath('/public/translations/en?locale=en')).toBe(true);
    expect(isPublicReferencePath('/public?t=1')).toBe(true);
  });

  it('does not treat lookalike paths as public', () => {
    expect(isPublicReferencePath('/publicity')).toBe(false);
    expect(isPublicReferencePath('/api/public/countries')).toBe(false);
    expect(isPublicReferencePath('/auth/me')).toBe(false);
    expect(isPublicReferencePath('/bookings')).toBe(false);
    expect(isPublicReferencePath('')).toBe(false);
  });

  it('keeps the strict budget for authenticated/sensitive endpoints', () => {
    expect(resolveRateLimitMax('/auth/me')).toBe(API_RATE_LIMIT_MAX);
    expect(resolveRateLimitMax('/auth/refresh')).toBe(API_RATE_LIMIT_MAX);
    expect(resolveRateLimitMax('/bookings')).toBe(API_RATE_LIMIT_MAX);
    expect(API_RATE_LIMIT_MAX).toBe(100);
  });

  it('gives public reference reads a separate, still bounded budget', () => {
    expect(resolveRateLimitMax('/public/countries')).toBe(PUBLIC_REFERENCE_RATE_LIMIT_MAX);
    expect(PUBLIC_REFERENCE_RATE_LIMIT_MAX).toBeGreaterThan(API_RATE_LIMIT_MAX);
    expect(PUBLIC_REFERENCE_RATE_LIMIT_MAX).toBeLessThanOrEqual(1000);
  });

  it('buckets public reads separately from authenticated traffic for the same IP', () => {
    const ip = '203.0.113.7';
    expect(resolveRateLimitKey(ip, '/public/countries')).toBe(`${ip}|public`);
    expect(resolveRateLimitKey(ip, '/public/theme?x=1')).toBe(`${ip}|public`);
    expect(resolveRateLimitKey(ip, '/auth/me')).toBe(`${ip}|api`);
    expect(resolveRateLimitKey(ip, '/bookings')).toBe(`${ip}|api`);
    expect(resolveRateLimitKey(ip, '/public/countries')).not.toBe(resolveRateLimitKey(ip, '/auth/me'));
  });

  it('keeps different client IPs in different buckets', () => {
    expect(resolveRateLimitKey('198.51.100.1', '/auth/me')).not.toBe(resolveRateLimitKey('198.51.100.2', '/auth/me'));
  });
});

/**
 * Wiring check: the helper above must be applied exactly the way app.ts applies
 * it, otherwise the split buckets are theoretical. Uses the real plugin with an
 * in-memory store and Fastify's `inject` (no ports, no network).
 */
describe('global rate-limit wiring (public reads vs authenticated API)', () => {
  async function buildApp() {
    const app = Fastify();
    await app.register(rateLimit, {
      max: (request) => resolveRateLimitMax(request.url),
      timeWindow: '1 minute',
      keyGenerator: (request) => resolveRateLimitKey(request.ip, request.url),
    });
    app.get('/public/countries', async () => ({ ok: true }));
    app.get('/auth/me', async () => ({ ok: true }));
    await app.ready();
    return app;
  }

  it('does not let a normal page-load burst of public reads consume the API budget', async () => {
    const app = await buildApp();
    // ~10x the authenticated budget, as produced by rapid page navigation.
    for (let i = 0; i < 150; i++) {
      const res = await app.inject({ method: 'GET', url: '/public/countries?i=' + i });
      expect(res.statusCode).toBe(200);
    }
    const api = await app.inject({ method: 'GET', url: '/auth/me' });
    expect(api.statusCode).toBe(200);
    await app.close();
  });

  it('still enforces the strict 100/min budget on authenticated endpoints', async () => {
    const app = await buildApp();
    const statuses: number[] = [];
    for (let i = 0; i < API_RATE_LIMIT_MAX + 1; i++) {
      statuses.push((await app.inject({ method: 'GET', url: '/auth/me' })).statusCode);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(API_RATE_LIMIT_MAX);
    expect(statuses[statuses.length - 1]).toBe(429);
    await app.close();
  });

  it('keeps the public bucket bounded (not unlimited)', async () => {
    const app = await buildApp();
    let last = 200;
    for (let i = 0; i < PUBLIC_REFERENCE_RATE_LIMIT_MAX + 1; i++) {
      last = (await app.inject({ method: 'GET', url: '/public/countries?i=' + i })).statusCode;
    }
    expect(last).toBe(429);
    await app.close();
  });
});

/**
 * CZ-034 Phase 2 additions. Everything below stays inside this test file:
 * production `app.ts` / `rate-limit-policy.ts` are untouched. The proxied
 * harness mirrors `app.ts` using the CZ-035 TRUST_PROXY parser.
 */
describe('CZ-034 rate-limit - client identity under proxy config', () => {
  async function buildProxiedApp() {
    const app = Fastify({ logger: false, trustProxy: toFastifyTrustProxy(parseTrustProxy('loopback')) });
    await app.register(rateLimit, {
      max: 1,
      timeWindow: '1 minute',
      keyGenerator: (request) => resolveRateLimitKey(request.ip, request.url),
    });
    app.get('/auth/me', async (request) => ({ ip: request.ip }));
    app.get('/public/countries', async () => ({ ok: true }));
    app.get('/public/translations', async () => ({ ok: true }));
    await app.ready();
    return app;
  }

  it('separates clients by forwarded IP and by public/API bucket', async () => {
    const app = await buildProxiedApp();
    const send = (ip: string, url: string) => app.inject({
      method: 'GET', url, headers: { 'x-forwarded-for': ip },
    });

    const a1 = await send('203.0.113.10', '/auth/me');
    const a2 = await send('203.0.113.10', '/auth/me');
    const b1 = await send('203.0.113.11', '/auth/me');
    const aPublic = await send('203.0.113.10', '/public/countries');

    expect(a1.statusCode).toBe(200);
    expect(a1.json()).toMatchObject({ ip: '203.0.113.10' });
    expect(a2.statusCode).toBe(429);
    expect(b1.statusCode).toBe(200);
    expect(aPublic.statusCode).toBe(200);
    await app.close();
  });

  it('ignores the query string when classifying a public reference path', async () => {
    const app = await buildProxiedApp();
    const first = await app.inject({
      method: 'GET', url: '/public/translations?locale=en', headers: { 'x-forwarded-for': '198.51.100.7' },
    });
    const second = await app.inject({
      method: 'GET', url: '/public/translations?locale=ar', headers: { 'x-forwarded-for': '198.51.100.7' },
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
    await app.close();
  });
});

describe('CZ-034 rate-limit — actual 429 response through Fastify injection', () => {
  it('returns the plugin 429 status/body and exposes rate-limit headers', async () => {
    const app = Fastify({ logger: false });
    await app.register(rateLimit, {
      max: 1,
      timeWindow: '1 minute',
      keyGenerator: (request) => resolveRateLimitKey(request.ip, request.url),
    });
    app.get('/auth/me', async () => ({ ok: true }));
    await app.ready();

    const first = await app.inject({ method: 'GET', url: '/auth/me' });
    const limited = await app.inject({ method: 'GET', url: '/auth/me' });

    expect(first.statusCode).toBe(200);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ statusCode: 429, error: 'Too Many Requests' });
    expect(String(limited.json().message ?? '')).toMatch(/rate limit/i);
    expect(String(limited.headers['x-ratelimit-limit'] ?? '')).toBe('1');
    expect(String(limited.headers['x-ratelimit-remaining'] ?? '')).toBe('0');
    expect(limited.headers['retry-after']).toBeDefined();
    await app.close();
  });
});

describe('CZ-034 rate-limit — window reset (deterministic clock)', () => {
  it('refills the bucket after the configured time window elapses', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      const app = Fastify({ logger: false });
      await app.register(rateLimit, {
        max: 1,
        timeWindow: '1 minute',
        keyGenerator: (request) => resolveRateLimitKey(request.ip, request.url),
      });
      app.get('/bookings', async () => ({ ok: true }));
      await app.ready();

      expect((await app.inject({ method: 'GET', url: '/bookings' })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/bookings' })).statusCode).toBe(429);

      vi.setSystemTime(new Date('2026-01-01T00:01:01.000Z'));
      expect((await app.inject({ method: 'GET', url: '/bookings' })).statusCode).toBe(200);
      await app.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
