import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Organisation portal P7-03 Wave A batch 3 — presentation/repository parity.
 *
 * SAFETY: `getPool` is mocked; no database, Docker or Live access.
 * Covers org-scoped reads, dynamic UPDATE ownership, not-found propagation,
 * response-shape parity and multi-statement write ordering.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  listBranches: vi.fn(),
  getByBranchId: vi.fn(),
  branchBelongsToOrg: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/org-portal.service.js', () => ({ default: {} }));
vi.mock('../infrastructure/repositories/org-portal.repository.js', () => ({
  branchBelongsToOrg: mocks.branchBelongsToOrg,
}));
vi.mock('../application/organisation.service.js', () => ({
  organisationService: { listBranches: mocks.listBranches },
}));
vi.mock('../infrastructure/repositories/branch-financial.repository.js', () => ({
  branchFinancialRepository: { getByBranchId: mocks.getByBranchId },
}));
vi.mock('../infrastructure/repositories/cancellation-policy.repository.js', () => ({
  cancellationPolicyRepository: {},
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({ rbacRepository: {} }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../financial/application/position.service.js', () => ({ positionService: {} }));
vi.mock('../../settlement/application/unified-settlement.service.js', () => ({
  unifiedSettlementService: {},
}));
vi.mock('./organisation-audit.js', () => ({ auditOrganisationMutation: vi.fn() }));

import {
  getOrgBookingReportHandler,
  getOrgRevenueReportHandler,
  createAnnouncementHandler,
  updateAnnouncementHandler,
  getClubProfileHandler,
  getOrgBranchDetailHandler,
  getOrgVerificationHandler,
  listOrgDocumentsHandler,
  getOrgReviewsHandler,
  getOrgPaymentSettingsHandler,
  updateBranchHoursHandler,
} from '../presentation/org-portal.controller.js';

function req(overrides: any = {}): any {
  return {
    params: { orgId: '1001' }, query: {}, body: {}, userId: 7,
    ip: '127.0.0.1', headers: { 'user-agent': 'vitest' }, ...overrides,
  };
}

function res(): any {
  const out: any = { sent: undefined, statusCode: 200 };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Org portal presentation has zero direct database access', () => {
  it('org-portal.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/org-portal.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('orgPortalPresentationRepository');
  });

  it('the owning repository keeps the canonical Academy confirmed/waiting counts', () => {
    const repository = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/org-portal-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    const fn = repository.match(/async listOrgAcademies[\s\S]*?ORDER BY ap\.created_at DESC/)?.[0] ?? '';
    expect(fn).not.toContain('academy_categories');
    expect(fn).not.toContain('ap.category_id');
    expect(fn).not.toContain("ae.status = 'enrolled'");
    expect(fn).toContain("ae.status = 'confirmed'");
    expect(fn).toContain("ae.status = 'waiting'");
  });
});

describe('Org-scoped reports — SQL/params parity and empty results', () => {
  it('getOrgBookingReport keeps both organisation-scoped queries and the response shape', async () => {
    const summary = { total: 0, total_revenue: 0, completed: 0, cancelled: 0 };
    mocks.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[summary]]);
    const reply = res();

    await getOrgBookingReportHandler(req({ query: { from: '2026-01-01', to: '2026-01-31' } }), reply);

    expect(mocks.query).toHaveBeenCalledTimes(2);
    for (const [sql, params] of mocks.query.mock.calls) {
      expect(String(sql)).toContain('br.organisation_id = ?');
      expect(params).toEqual([1001, '2026-01-01', '2026-01-31']);
    }
    expect(reply.out.sent).toEqual({ data: [], summary });
  });

  it('getOrgRevenueReport keeps the completed-booking filter in both queries', async () => {
    mocks.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total_revenue: 0, total_transactions: 0, avg_transaction: 0 }]]);
    const reply = res();

    await getOrgRevenueReportHandler(req({ query: { from: '2026-02-01', to: '2026-02-28' } }), reply);

    for (const [sql, params] of mocks.query.mock.calls) {
      expect(String(sql)).toContain("b.booking_status = 'completed'");
      expect(params).toEqual([1001, '2026-02-01', '2026-02-28']);
    }
    expect(reply.out.sent.daily).toEqual([]);
    expect(reply.out.sent.summary).toEqual({ total_revenue: 0, total_transactions: 0, avg_transaction: 0 });
  });
});

describe('Org create/update result handling', () => {
  it('createAnnouncement uses the repository insertId and returns 201', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 88 }]);
    const reply = res();

    await createAnnouncementHandler(req({ body: { title: 'Notice', content: 'Body' } }), reply);

    const [sql, params] = mocks.execute.mock.calls[0];
    expect(String(sql)).toContain('INSERT INTO org_announcements');
    expect(params).toEqual([1001, 'Notice', 'Body', 'normal', 'draft', 7]);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ id: 88 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'ORG_ANNOUNCEMENT.CREATE', entityId: 88,
    }));
  });

  it('updateAnnouncement keeps dynamic field order and skips an empty update', async () => {
    mocks.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    const reply = res();

    await updateAnnouncementHandler(req({
      params: { announcementId: '55' }, body: { title: 'New', status: 'published', ignored: true },
    }), reply);

    const [sql, params] = mocks.execute.mock.calls[0];
    expect(String(sql)).toContain('SET title = ?, status = ?, updated_at = NOW() WHERE id = ?');
    expect(params).toEqual(['New', 'published', 55]);
    expect(reply.out.sent).toEqual({ success: true });

    mocks.execute.mockClear();
    await updateAnnouncementHandler(req({ params: { announcementId: '55' }, body: {} }), res());
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('updateBranchHours preserves branch-then-resource UPDATE ordering and params', async () => {
    mocks.execute.mockResolvedValue([{ affectedRows: 1 }]);
    const reply = res();

    await updateBranchHoursHandler(req({
      params: { branchId: '12' },
      body: { closing_time: '21:00:00', resourceHours: [{ resourceId: '33', opening_time: '08:00:00', closing_time: '20:00:00' }] },
    }), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('UPDATE branches SET closing_time = ? WHERE id = ?');
    expect(mocks.execute.mock.calls[0][1]).toEqual(['21:00:00', 12]);
    expect(String(mocks.execute.mock.calls[1][0])).toContain('UPDATE resources SET opening_time = ?, closing_time = ? WHERE id = ?');
    expect(mocks.execute.mock.calls[1][1]).toEqual(['08:00:00', '20:00:00', 33]);
    expect(reply.out.sent).toEqual({ success: true });
  });
});

describe('Org not-found and tenant-isolation parity', () => {
  it('getClubProfile stops with 404 before any follow-up query', async () => {
    mocks.query.mockResolvedValueOnce([[]]);
    const reply = res();

    await getClubProfileHandler(req(), reply);

    expect(reply.out.statusCode).toBe(404);
    expect(reply.out.sent).toEqual({ error: 'NOT_FOUND', message: 'Organisation not found' });
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(mocks.query.mock.calls[0][1]).toEqual([1001]);
  });

  it('getOrgBranchDetail stops with 404 before sports/amenities queries', async () => {
    mocks.query.mockResolvedValueOnce([[]]);
    const reply = res();

    await getOrgBranchDetailHandler(req({ params: { orgId: '1001', branchId: '22' } }), reply);

    expect(reply.out.statusCode).toBe(404);
    expect(reply.out.sent).toEqual({ error: 'NOT_FOUND', message: 'Branch not found' });
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });

  it('getOrgVerification scopes the org lookup, documents and history to the same orgId', async () => {
    mocks.query
      .mockResolvedValueOnce([[{ id: 1001, name: 'Club', is_verified: 1, is_active: 1 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);
    const reply = res();

    await getOrgVerificationHandler(req(), reply);

    expect(mocks.query).toHaveBeenCalledTimes(3);
    expect(String(mocks.query.mock.calls[0][0])).toContain('FROM organisations WHERE id = ?');
    expect(String(mocks.query.mock.calls[1][0])).toContain("entity_type = 'organisation' AND entity_id = ?");
    expect(String(mocks.query.mock.calls[2][0])).toContain('organisation_verification_log WHERE organisation_id = ?');
    for (const [, params] of mocks.query.mock.calls) {
      expect(params).toEqual([1001]);
    }
    expect(reply.out.sent).toEqual({
      org: { id: 1001, name: 'Club', is_verified: 1, is_active: 1 },
      documents: [], history: [],
    });
  });

  it('listOrgDocuments and getOrgReviews bind only the route orgId', async () => {
    mocks.query.mockResolvedValueOnce([[]]);
    await listOrgDocumentsHandler(req(), res());
    expect(String(mocks.query.mock.calls[0][0])).toContain("entity_type = 'organisation'");
    expect(mocks.query.mock.calls[0][1]).toEqual([1001]);

    mocks.query.mockClear();
    mocks.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([[{ review_count: 0, average_rating: 0 }]]);
    const reply = res();
    await getOrgReviewsHandler(req(), reply);
    expect(mocks.query.mock.calls.map((call) => call[1])).toEqual([[1001], [1001]]);
    expect(reply.out.sent).toEqual({ reviews: [], summary: { review_count: 0, average_rating: 0 } });
  });

  it('getOrgPaymentSettings keeps the payment-method lookup separate from org branch reads', async () => {
    mocks.listBranches.mockResolvedValue([{ id: 5, name: 'Main' }]);
    mocks.getByBranchId.mockResolvedValue(null);
    mocks.query.mockResolvedValueOnce([[{ id: 1, slug: 'card' }]]);
    const reply = res();

    await getOrgPaymentSettingsHandler(req(), reply);

    expect(String(mocks.query.mock.calls[0][0])).toContain('FROM payment_methods pm WHERE pm.is_active = 1');
    expect(mocks.query.mock.calls[0][1]).toBeUndefined();
    expect(reply.out.sent).toEqual({
      branches: [{
        id: 5, name: 'Main', account_holder_name: null, account_number: null,
        bank_name: null, iban: null, swift_code: null, tax_id: null,
      }],
      paymentMethods: [{ id: 1, slug: 'card' }],
    });
  });
});
