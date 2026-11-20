// ============================================================================
// CZ-023D — Resource Maintenance — real Fastify HTTP regression tests.
//
// The REAL `organisationRoutes` plugin is registered on a fresh Fastify app.
// Real paths, real authMiddleware, real adminGuard, real controllers, real DTO.
//
// Isolation (no DB / no network / no external provider):
//   • `database/mysql.js` is replaced -> getPool() never creates a real pool.
//   • service/repository modules imported by the controllers are stubbed.
//   • identity comes from a controlled `x-user` header through the resolveUser
//     DI seam; role/permission decisions come from deterministic test doubles.
//   The guard DECISION logic (401/403/400) executes for real — it is not mocked.
// ============================================================================
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const mocks = vi.hoisted(() => {
  const makeStub = () => {
    const target: Record<string, any> = {};
    return new Proxy(target, {
      get(obj, prop) {
        if (prop === 'then' || prop === '__esModule' || typeof prop === 'symbol') return undefined;
        if (!(prop in obj)) obj[prop as string] = vi.fn(async () => undefined);
        return obj[prop as string];
      },
      has: () => true,
    });
  };
  const pool = {
    query: vi.fn(async () => [[]] as any),
    execute: vi.fn(async () => [[]] as any),
  };
  return {
    makeStub,
    organisationService: makeStub(),
    orgRepo: makeStub(),
    branchFinancialRepository: makeStub(),
    recordAudit: vi.fn(),
    getPool: vi.fn(() => pool),
    pool,
    auth: {
      roles: [] as string[],
      permissions: [] as string[],
      orgAccess: [] as number[],
      orgPermissions: new Set<string>(),
    },
  };
});

// --- DB boundary: absolutely no real pool can be created -------------------
vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
// --- Audit boundary: invocation only; no persistence is claimed -----------
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
// --- Service/repository boundaries used by the real controllers -----------
vi.mock('../application/organisation.service.js', () => ({ organisationService: mocks.organisationService }));
vi.mock('../infrastructure/repositories/org-portal.repository.js', () => mocks.orgRepo);
vi.mock('../infrastructure/repositories/branch-financial.repository.js', () => ({
  branchFinancialRepository: mocks.branchFinancialRepository,
}));
vi.mock('../application/org-portal.service.js', () => mocks.makeStub());
vi.mock('../infrastructure/repositories/cancellation-policy.repository.js', () => ({
  cancellationPolicyRepository: mocks.makeStub(),
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: mocks.makeStub(),
}));
vi.mock('../../financial/application/position.service.js', () => ({ positionService: mocks.makeStub() }));
vi.mock('../../settlement/application/unified-settlement.service.js', () => ({
  unifiedSettlementService: mocks.makeStub(),
}));
vi.mock('../../rbac/application/user-country-scope.js', () => ({ getUserCountryScope: vi.fn(async () => null) }));
vi.mock('../presentation/organisation-audit.js', () => ({ auditOrganisationMutation: vi.fn() }));

import { organisationRoutes } from '../presentation/organisation.routes.js';
import { initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';
import { initRouteGuard } from '../../../shared/middleware/route-guard.js';
import { AppError, NotFoundError } from '../../../shared/errors/app-error.js';

let app: FastifyInstance;

function setErrorHandler(instance: FastifyInstance) {
  // Mirrors backend/src/app.ts: AppError -> status/errorCode, ZodError -> 400,
  // 4xx passthrough, everything else -> 500. (meta/timestamp omitted.)
  instance.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.errorCode,
        message: error.message,
        code: error.code,
      });
    }
    if (error?.name === 'ZodError' || Array.isArray(error?.issues)) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
    }
    const status = Number(error?.statusCode);
    if (status >= 400 && status < 500) {
      return reply.status(status).send({
        error: error?.code || 'VALIDATION_ERROR',
        message: error?.message || 'Bad request',
      });
    }
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Internal Server Error' });
  });
}

beforeAll(async () => {
  initAuthMiddleware({
    resolveUser: async (request) => {
      const raw = (request.headers as any)['x-user'];
      if (!raw) return null;
      const id = Number(raw);
      return Number.isInteger(id) && id > 0 ? id : null;
    },
    checkRole: async (_userId, roles) => roles.some((r) => mocks.auth.roles.includes(r)),
    checkPermission: async (_userId, permissions) => permissions.some((p) => mocks.auth.permissions.includes(p)),
    checkOrgApproved: async () => true,
  });
  initRouteGuard({
    checkOrgAccess: async (_userId, orgId) => mocks.auth.orgAccess.includes(orgId),
    checkOrgManage: async () => false,
    checkOrgPermission: async (_userId, orgId, key) => mocks.auth.orgPermissions.has(`${orgId}:${key}`),
  });

  app = Fastify({ logger: false });
  setErrorHandler(app);
  await app.register(organisationRoutes);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const VALID_BODY = {
  title: 'Court closed for resurfacing',
  startDate: '2026-11-01',
  startTime: '09:00',
  endDate: '2026-11-02',
  endTime: '12:00',
  status: 'scheduled',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.roles = ['super_admin'];
  mocks.auth.permissions = [];
  mocks.auth.orgAccess = [7];
  mocks.auth.orgPermissions = new Set<string>();
  mocks.organisationService.getResourceMaintenance.mockResolvedValue([
    { id: 11, resource_id: 5 },
  ]);
  mocks.organisationService.createResourceMaintenance.mockResolvedValue([
    { id: 11, resource_id: 5 },
  ]);
  mocks.organisationService.updateResourceMaintenance.mockResolvedValue(undefined);
  mocks.organisationService.deleteResourceMaintenance.mockResolvedValue(undefined);
});

type Req = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  user?: number | null;
  roles?: string[];
  permissions?: string[];
  payload?: unknown;
};

function inject(opts: Req) {
  mocks.auth.roles = opts.roles ?? ['super_admin'];
  mocks.auth.permissions = opts.permissions ?? [];
  const headers: Record<string, string> = {};
  if (opts.user !== null && opts.user !== undefined) headers['x-user'] = String(opts.user);
  return app.inject({
    method: opts.method,
    url: opts.url,
    headers,
    payload: opts.payload as any,
  });
}

const SUPER = { user: 1, roles: ['super_admin'] };
const PLATFORM = { user: 2, roles: [] as string[], permissions: ['platform.admin'] };
const NON_ADMIN = { user: 3, roles: [] as string[], permissions: [] as string[] };

// ---------------------------------------------------------------------------
// GET /resources/:resourceId/maintenance
// ---------------------------------------------------------------------------
describe('GET /resources/:resourceId/maintenance', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'GET', url: '/resources/5/maintenance', user: null, roles: [] });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.getResourceMaintenance).not.toHaveBeenCalled();
  });

  it('403 for an authenticated non-platform-admin', async () => {
    const res = await inject({ method: 'GET', url: '/resources/5/maintenance', ...NON_ADMIN });
    expect(res.statusCode).toBe(403);
    expect(mocks.organisationService.getResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid resource id', async () => {
    const res = await inject({ method: 'GET', url: '/resources/abc/maintenance', ...SUPER });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.getResourceMaintenance).not.toHaveBeenCalled();
  });

  it('200 with { data } for super_admin', async () => {
    const res = await inject({ method: 'GET', url: '/resources/5/maintenance', ...SUPER });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('data');
    expect(mocks.organisationService.getResourceMaintenance).toHaveBeenCalledWith(5);
  });

  it('200 for platform.admin permission (where supported by the real guard)', async () => {
    const res = await inject({ method: 'GET', url: '/resources/5/maintenance', ...PLATFORM });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('data');
  });
});

// ---------------------------------------------------------------------------
// POST /resources/:resourceId/maintenance
// ---------------------------------------------------------------------------
describe('POST /resources/:resourceId/maintenance', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', user: null, roles: [], payload: VALID_BODY });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.createResourceMaintenance).not.toHaveBeenCalled();
  });

  it('403 for an authenticated non-platform-admin', async () => {
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', ...NON_ADMIN, payload: VALID_BODY });
    expect(res.statusCode).toBe(403);
    expect(mocks.organisationService.createResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid resource id', async () => {
    const res = await inject({ method: 'POST', url: '/resources/abc/maintenance', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(400);
    expect(mocks.organisationService.createResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid body', async () => {
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', ...SUPER, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.createResourceMaintenance).not.toHaveBeenCalled();
  });

  it('404 when the resource does not exist', async () => {
    mocks.organisationService.createResourceMaintenance.mockRejectedValueOnce(new NotFoundError('Resource'));
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'NOT_FOUND' });
  });

  it('201 with { data } and a safe audit invocation for super_admin', async () => {
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toHaveProperty('data');
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('RESOURCE_MAINTENANCE.CREATE');
    expect(audit.entityId).toBe(5);
    expect(JSON.stringify(audit.afterState)).toContain('resurfacing');
  });

  it('201 for platform.admin permission', async () => {
    const res = await inject({ method: 'POST', url: '/resources/5/maintenance', ...PLATFORM, payload: VALID_BODY });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toHaveProperty('data');
  });
});

// ---------------------------------------------------------------------------
// PUT /resources/maintenance/:id
// ---------------------------------------------------------------------------
describe('PUT /resources/maintenance/:id', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', user: null, roles: [], payload: VALID_BODY });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.updateResourceMaintenance).not.toHaveBeenCalled();
  });

  it('403 for an authenticated non-platform-admin', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', ...NON_ADMIN, payload: VALID_BODY });
    expect(res.statusCode).toBe(403);
    expect(mocks.organisationService.updateResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid maintenance id', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/abc', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.updateResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid body', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', ...SUPER, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(mocks.organisationService.updateResourceMaintenance).not.toHaveBeenCalled();
  });

  it('404 when the maintenance record does not exist', async () => {
    mocks.organisationService.updateResourceMaintenance.mockRejectedValueOnce(new NotFoundError('Resource maintenance'));
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'NOT_FOUND' });
  });

  it('200 with { success: true } and a safe audit invocation', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', ...SUPER, payload: VALID_BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('RESOURCE_MAINTENANCE.UPDATE');
    expect(audit.entityId).toBe(11);
  });

  it('200 for platform.admin permission', async () => {
    const res = await inject({ method: 'PUT', url: '/resources/maintenance/11', ...PLATFORM, payload: VALID_BODY });
    expect(res.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// DELETE /resources/maintenance/:id
// ---------------------------------------------------------------------------
describe('DELETE /resources/maintenance/:id', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'DELETE', url: '/resources/maintenance/11', user: null, roles: [] });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.deleteResourceMaintenance).not.toHaveBeenCalled();
  });

  it('403 for an authenticated non-platform-admin', async () => {
    const res = await inject({ method: 'DELETE', url: '/resources/maintenance/11', ...NON_ADMIN });
    expect(res.statusCode).toBe(403);
    expect(mocks.organisationService.deleteResourceMaintenance).not.toHaveBeenCalled();
  });

  it('400 for an invalid maintenance id', async () => {
    const res = await inject({ method: 'DELETE', url: '/resources/maintenance/abc', ...SUPER });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.deleteResourceMaintenance).not.toHaveBeenCalled();
  });

  it('200 idempotent for a missing maintenance record (CZ-023A accepted policy)', async () => {
    // deleteResourceMaintenance is idempotent by design; no NotFoundError.
    const res = await inject({ method: 'DELETE', url: '/resources/maintenance/999', ...SUPER });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    expect(mocks.organisationService.deleteResourceMaintenance).toHaveBeenCalledWith(999);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('RESOURCE_MAINTENANCE.DELETE');
    expect(audit.entityId).toBe(999);
  });

  it('200 for an existing record and 200 for platform.admin permission', async () => {
    const existing = await inject({ method: 'DELETE', url: '/resources/maintenance/11', ...SUPER });
    expect(existing.statusCode).toBe(200);
    expect(existing.json()).toEqual({ success: true });

    const platform = await inject({ method: 'DELETE', url: '/resources/maintenance/12', ...PLATFORM });
    expect(platform.statusCode).toBe(200);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(2);
  });
});
