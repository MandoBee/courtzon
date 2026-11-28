import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../../shared/errors/app-error.js';

/**
 * Phase 1F-10 — Shipping Rates authorization-denial observability.
 *
 * Real Fastify routes, real route guards, real controller and real service are
 * executed. Only the DB pool, marketplace repository and audit sink are mocked:
 * no database record is read, created, updated or deleted.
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
const ACTION = 'SHIPPING_RATE.ACCESS_DENIED';
const ENTITY_TYPE = 'shipping_rate';

let platformAdmin = false;
let globalPlatformPermission = false;
let sellerPermission = true;
let adminPermission = true;
let orgApproved = true;

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify();
  // Mirror app.ts's production error contract so thrown AppError responses
  // are asserted in the same shape the real server returns.
  app.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({ error: error.errorCode, message: error.message });
    }
    const status = Number(error.statusCode);
    return reply.status(status >= 400 && status < 500 ? status : 500).send({
      error: error.code || 'INTERNAL_ERROR',
      message: error.message,
    });
  });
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
  extraHeaders?: Record<string, string>,
) {
  return app.inject({
    method,
    url,
    headers: {
      ...(actorId ? { 'x-user-id': String(actorId) } : {}),
      ...(extraHeaders || {}),
    },
    ...(payload ? { payload } : {}),
  });
}

function denialEvents(): any[] {
  return (recordAudit.mock.calls as any[][]).filter(([entry]) => entry?.action === ACTION);
}

function expectSingleDenial(actorId: number, reason: string): void {
  expect(denialEvents()).toHaveLength(1);
  expect(recordAudit).toHaveBeenCalledTimes(1);
  expect(recordAudit).toHaveBeenCalledWith({
    actorId,
    action: ACTION,
    entityType: ENTITY_TYPE,
    reason,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  recordAudit.mockReset();
  recordAudit.mockResolvedValue(undefined);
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
  repoMock.findShippingRateById = vi.fn(async () => ({ id: 1, seller_id: ORG_B }));
  repoMock.createShippingRate = vi.fn(async () => 55);
  repoMock.updateShippingRate = vi.fn(async () => true);
  repoMock.deleteShippingRate = vi.fn(async () => true);
  // Unsafe single-seller path: any call here would signal seller impersonation.
  repoMock.findShippingRatesBySeller = vi.fn(async () => [{ id: 99, seller_id: ORG_B, price: '9.00' }]);
});

describe('Phase 1F-10 — seller shipping-rate denial audit', () => {
  it('audits missing seller permission exactly once with the authenticated actor', async () => {
    sellerPermission = false;
    const app = await buildApp();

    const res = await injectAs(
      app,
      'GET',
      '/marketplace/seller/shipping-rates?actorId=999&userId=999',
      SELLER,
    );

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expectSingleDenial(SELLER, 'NO_PERMISSION');
    expect(checkOrgApproved).not.toHaveBeenCalled();
  });

  it('audits an unapproved seller organisation exactly once', async () => {
    orgApproved = false;
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_A}`, SELLER);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'ORG_NOT_APPROVED' });
    expectSingleDenial(SELLER, 'ORG_NOT_APPROVED');
  });

  it('audits a cross-tenant read denial without trusting the requested org id', async () => {
    const app = await buildApp();

    const res = await injectAs(
      app,
      'GET',
      `/marketplace/seller/shipping-rates?orgId=${ORG_B}&ownerId=${SELLER}&organisationId=${ORG_A}&admin=true`,
      SELLER,
    );

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expectSingleDenial(SELLER, 'CROSS_TENANT');
    expect(repoMock.findShippingRatesBySellers).not.toHaveBeenCalled();
    const [entry] = denialEvents()[0] as any[];
    expect(entry).not.toHaveProperty('entityId');
    expect(JSON.stringify(entry)).not.toContain('"entityId"');
  });

  it('audits a cross-tenant create denial exactly once', async () => {
    const app = await buildApp();

    const res = await injectAs(
      app,
      'POST',
      '/marketplace/seller/shipping-rates',
      SELLER,
      { orgId: ORG_B, price: 10 },
    );

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'CROSS_TENANT');
    expect(repoMock.createShippingRate).not.toHaveBeenCalled();
  });

  it('audits a cross-tenant update denial exactly once', async () => {
    const app = await buildApp();

    const res = await injectAs(
      app,
      'PUT',
      '/marketplace/seller/shipping-rates/1',
      SELLER,
      { orgId: ORG_A, price: 10 },
    );

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'CROSS_TENANT');
    expect(repoMock.updateShippingRate).not.toHaveBeenCalled();
  });

  it('audits a cross-tenant delete denial exactly once', async () => {
    const app = await buildApp();

    const res = await injectAs(
      app,
      'DELETE',
      '/marketplace/seller/shipping-rates/1',
      SELLER,
    );

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'CROSS_TENANT');
    expect(repoMock.deleteShippingRate).not.toHaveBeenCalled();
  });

  it('does not duplicate events when permission and approval guards both deny', async () => {
    sellerPermission = false;
    orgApproved = false;
    const app = await buildApp();

    const res = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', SELLER);

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'NO_PERMISSION');
  });

  it('does not audit a successful seller read', async () => {
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_A}`, SELLER);

    expect(res.statusCode).toBe(200);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('does not audit a 401 or a non-denial 500', async () => {
    const app = await buildApp();

    const anonymous = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates');
    expect(anonymous.statusCode).toBe(401);
    expect(recordAudit).not.toHaveBeenCalled();

    checkPermission.mockRejectedValueOnce(new Error('permission store unavailable'));
    const failedCheck = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', SELLER);
    expect(failedCheck.statusCode).toBe(500);
    expect(denialEvents()).toHaveLength(0);
  });
});

describe('Phase 1F-10 — admin shipping-rate denial audit', () => {
  it('audits a non-platform-admin with PLATFORM_ADMIN_REQUIRED exactly once', async () => {
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, SELLER);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expectSingleDenial(SELLER, 'PLATFORM_ADMIN_REQUIRED');
    expect(repoMock.findOrgById).not.toHaveBeenCalled();
  });

  it('audits an organisation-scoped admin with PLATFORM_ADMIN_REQUIRED exactly once', async () => {
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, ORG_ADMIN);

    expect(res.statusCode).toBe(403);
    expectSingleDenial(ORG_ADMIN, 'PLATFORM_ADMIN_REQUIRED');
  });

  it('audits a platform admin missing the admin permission exactly once', async () => {
    platformAdmin = true;
    adminPermission = false;
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, PLATFORM_ADMIN);

    expect(res.statusCode).toBe(403);
    expectSingleDenial(PLATFORM_ADMIN, 'NO_PERMISSION');
    expect(checkPermission).toHaveBeenCalledWith(
      PLATFORM_ADMIN,
      expect.arrayContaining(['marketplace.admin.shipping-rates']),
    );
  });

  it('does not duplicate events when both admin guards deny', async () => {
    platformAdmin = false;
    adminPermission = false;
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/admin/shipping-rates?orgId=${ORG_A}`, ORG_ADMIN);

    expect(res.statusCode).toBe(403);
    expectSingleDenial(ORG_ADMIN, 'PLATFORM_ADMIN_REQUIRED');
  });

  it('does not audit a successful platform-admin read', async () => {
    platformAdmin = true;
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/admin/shipping-rates?orgId=${ORG_B}`, PLATFORM_ADMIN);

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual([expect.objectContaining({ seller_id: ORG_B })]);
    expect(recordAudit).not.toHaveBeenCalled();
  });
});

describe('Phase 1F-10 — denial event safety and best-effort behaviour', () => {
  it('records only allowlisted fields and no sensitive request data', async () => {
    sellerPermission = false;
    const app = await buildApp();

    const res = await injectAs(
      app,
      'GET',
      '/marketplace/seller/shipping-rates?token=TOPSECRET123&apiKey=KEYSECRET456&orgId=20',
      SELLER,
      undefined,
      {
        authorization: 'Bearer BEARERSECRET789',
        cookie: 'session=COOKIESECRET000',
        'x-internal-trace': 'HEADERSECRET111',
      },
    );

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'NO_PERMISSION');
    const [entry] = denialEvents()[0] as any[];
    expect(Object.keys(entry).sort()).toEqual(['action', 'actorId', 'entityType', 'reason']);
    const serialised = JSON.stringify(entry);
    for (const secret of [
      'TOPSECRET123',
      'KEYSECRET456',
      'BEARERSECRET789',
      'COOKIESECRET000',
      'HEADERSECRET111',
      'password',
      'beforeState',
      'afterState',
    ]) {
      expect(serialised).not.toContain(secret);
    }
  });

  it('keeps the original denial response when the audit sink rejects asynchronously', async () => {
    sellerPermission = false;
    recordAudit.mockRejectedValueOnce(new Error('audit table unavailable'));
    const app = await buildApp();

    const res = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', SELLER);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN', message: 'Insufficient permissions' });
    expectSingleDenial(SELLER, 'NO_PERMISSION');
  });

  it('keeps the original cross-tenant response when the audit sink rejects asynchronously', async () => {
    recordAudit.mockRejectedValueOnce(new Error('audit table unavailable'));
    const app = await buildApp();

    const res = await injectAs(app, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_B}`, SELLER);

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expectSingleDenial(SELLER, 'CROSS_TENANT');
  });

  it('keeps the original denial response when the audit sink throws synchronously', async () => {
    sellerPermission = false;
    recordAudit.mockImplementationOnce(() => {
      throw new Error('audit sink threw');
    });
    const app = await buildApp();

    const res = await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', SELLER);

    expect(res.statusCode).toBe(403);
    expectSingleDenial(SELLER, 'NO_PERMISSION');
  });

  it('uses only fixed allowlisted action and reason values', async () => {
    sellerPermission = false;
    const app = await buildApp();

    await injectAs(app, 'GET', '/marketplace/seller/shipping-rates', SELLER);

    const [entry] = denialEvents()[0] as any[];
    expect(entry.action).toBe(ACTION);
    expect(['NO_PERMISSION', 'ORG_NOT_APPROVED', 'CROSS_TENANT', 'PLATFORM_ADMIN_REQUIRED']).toContain(entry.reason);
  });
});
