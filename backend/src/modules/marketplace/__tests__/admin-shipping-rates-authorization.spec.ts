import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';

/**
 * Phase 1F-9 — Admin/Seller Shipping Rates authorization boundary.
 *
 * The real marketplace route plugin, auth middleware, controller and service
 * run. Only the DB pool, repository and audit sink are mocked, so no database
 * record is read, created or mutated.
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

const {
  poolExecute,
  repoMock,
  recordAudit,
  checkPermission,
  checkOrgApproved,
} = vi.hoisted(() => ({
  poolExecute: vi.fn(),
  repoMock: {} as Record<string, any>,
  recordAudit: vi.fn(),
  checkPermission: vi.fn(),
  checkOrgApproved: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: poolExecute,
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
const SELLER = 5;
const ORG_ADMIN = 7;
const PLATFORM_ADMIN = 1;

let platformAdmin = false;
let globalPlatformPermission = false;
let sellerPermission = true;
let adminPermission = true;
let orgApproved = true;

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
  url: string,
  actorId?: number,
) {
  return app.inject({
    method: 'GET',
    url,
    headers: actorId ? { 'x-user-id': String(actorId) } : {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  platformAdmin = false;
  globalPlatformPermission = false;
  sellerPermission = true;
  adminPermission = true;
  orgApproved = true;

  poolExecute.mockImplementation(async (sql: string) => {
    const text = String(sql).replace(/\s+/g, ' ');
    if (platformAdmin && text.includes("r.slug IN ('super_admin','super-admin')")) {
      return [[{ authorized: 1 }], []];
    }
    if (globalPlatformPermission && text.includes('role_permissions rp') && text.includes('p.permission_key = ?')) {
      return [[{ authorized: 1 }], []];
    }
    return [[], []];
  });

  checkPermission.mockImplementation(async (_userId: number, keys: string[]) => {
    const list = Array.isArray(keys) ? keys : [];
    if (list.includes('marketplace.admin.shipping-rates')) return adminPermission;
    if (list.includes('marketplace.seller.shipping-rates')) return sellerPermission;
    return false;
  });
  checkOrgApproved.mockImplementation(async () => orgApproved);

  repoMock.findSellerOrgsForUser = vi.fn(async () => [{ id: ORG_A, is_active: 1 }]);
  repoMock.findOrgByOwnerId = vi.fn(async () => [{ id: ORG_A }]);
  repoMock.findOrgById = vi.fn(async (id: number) =>
    id === ORG_A || id === ORG_B ? { id, is_active: 1, deleted_at: null } : null);
  repoMock.isPlatformAdmin = vi.fn(async () => false);
  repoMock.findShippingRatesBySellers = vi.fn(async (ids: number[]) =>
    ids.map((sellerId, index) => ({ id: index + 1, seller_id: sellerId, price: '1.00' })));
  // Unsafe single-seller path: any call here would signal seller impersonation.
  repoMock.findShippingRatesBySeller = vi.fn(async () => [{ id: 99, seller_id: ORG_B, price: '9.00' }]);
});

describe('Phase 1F-9 — administrative Shipping Rates boundary', () => {
  it('platform admin reads another organisation without seller approval or seller role', async () => {
    platformAdmin = true;
    orgApproved = false;
    repoMock.findSellerOrgsForUser.mockResolvedValue([]);
    const app = await buildApp();

    const res = await injectAs(app, `/marketplace/admin/shipping-rates?orgId=${ORG_B}`, PLATFORM_ADMIN);

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([expect.objectContaining({ seller_id: ORG_B })]);
    expect(checkOrgApproved).not.toHaveBeenCalled();
    expect(repoMock.findSellerOrgsForUser).not.toHaveBeenCalled();
    expect(repoMock.findOrgById).toHaveBeenCalledWith(ORG_B);
    expect(repoMock.findShippingRatesBySellers).toHaveBeenCalledWith([ORG_B]);
    expect(repoMock.findShippingRatesBySeller).not.toHaveBeenCalled();
  });

  it('global platform.admin permission is accepted by the strict guard', async () => {
    globalPlatformPermission = true;
    orgApproved = false;
    const app = await buildApp();

    const res = await injectAs(app, `/marketplace/admin/shipping-rates?orgId=${ORG_B}`, PLATFORM_ADMIN);

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([expect.objectContaining({ seller_id: ORG_B })]);
    expect(checkOrgApproved).not.toHaveBeenCalled();
  });

  it('ordinary seller is denied the administrative endpoint even with the UI permission', async () => {
    adminPermission = true;
    orgApproved = true;
    const app = await buildApp();

    const res = await injectAs(app, `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, SELLER);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expect(repoMock.findOrgById).not.toHaveBeenCalled();
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('organisation-scoped admin without platform-admin status is denied', async () => {
    adminPermission = true;
    orgApproved = true;
    const app = await buildApp();

    const res = await injectAs(app, `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, ORG_ADMIN);

    expect(res.statusCode).toBe(403);
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('still requires the established marketplace.admin.shipping-rates permission', async () => {
    platformAdmin = true;
    adminPermission = false;
    const app = await buildApp();

    const res = await injectAs(app, `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, PLATFORM_ADMIN);

    expect(res.statusCode).toBe(403);
    expect(checkPermission).toHaveBeenCalledWith(
      PLATFORM_ADMIN,
      expect.arrayContaining(['marketplace.admin.shipping-rates']),
    );
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('resolves organisation scope from persisted data and ignores client ownership claims', async () => {
    platformAdmin = true;
    const app = await buildApp();

    const missing = await injectAs(app, '/marketplace/admin/shipping-rates?orgId=999', PLATFORM_ADMIN);
    expect(missing.statusCode).toBe(404);
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();

    const forged = await injectAs(
      app,
      `/marketplace/admin/shipping-rates?orgId=${ORG_B}&ownerId=${SELLER}&organisationId=${ORG_A}&admin=true`,
      PLATFORM_ADMIN,
    );
    expect(forged.statusCode).toBe(200);
    expect(repoMock.findOrgById).toHaveBeenCalledWith(ORG_B);
    expect(repoMock.findShippingRatesBySellers).toHaveBeenCalledWith([ORG_B]);
    expect(JSON.stringify(forged.json())).not.toContain('ORG_NOT_APPROVED');
  });

  it('rejects missing or invalid organisation scope without reading rates', async () => {
    platformAdmin = true;
    const app = await buildApp();

    const missing = await injectAs(app, '/marketplace/admin/shipping-rates', PLATFORM_ADMIN);
    expect(missing.statusCode).toBe(400);
    const invalid = await injectAs(app, '/marketplace/admin/shipping-rates?orgId=abc', PLATFORM_ADMIN);
    expect(invalid.statusCode).toBe(400);
    expect(repoMock.findOrgById).not.toHaveBeenCalled();
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });
});

describe('Phase 1F-9 — seller Shipping Rates workflow preserved', () => {
  it('forged admin=true on the seller endpoint cannot elevate scope', async () => {
    const app = await buildApp();

    const own = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_A}&admin=true`, SELLER);
    expect(own.statusCode).toBe(200);
    expect(repoMock.findShippingRatesBySellers).toHaveBeenCalledWith([ORG_A]);
    expect(repoMock.findOrgById).not.toHaveBeenCalled();

    repoMock.findShippingRatesBySellers.mockClear();
    const foreign = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_B}&admin=true`, SELLER);
    expect(foreign.statusCode).toBe(403);
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('forged orgId cannot bypass persisted seller scope', async () => {
    const app = await buildApp();
    const res = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_B}`, SELLER);
    expect(res.statusCode).toBe(403);
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('approved seller still reads its own organisation', async () => {
    const app = await buildApp();
    const res = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_A}`, SELLER);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([expect.objectContaining({ seller_id: ORG_A })]);
    expect(checkPermission).toHaveBeenCalledWith(
      SELLER,
      expect.arrayContaining(['marketplace.seller.shipping-rates']),
    );
    expect(checkOrgApproved).toHaveBeenCalledWith(SELLER);
  });

  it('still rejects a caller without the seller permission before approval check', async () => {
    sellerPermission = false;
    const app = await buildApp();
    const res = await injectAs(app, '/marketplace/seller/shipping-rates', SELLER);
    expect(res.statusCode).toBe(403);
    expect(checkOrgApproved).not.toHaveBeenCalled();
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('still rejects an unapproved seller with ORG_NOT_APPROVED', async () => {
    orgApproved = false;
    const app = await buildApp();
    const res = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_A}`, SELLER);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'ORG_NOT_APPROVED' });
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
  });

  it('keeps the existing seller explicit-org platform-admin path', async () => {
    repoMock.isPlatformAdmin.mockResolvedValue(true);
    const app = await buildApp();
    const res = await injectAs(app, `/marketplace/seller/shipping-rates?orgId=${ORG_B}`, PLATFORM_ADMIN);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([expect.objectContaining({ seller_id: ORG_B })]);
  });
});
