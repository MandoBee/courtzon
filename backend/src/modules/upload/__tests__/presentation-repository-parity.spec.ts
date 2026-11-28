import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wave A batch 8 — upload route guard / repository parity.
 * Mocked getPool only; no real DB or containers are used.
 */
const { executeMock } = vi.hoisted(() => ({ executeMock: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: vi.fn(), getConnection: vi.fn() }),
}));
vi.mock('../presentation/upload.controller.js', () => ({
  uploadFileHandler: vi.fn(), uploadOrgLogo: vi.fn(), uploadOrgCover: vi.fn(),
  uploadOrgDocument: vi.fn(), uploadBranchImage: vi.fn(), uploadResourceImage: vi.fn(),
  uploadAvatarHandler: vi.fn(), uploadSportIconHandler: vi.fn(),
  getUploadsByEntity: vi.fn(), deleteUpload: vi.fn(),
}));
vi.mock('../../../shared/middleware/auth.middleware.js', () => ({
  authMiddleware: vi.fn(), requirePermission: vi.fn(() => vi.fn()),
}));
vi.mock('../../../shared/middleware/route-guard.js', () => ({
  requireOrganisationAccess: vi.fn(() => vi.fn()),
}));

import { uploadAccessRepository } from '../infrastructure/repositories/upload-access.repository.js';
import {
  requireBranchAccess, requireResourceAccess, uploadRoutes,
} from '../presentation/upload.routes.js';

const presentationFiles = [
  '../../rbac/presentation/rbac.controller.ts',
  '../../settlement/presentation/booking-settlement.controller.ts',
  '../../settlement/presentation/settlement.controller.ts',
  '../../sports-engine/presentation/sports-engine.controller.ts',
  '../../support/presentation/support.controller.ts',
  '../../upload/presentation/upload.routes.ts',
];

function makeReply() {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) { this.statusCode = code; return this; },
    send(body: any) { this.payload = body; return this; },
  };
}

const branchRequest = (userId: number | undefined, branchId: any = '12') =>
  ({ userId, params: { branchId } } as any);
const resourceRequest = (userId: number | undefined, resourceId: any = '34') =>
  ({ userId, params: { resourceId } } as any);

beforeEach(() => {
  vi.clearAllMocks();
  executeMock.mockReset();
  executeMock.mockResolvedValue([[], []]);
});

describe('zero direct database access in the six presentation files', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
  ];

  it.each(presentationFiles)('%s contains no DB primitives and no raw SQL', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('uploadAccessRepository — original scope SQL and params', () => {
  it('resolves a branch with its owning organisation', async () => {
    executeMock.mockResolvedValueOnce([[{ id: 77, owner_id: 9 }], []]);

    await expect(uploadAccessRepository.findBranchWithOrg(12)).resolves.toEqual({ id: 77, owner_id: 9 });
    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain('FROM branches b');
    expect(sql).toContain('JOIN organisations o ON o.id = b.organisation_id');
    expect(sql).toContain('WHERE b.id = ? LIMIT 1');
    expect(params).toEqual([12]);
  });

  it('resolves a resource through its branch', async () => {
    executeMock.mockResolvedValueOnce([[{ id: 77, owner_id: 9 }], []]);
    await expect(uploadAccessRepository.findResourceWithOrg(34)).resolves.toEqual({ id: 77, owner_id: 9 });

    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain('FROM resources r');
    expect(sql).toContain('JOIN branches b ON b.id = r.branch_id');
    expect(sql).toContain('WHERE r.id = ? LIMIT 1');
    expect(params).toEqual([34]);
  });

  it('returns null for empty result sets', async () => {
    executeMock.mockResolvedValue([[], []]);
    await expect(uploadAccessRepository.findBranchWithOrg(12)).resolves.toBeNull();
    await expect(uploadAccessRepository.findResourceWithOrg(34)).resolves.toBeNull();
  });

  it('checks admin roles and organisation scope with the original parameters', async () => {
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    await expect(uploadAccessRepository.isPlatformAdmin(9)).resolves.toBe(true);
    expect(executeMock.mock.calls[0][0]).toContain("r.slug IN ('super_admin','super-admin','admin')");
    expect(executeMock.mock.calls[0][1]).toEqual([9]);

    executeMock.mockResolvedValueOnce([[], []]);
    await expect(uploadAccessRepository.hasOrganisationScope(9, 77)).resolves.toBe(false);
    expect(executeMock.mock.calls[1][0]).toContain("urs.scope_type = 'organisation'");
    expect(executeMock.mock.calls[1][1]).toEqual([9, 77]);
  });
});

describe('requireBranchAccess — HTTP behaviour preserved', () => {
  it('rejects unauthenticated and invalid branch ids before querying', async () => {
    const unauth = makeReply();
    await requireBranchAccess(branchRequest(undefined), unauth as any);
    expect(unauth.statusCode).toBe(401);
    expect(unauth.payload).toEqual({ error: 'AUTHENTICATION_ERROR', message: 'Not authenticated' });

    const invalid = makeReply();
    await requireBranchAccess(branchRequest(9, 'abc'), invalid as any);
    expect(invalid.statusCode).toBe(400);
    expect(invalid.payload).toEqual({ error: 'VALIDATION_ERROR', message: 'Invalid branch ID' });
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('404s a missing branch', async () => {
    const reply = makeReply();
    await requireBranchAccess(branchRequest(9), reply as any);
    expect(reply.statusCode).toBe(404);
    expect(reply.payload).toEqual({ error: 'NOT_FOUND', message: 'Branch not found' });
  });

  it('allows platform admins and owners at the same query point', async () => {
    executeMock.mockResolvedValueOnce([[{ id: 77, owner_id: 5 }], []]);
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    const adminReply = makeReply();
    await requireBranchAccess(branchRequest(9), adminReply as any);
    expect(executeMock).toHaveBeenCalledTimes(2);
    expect(adminReply.payload).toBeUndefined();

    executeMock.mockResolvedValueOnce([[{ id: 77, owner_id: 9 }], []]);
    executeMock.mockResolvedValueOnce([[], []]);
    const ownerReply = makeReply();
    await requireBranchAccess(branchRequest(9), ownerReply as any);
    expect(executeMock).toHaveBeenCalledTimes(4);
    expect(ownerReply.payload).toBeUndefined();
  });

  it('grants and denies organisation-scoped users with the original messages', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 77, owner_id: 5 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);
    const allowed = makeReply();
    await requireBranchAccess(branchRequest(9), allowed as any);
    expect(executeMock.mock.calls[2][1]).toEqual([9, 77]);
    expect(allowed.payload).toBeUndefined();

    executeMock
      .mockResolvedValueOnce([[{ id: 77, owner_id: 5 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[], []]);
    const denied = makeReply();
    await requireBranchAccess(branchRequest(9), denied as any);
    expect(denied.statusCode).toBe(403);
    expect(denied.payload).toEqual({ error: 'FORBIDDEN', message: 'Access to this branch denied' });
  });

  it('maps repository failures to the original 500 response', async () => {
    executeMock.mockRejectedValueOnce(new Error('db down'));
    const reply = makeReply();
    await requireBranchAccess(branchRequest(9), reply as any);
    expect(reply.statusCode).toBe(500);
    expect(reply.payload).toEqual({ error: 'INTERNAL_ERROR', message: 'Access check failed' });
  });
});

describe('requireResourceAccess — HTTP behaviour preserved', () => {
  it('404s a missing resource and denies an unscoped user', async () => {
    const missing = makeReply();
    await requireResourceAccess(resourceRequest(9), missing as any);
    expect(missing.statusCode).toBe(404);
    expect(missing.payload).toEqual({ error: 'NOT_FOUND', message: 'Resource not found' });

    executeMock
      .mockResolvedValueOnce([[{ id: 77, owner_id: 5 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[], []]);
    const denied = makeReply();
    await requireResourceAccess(resourceRequest(9), denied as any);
    expect(denied.statusCode).toBe(403);
    expect(denied.payload).toEqual({ error: 'FORBIDDEN', message: 'Access to this resource denied' });
  });

  it('rejects unauthenticated and invalid resource ids', async () => {
    const unauth = makeReply();
    await requireResourceAccess(resourceRequest(undefined), unauth as any);
    expect(unauth.statusCode).toBe(401);
    const invalid = makeReply();
    await requireResourceAccess(resourceRequest(9, 'x'), invalid as any);
    expect(invalid.statusCode).toBe(400);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('still wires both guards into their routes', async () => {
    const app: any = { post: vi.fn(), get: vi.fn(), delete: vi.fn() };
    await uploadRoutes(app);

    const branchRoute = app.post.mock.calls.find(([path]: any[]) => path === '/branches/:branchId/images');
    const resourceRoute = app.post.mock.calls.find(([path]: any[]) => path === '/resources/:resourceId/images');
    expect(branchRoute[1].preHandler).toContain(requireBranchAccess);
    expect(resourceRoute[1].preHandler).toContain(requireResourceAccess);
  });
});
