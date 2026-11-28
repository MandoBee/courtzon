// CZ-010 — platform-admin JSON metrics endpoint.
// Real Fastify routing + real authMiddleware + real requirePermission guard;
// identity and permission lookups are deterministic test doubles. No DB, no
// network, no Docker. The METRICS_TOKEN value below is a dummy literal only.
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const DUMMY_METRICS_TOKEN = 'dummy-cz010-metrics-token-not-a-real-secret';
const EXPECTED_KEYS = [
  'courtzon_http_requests_total',
  'courtzon_http_request_duration_seconds_count',
  'courtzon_http_request_duration_seconds_sum',
  'courtzon_aggregate_version_conflicts_total',
];

const mocks = vi.hoisted(() => ({
  auth: {
    user: null as number | null,
    permissions: [] as string[],
    roles: [] as string[],
  },
}));

import { authMiddleware, initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';
import { adminMetricsRoutes } from '../presentation/admin-metrics.routes.js';

let app: FastifyInstance;
const savedToken = process.env.METRICS_TOKEN;

beforeAll(async () => {
  process.env.METRICS_TOKEN = DUMMY_METRICS_TOKEN;
  initAuthMiddleware({
    resolveUser: async (request) => {
      const raw = (request.headers as Record<string, string | string[] | undefined>)['x-user'];
      if (typeof raw !== 'string') return null;
      const id = Number(raw);
      return Number.isInteger(id) && id > 0 ? id : null;
    },
    checkRole: async (_userId, roles) => roles.some((role) => mocks.auth.roles.includes(role)),
    checkPermission: async (_userId, permissions) =>
      permissions.some((permission) => mocks.auth.permissions.includes(permission)),
    checkOrgApproved: async () => true,
  });

  app = Fastify({ logger: false });
  app.addHook('preHandler', authMiddleware);
  await app.register(adminMetricsRoutes);
  await app.ready();
});

afterAll(async () => {
  if (savedToken === undefined) delete process.env.METRICS_TOKEN;
  else process.env.METRICS_TOKEN = savedToken;
  await app.close();
});

beforeEach(() => {
  mocks.auth.user = null;
  mocks.auth.permissions = [];
  mocks.auth.roles = [];
});

function inject(user: number | null, permissions: string[] = []) {
  mocks.auth.user = user;
  mocks.auth.permissions = permissions;
  return app.inject({
    method: 'GET',
    url: '/admin/security/metrics',
    headers: user === null ? {} : { 'x-user': String(user) },
  });
}

describe('GET /admin/security/metrics — CZ-010', () => {
  it('401 for an unauthenticated request, with no metric data', async () => {
    const res = await inject(null);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: 'AUTHENTICATION_ERROR' });
    expect(res.json()).not.toHaveProperty('data.metrics');
    expect(res.body).not.toContain('courtzon_');
  });

  it('403 for an authenticated tenant/org user without platform.admin', async () => {
    const res = await inject(42, ['org.users.view', 'bookings.view']);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expect(res.json()).not.toHaveProperty('data.metrics');
    expect(res.body).not.toContain('courtzon_');
  });

  it('200 with the numeric custom-metric envelope for a platform.admin holder', async () => {
    const res = await inject(7, ['platform.admin']);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveProperty('data.metrics');
    const metrics = body.data.metrics;
    expect(Object.keys(metrics).sort()).toEqual([...EXPECTED_KEYS].sort());
    for (const [key, value] of Object.entries(metrics)) {
      expect(key).toMatch(/^courtzon_/);
      expect(typeof value).toBe('number');
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it('never serializes METRICS_TOKEN, its value, or request headers', async () => {
    const denied = await inject(42, ['org.users.view']);
    const allowed = await inject(7, ['platform.admin']);
    for (const res of [denied, allowed]) {
      expect(res.body).not.toContain(DUMMY_METRICS_TOKEN);
      expect(res.body).not.toContain('METRICS_TOKEN');
      expect(res.body).not.toContain('authorization');
      expect(res.body).not.toContain('x-user');
    }
  });
});
