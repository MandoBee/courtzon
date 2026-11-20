// ============================================================================
// CZ-023D — Organisation Payment Settings — real Fastify HTTP tests.
//
// The REAL `organisationRoutes` plugin is registered (it mounts the org portal
// payment routes at lines 115-116 through registerOrgPortalRoutes). Real paths,
// real authMiddleware, real org guards, real controllers, real DTO validation.
//
// No DB / no external provider: `database/mysql.js` is replaced and every
// service/repository dependency is stubbed. Identity + role/permission/org
// decisions are supplied through the existing init* DI seams; the guards
// themselves execute for real.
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

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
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
import { AppError } from '../../../shared/errors/app-error.js';

let app: FastifyInstance;

function setErrorHandler(instance: FastifyInstance) {
  instance.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({ error: error.errorCode, message: error.message, code: error.code });
    }
    if (error?.name === 'ZodError' || Array.isArray(error?.issues)) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
    }
    const status = Number(error?.statusCode);
    if (status >= 400 && status < 500) {
      return reply.status(status).send({ error: error?.code || 'VALIDATION_ERROR', message: error?.message || 'Bad request' });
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

const EXISTING = {
  bank_id: 3,
  bank_branch_id: null,
  bank_name: 'Old Bank',
  bank_account_name: 'Old Holder',
  bank_account_number: '000000',
  iban: 'OLDIBAN',
  swift: 'OLDSWIFT',
  billing_email: null,
  billing_address: null,
  payout_schedule: 'monthly',
  currency_id: null,
};

const VALID_BODY = {
  branchId: 5,
  financialDetails: {
    account_holder_name: 'New Holder',
    account_number: '123456789',
    iban: 'EG00NEWIBAN',
    swift_code: 'NEWSWIFT',
    bank_name: 'New Bank',
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.roles = [];
  mocks.auth.permissions = [];
  mocks.auth.orgAccess = [7];
  mocks.auth.orgPermissions = new Set<string>();

  mocks.organisationService.listBranches.mockResolvedValue([{ id: 5, name: 'Main' }]);
  mocks.branchFinancialRepository.getByBranchId.mockResolvedValue(EXISTING);
  mocks.orgRepo.branchBelongsToOrg.mockResolvedValue(true);
  mocks.organisationService.upsertBranchFinancialDetails.mockResolvedValue(undefined);
  mocks.pool.query.mockResolvedValue([[{ id: 1, slug: 'card', name: 'Card' }]]);
});

type Req = {
  method: 'GET' | 'PUT';
  url: string;
  user?: number | null;
  orgAccess?: number[];
  editPermission?: boolean;
  payload?: unknown;
};

function inject(opts: Req) {
  mocks.auth.orgAccess = opts.orgAccess ?? [7];
  mocks.auth.orgPermissions = new Set<string>();
  if (opts.editPermission) mocks.auth.orgPermissions.add('7:org.settings.edit');
  const headers: Record<string, string> = {};
  if (opts.user !== null && opts.user !== undefined) headers['x-user'] = String(opts.user);
  return app.inject({ method: opts.method, url: opts.url, headers, payload: opts.payload as any });
}

// ---------------------------------------------------------------------------
// GET /org/:orgId/payment-settings
// ---------------------------------------------------------------------------
describe('GET /org/:orgId/payment-settings', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'GET', url: '/org/7/payment-settings', user: null });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.listBranches).not.toHaveBeenCalled();
  });

  it('403 for an authenticated user without organisation access', async () => {
    const res = await inject({ method: 'GET', url: '/org/8/payment-settings', user: 1, orgAccess: [7] });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expect(mocks.organisationService.listBranches).not.toHaveBeenCalled();
  });

  it('400 for an invalid organisation id', async () => {
    const res = await inject({ method: 'GET', url: '/org/abc/payment-settings', user: 1 });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.listBranches).not.toHaveBeenCalled();
  });

  it('200 with { branches, paymentMethods } for an authorised user', async () => {
    const res = await inject({ method: 'GET', url: '/org/7/payment-settings', user: 1 });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveProperty('branches');
    expect(body).toHaveProperty('paymentMethods');
    expect(body.branches[0]).toMatchObject({ id: 5, name: 'Main' });
    expect(mocks.organisationService.listBranches).toHaveBeenCalledWith(7);
  });
});

// ---------------------------------------------------------------------------
// PUT /org/:orgId/payment-settings
// ---------------------------------------------------------------------------
describe('PUT /org/:orgId/payment-settings', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'PUT', url: '/org/7/payment-settings', user: null, payload: VALID_BODY });
    expect(res.statusCode).toBe(401);
    expect(mocks.organisationService.upsertBranchFinancialDetails).not.toHaveBeenCalled();
  });

  it('403 for a user without org.settings.edit', async () => {
    const res = await inject({ method: 'PUT', url: '/org/7/payment-settings', user: 1, editPermission: false, payload: VALID_BODY });
    expect(res.statusCode).toBe(403);
    expect(mocks.organisationService.upsertBranchFinancialDetails).not.toHaveBeenCalled();
  });

  it('403 when the branch belongs to another organisation (path/body relationship)', async () => {
    mocks.orgRepo.branchBelongsToOrg.mockResolvedValue(false);
    const res = await inject({ method: 'PUT', url: '/org/7/payment-settings', user: 1, editPermission: true, payload: VALID_BODY });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'FORBIDDEN' });
    expect(mocks.orgRepo.branchBelongsToOrg).toHaveBeenCalledWith(5, 7);
    expect(mocks.organisationService.upsertBranchFinancialDetails).not.toHaveBeenCalled();
  });

  it('400 for an invalid request body', async () => {
    const res = await inject({ method: 'PUT', url: '/org/7/payment-settings', user: 1, editPermission: true, payload: { financialDetails: {} } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.organisationService.upsertBranchFinancialDetails).not.toHaveBeenCalled();
  });

  it('200 with { success: true } and an audit payload free of financial values', async () => {
    const res = await inject({ method: 'PUT', url: '/org/7/payment-settings', user: 1, editPermission: true, payload: VALID_BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true });
    expect(mocks.organisationService.upsertBranchFinancialDetails).toHaveBeenCalledTimes(1);

    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('ORG_PAYMENT_SETTINGS.UPDATE');
    expect(audit.entityId).toBe(7);
    const serialised = JSON.stringify(audit);
    expect(serialised).not.toContain('123456789');
    expect(serialised).not.toContain('EG00NEWIBAN');
    expect(serialised).not.toContain('NEWSWIFT');
  });
});
