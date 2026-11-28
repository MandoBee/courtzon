import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';

/**
 * CZ-048 / P4-02 — Shipping Rates tenant isolation.
 *
 * Route-level security tests. The real route plugin, real auth middleware and
 * real service/controller run; only the repository, DB pool and audit sink are
 * mocked. No database record is read, created or mutated.
 */

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'not-a-real-password';
  process.env.DB_NAME = 'not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
});

const { repoMock, recordAudit, checkPermission, checkOrgApproved } = vi.hoisted(() => ({
  repoMock: {} as Record<string, any>,
  recordAudit: vi.fn(),
  checkPermission: vi.fn(),
  checkOrgApproved: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: vi.fn(async () => [[], []]),
    query: vi.fn(async () => [[], []]),
    getConnection: vi.fn(),
  }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit }));
vi.mock('../infrastructure/repositories/marketplace.repository.js', () => ({
  marketplaceRepository: repoMock,
}));

const { initAuthMiddleware } = await import('../../../shared/middleware/auth.middleware.js');
const { marketplaceRoutes } = await import('../presentation/marketplace.routes.js');

initAuthMiddleware({
  resolveUser: async (request) => {
    const raw = request.headers['x-user-id'];
    const value = Number(Array.isArray(raw) ? raw[0] : raw);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  },
  checkRole: async () => false,
  checkPermission,
  checkOrgApproved,
});

const ORG_A = 10;
const ORG_B = 20;
const ACTOR_A = 5;
const ADMIN = 1;

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify();
  await app.register(marketplaceRoutes, {
    requireFeatureFlag: () => async () => undefined,
  });
  await app.ready();
  return app;
}

function injectAs(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  actorId?: number,
  payload?: Record<string, unknown>,
) {
  return app.inject({
    method,
    url,
    headers: actorId ? { 'x-user-id': String(actorId) } : {},
    ...(payload ? { payload } : {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  // Actor A owns only ORG_A. ORG_B is a different tenant.
  repoMock.findSellerOrgsForUser = vi.fn(async () => [{ id: ORG_A, is_active: 1 }]);
  repoMock.findOrgByOwnerId = vi.fn(async () => [{ id: ORG_A }]);
  repoMock.isPlatformAdmin = vi.fn(async () => false);
  // Vulnerable-code path (single seller id) — returns another tenant's rates so
  // the isolation assertion fails loudly before the fix is applied.
  repoMock.findShippingRatesBySeller = vi.fn(async () => [{ id: 1, seller_id: ORG_B, price: '1.00' }]);
  // Fixed-code paths.
  repoMock.findShippingRatesBySellers = vi.fn(async (ids: number[]) =>
    ids.map((sellerId, index) => ({ id: index + 1, seller_id: sellerId, price: '1.00' })));
  repoMock.findShippingRateById = vi.fn(async () => ({ id: 1, seller_id: ORG_B }));
  repoMock.createShippingRate = vi.fn(async () => 55);
  repoMock.updateShippingRate = vi.fn(async () => true);
  repoMock.deleteShippingRate = vi.fn(async () => true);
  checkPermission.mockResolvedValue(true);
  checkOrgApproved.mockResolvedValue(true);
});

describe('CZ-048 — Shipping Rates authentication and RBAC', () => {
  it('rejects an unauthenticated read', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates');
    expect(res.statusCode).toBe(401);
  });

  it('rejects an authenticated user without the shipping-rates permission', async () => {
    checkPermission.mockResolvedValue(false);
    const app = await buildApp();
    const res = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', ACTOR_A);
    expect(res.statusCode).toBe(403);
  });

  it('requires the registered shipping-rates key, not only the generic sell key', async () => {
    const app = await buildApp();
    await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', ACTOR_A);
    expect(checkPermission).toHaveBeenCalledWith(
      ACTOR_A,
      expect.arrayContaining(['marketplace.seller.shipping-rates']),
    );
  });
});

describe('CZ-048 — Shipping Rates tenant isolation', () => {
  it('org A cannot read org B rates by changing query.orgId', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_B}`, ACTOR_A);
    expect(res.statusCode).toBe(403);
  });

  it('org A cannot create a rate for org B via body.orgId', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'POST', '/marketplace/seller/shipping-rates', ACTOR_A, {
      orgId: ORG_B, price: 10,
    });
    expect(res.statusCode).toBe(403);
    expect(repoMock.createShippingRate).not.toHaveBeenCalled();
  });

  it('org A cannot update org B rate by id', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'PUT', '/marketplace/seller/shipping-rates/1', ACTOR_A, {
      orgId: ORG_A, price: 10,
    });
    expect(res.statusCode).toBe(403);
    expect(repoMock.updateShippingRate).not.toHaveBeenCalled();
  });

  it('org A cannot delete org B rate by id', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'DELETE', '/marketplace/seller/shipping-rates/1', ACTOR_A, {
      orgId: ORG_A,
    });
    expect(res.statusCode).toBe(403);
    expect(repoMock.deleteShippingRate).not.toHaveBeenCalled();
  });

  it('authorized seller can read its own rates', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_A}`, ACTOR_A);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual(expect.arrayContaining([expect.objectContaining({ seller_id: ORG_A })]));
  });

  it('platform admin keeps explicit-org access to another tenant', async () => {
    repoMock.isPlatformAdmin = vi.fn(async () => true);
    const app = await buildApp();
    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_B}`, ADMIN);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual(expect.arrayContaining([expect.objectContaining({ seller_id: ORG_B })]));
  });

  it('audit records the server-resolved seller id, not the client orgId', async () => {
    const app = await buildApp();
    const res = await injectAs(app, 'POST', '/marketplace/seller/shipping-rates', ACTOR_A, {
      orgId: ORG_A, price: 10,
    });
    expect(res.statusCode).toBe(201);
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SHIPPING_RATE.CREATE',
        afterState: expect.objectContaining({ sellerId: ORG_A }),
      }),
    );
    expect(repoMock.createShippingRate).toHaveBeenCalledWith(
      expect.objectContaining({ sellerId: ORG_A }),
    );
  });
});
