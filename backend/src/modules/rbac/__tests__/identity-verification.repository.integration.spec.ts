import { beforeEach, describe, expect, it, vi } from 'vitest';

const pool = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn(), getConnection: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => pool }));

import { RBACRepository } from '../infrastructure/repositories/rbac.repository.js';

describe('C8-R2 identity verification repository SQL contract', () => {
  const repository = new RBACRepository();

  beforeEach(() => {
    vi.clearAllMocks();
    pool.execute.mockResolvedValue([[]]);
  });

  it('selects only the three approved target columns', async () => {
    const rows = await repository.getIdentityVerificationUser(176);
    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];

    expect(rows).toEqual([]);
    expect(params).toEqual([176]);
    expect(sql).toContain('u.id AS userId');
    expect(sql).toContain('u.full_name AS identityLabel');
    expect(sql).toContain('u.account_status AS accountStatus');
    expect(sql).toContain('u.deleted_at IS NULL');
    expect(sql).toContain('LIMIT 2');
    expect(sql).not.toMatch(/u\.email|u\.phone|birth_date|last_login|emergency_contact|password_hash/u);
  });

  it('sources organisation from roles and preserves active/unexpired filtering', async () => {
    await repository.getIdentityVerificationRoles(177);
    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];

    expect(params).toEqual([177]);
    expect(sql).toContain('r.name AS roleName');
    expect(sql).toContain('r.slug AS roleSlug');
    expect(sql).toContain('r.organisation_id AS organisationId');
    expect(sql).toContain('o.name AS organisationName');
    expect(sql).toContain('ur.expires_at AS expiresAt');
    expect(sql).toContain('JOIN roles r ON r.id = ur.role_id');
    expect(sql).toContain('LEFT JOIN organisations o ON o.id = r.organisation_id');
    expect(sql).toContain('ur.is_active = TRUE');
    expect(sql).toContain('(ur.expires_at IS NULL OR ur.expires_at > NOW())');
    expect(sql).toContain('r.is_active = TRUE AND r.deleted_at IS NULL');
    expect(sql).not.toMatch(/user_role_scopes|urs\./u);
    expect(sql).not.toMatch(/email|phone|birth_date|last_login|password_hash|session/u);
  });

  it('never issues a write statement', async () => {
    await repository.getIdentityVerificationUser(179);
    await repository.getIdentityVerificationRoles(179);

    for (const [sql] of pool.execute.mock.calls as [string, unknown[]][]) {
      expect(sql).toMatch(/^\s*SELECT\b/u);
      expect(sql).not.toMatch(/\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bREPLACE\b/u);
    }
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
});
