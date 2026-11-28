import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Phase 1F-2 — Seller organisation scope must require a VALID role.
 *
 * SAFETY: getPool() is mocked with a tiny SQL-aware fixture evaluator. It does
 * not open MySQL, Redis, Docker, Live or any network connection. The evaluator
 * only honours validity predicates that are actually present in the SQL sent
 * by production code, so the pre-fix SQL fails these assertions.
 */

process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3306';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

const T = vi.hoisted(() => {
  const now = new Date('2030-06-01T00:00:00Z');
  const roles = [
    { id: 1, slug: 'seller', is_active: 1, deleted_at: null },
    { id: 2, slug: 'seller-inactive', is_active: 0, deleted_at: null },
    { id: 3, slug: 'seller-deleted', is_active: 1, deleted_at: '2029-01-01T00:00:00Z' },
  ];
  const organisations = [
    { id: 10, owner_id: 5, is_active: 1, is_verified: 1, deleted_at: null }, // owned
    { id: 11, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // valid scope
    { id: 12, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // expired assignment
    { id: 13, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // inactive assignment
    { id: 14, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // inactive role
    { id: 15, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // deleted role
    { id: 16, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // other tenant's org
    { id: 17, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // multi-role: invalid
    { id: 18, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // multi-role: valid
    { id: 19, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // expiry === NOW()
    { id: 20, owner_id: 99, is_active: 1, is_verified: 1, deleted_at: null }, // expiry > NOW()
  ];
  const userRoles = [
    { id: 1, user_id: 5, role_id: 1, is_active: 1, expires_at: null },
    { id: 2, user_id: 6, role_id: 1, is_active: 1, expires_at: '2020-01-01T00:00:00Z' },
    { id: 3, user_id: 7, role_id: 1, is_active: 0, expires_at: null },
    { id: 4, user_id: 8, role_id: 2, is_active: 1, expires_at: null },
    { id: 5, user_id: 9, role_id: 3, is_active: 1, expires_at: null },
    { id: 6, user_id: 10, role_id: 2, is_active: 1, expires_at: null },
    { id: 7, user_id: 10, role_id: 1, is_active: 1, expires_at: null },
    { id: 8, user_id: 11, role_id: 1, is_active: 1, expires_at: now.toISOString() },
    { id: 9, user_id: 12, role_id: 1, is_active: 1, expires_at: '2031-01-01T00:00:00Z' },
    { id: 10, user_id: 99, role_id: 1, is_active: 1, expires_at: null },
  ];
  const scopes = [
    { user_role_id: 1, scope_type: 'organisation', scope_id: 11 },
    { user_role_id: 2, scope_type: 'organisation', scope_id: 12 },
    { user_role_id: 3, scope_type: 'organisation', scope_id: 13 },
    { user_role_id: 4, scope_type: 'organisation', scope_id: 14 },
    { user_role_id: 5, scope_type: 'organisation', scope_id: 15 },
    { user_role_id: 6, scope_type: 'organisation', scope_id: 17 },
    { user_role_id: 7, scope_type: 'organisation', scope_id: 18 },
    { user_role_id: 8, scope_type: 'organisation', scope_id: 19 },
    { user_role_id: 9, scope_type: 'organisation', scope_id: 20 },
    { user_role_id: 10, scope_type: 'organisation', scope_id: 16 },
  ];
  return { now, roles, organisations, userRoles, scopes, execute: vi.fn(), query: vi.fn() };
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: T.execute, query: T.query, getConnection: vi.fn() }),
}));
vi.mock('../../organisations/application/organisation.service.js', () => ({
  organisationService: { upsertMainBranchFinancialDetails: vi.fn(async () => ({})) },
}));

const { marketplaceRepository } = await import('../infrastructure/repositories/marketplace.repository.js');
const { marketplaceService } = await import('../application/marketplace.service.js');

// Read the REAL app.ts SQL for checkOrgApproved without importing/starting the app.
const APP_SOURCE = readFileSync('src/app.ts', 'utf8');

const USER = 5;
const OWNED_ORG = 10;
const VALID_SCOPE_ORG = 11;
const EXPIRED_ORG = 12;
const INACTIVE_ASSIGNMENT_ORG = 13;
const INACTIVE_ROLE_ORG = 14;
const DELETED_ROLE_ORG = 15;
const MULTI_INVALID_ORG = 17;
const MULTI_VALID_ORG = 18;
const BOUNDARY_ORG = 19;
const FUTURE_ORG = 20;
const FOREIGN_ORG = 16;

const sqlText = (sql: unknown) => String(sql).replace(/\s+/g, ' ').trim();

function roleFor(ur: any) {
  return T.roles.find((r) => r.id === ur.role_id);
}

function liveOrg(id: number) {
  const o = T.organisations.find((x) => x.id === id);
  return o && Number(o.is_active) === 1 && o.deleted_at === null ? o : null;
}

/**
 * A role assignment is usable only if the SQL under test actually asks the DB
 * to enforce the canonical validity conditions. Missing predicates are treated
 * as "not checked" — which is exactly the pre-fix vulnerability.
 */
function validAssignment(ur: any, sql: string): boolean {
  if (!ur || Number(ur.is_active) !== 1) return false;
  if (sql.includes('ur.expires_at') && ur.expires_at !== null && !(new Date(ur.expires_at) > T.now)) return false;
  if (sql.includes('r.is_active')) {
    const r = roleFor(ur);
    if (!r || Number(r.is_active) !== 1) return false;
  }
  if (sql.includes('r.deleted_at')) {
    const r = roleFor(ur);
    if (!r || r.deleted_at !== null) return false;
  }
  return true;
}

function scopedOrgIds(userId: number, sql: string): number[] {
  const ids: number[] = [];
  for (const scope of T.scopes) {
    if (scope.scope_type !== 'organisation') continue;
    const ur = T.userRoles.find((x) => x.id === scope.user_role_id);
    if (!ur || ur.user_id !== userId || !validAssignment(ur, sql)) continue;
    if (!liveOrg(scope.scope_id)) continue;
    ids.push(scope.scope_id);
  }
  return ids;
}

function evaluate(sql: unknown, params: any[] = []): any[] {
  const s = sqlText(sql);
  const p = params.map(Number);
  const userId = p[p.length - 1];

  if (s.includes('SELECT 1 FROM user_role_scopes')) {
    return scopedOrgIds(userId, s).length ? [{ '1': 1 }] : [];
  }

  if (s.includes('FROM organisations') && s.includes('o.is_verified = TRUE')) {
    const owned = T.organisations.some((o) => (
      o.owner_id === userId && Number(o.is_active) === 1 && Number(o.is_verified) === 1 && o.deleted_at === null
    ));
    return owned ? [{ '1': 1 }] : [];
  }

  if (s.includes('FROM organisations')) {
    const ids = new Set<number>();
    if (s.includes('o.owner_id = ?')) {
      for (const o of T.organisations) {
        if (o.owner_id === p[0] && Number(o.is_active) === 1 && o.deleted_at === null) ids.add(o.id);
      }
    }
    if (s.includes('JOIN user_role_scopes urs')) {
      for (const id of scopedOrgIds(userId, s)) ids.add(id);
    }
    const rows = T.organisations.filter((o) => ids.has(o.id)).map((o) => ({ ...o }));
    if (s.includes('ORDER BY o.id DESC LIMIT 1')) return rows.sort((a, b) => b.id - a.id).slice(0, 1);
    return rows;
  }

  return [];
}

/** Extract the two real SQL statements inside app.ts checkOrgApproved. */
function appApprovalSqls(): string[] {
  const start = APP_SOURCE.indexOf('checkOrgApproved:');
  const end = APP_SOURCE.indexOf('initRouteGuard({', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const block = APP_SOURCE.slice(start, end);
  return [...block.matchAll(/pool\.execute<RowData>\(\s*`([\s\S]*?)`,/g)].map((m) => sqlText(m[1]));
}

function appScopedSql(): string {
  const sqls = appApprovalSqls();
  expect(sqls.length).toBe(2);
  return sqls[1];
}

async function expectNoSellerScope(userId: number, orgId: number) {
  const ids = await marketplaceService._resolveSellerOrgIds(userId);
  expect(ids).not.toContain(orgId);
  // The app.ts approval gate must independently reject the same assignment.
  expect(evaluate(appScopedSql(), [userId])).toEqual([]);
}

beforeEach(() => {
  vi.clearAllMocks();
  T.execute.mockImplementation(async (sql: unknown, params: any[]) => [evaluate(sql, params), []]);
  T.query.mockImplementation(async (sql: unknown, params: any[]) => [evaluate(sql, params), []]);
});

describe('Phase 1F-2 — Seller role validity gates organisation scope', () => {
  it('A — active valid role grants scope and keeps legitimate seller behaviour', async () => {
    const ids = await marketplaceService._resolveSellerOrgIds(USER);
    expect(ids).toContain(OWNED_ORG);
    expect(ids).toContain(VALID_SCOPE_ORG);
    const org = await marketplaceRepository.findOrgByUserScope(USER);
    expect(org?.id).toBe(VALID_SCOPE_ORG);
    expect(evaluate(appScopedSql(), [USER])).toHaveLength(1);
  });

  it('B — expired ur.expires_at cannot grant seller scope', async () => {
    await expectNoSellerScope(6, EXPIRED_ORG);
  });

  it('C — inactive ur.is_active cannot grant seller scope', async () => {
    await expectNoSellerScope(7, INACTIVE_ASSIGNMENT_ORG);
  });

  it('D — inactive r.is_active cannot grant seller scope', async () => {
    await expectNoSellerScope(8, INACTIVE_ROLE_ORG);
  });

  it('E — soft-deleted role (r.deleted_at) cannot grant seller scope', async () => {
    await expectNoSellerScope(9, DELETED_ROLE_ORG);
  });

  it('F — an invalid assignment does not grant scope even when a valid assignment exists', async () => {
    const ids = await marketplaceService._resolveSellerOrgIds(10);
    expect(ids).toContain(MULTI_VALID_ORG);
    expect(ids).not.toContain(MULTI_INVALID_ORG);
    expect(evaluate(appScopedSql(), [10])).toHaveLength(1);
  });

  it('G — a forged organisation parameter cannot obtain another tenant scope', async () => {
    // Org 13 belongs to another owner; user 5 only has an INACTIVE assignment.
    const ids = await marketplaceService._resolveSellerOrgIds(USER, { organisationId: INACTIVE_ASSIGNMENT_ORG } as any);
    expect(ids).not.toContain(INACTIVE_ASSIGNMENT_ORG);
    expect(ids).not.toContain(FOREIGN_ORG);
    const unionCall = [...T.query.mock.calls].find(([sql]) => sqlText(sql).includes('UNION'));
    expect(unionCall?.[1]).toEqual([USER, USER]);
  });

  it('H — expiration boundary uses strict expires_at > NOW() semantics', async () => {
    await expectNoSellerScope(11, BOUNDARY_ORG); // expires_at === NOW()
    const futureIds = await marketplaceService._resolveSellerOrgIds(12);
    const futureOrg = await marketplaceRepository.findOrgByUserScope(12);
    expect(futureIds).toContain(FUTURE_ORG);
    expect(futureOrg?.id).toBe(FUTURE_ORG);
    expect(evaluate(appScopedSql(), [12])).toHaveLength(1);

    for (const sql of [unionSql(), scopedRepoSql(), appScopedSql()]) {
      expect(sql).toContain('ur.is_active = TRUE');
      expect(sql).toContain('ur.expires_at IS NULL OR ur.expires_at > NOW()');
      expect(sql).toContain('r.is_active = TRUE');
      expect(sql).toContain('r.deleted_at IS NULL');
    }
  });
});

function unionSql(): string {
  const call = [...T.query.mock.calls].find(([sql]) => sqlText(sql).includes('UNION'));
  expect(call).toBeTruthy();
  return sqlText(call![0]);
}

function scopedRepoSql(): string {
  const call = [...T.query.mock.calls, ...T.execute.mock.calls]
    .find(([sql]) => sqlText(sql).includes('ot.slug as org_type_slug'));
  expect(call).toBeTruthy();
  return sqlText(call![0]);
}
