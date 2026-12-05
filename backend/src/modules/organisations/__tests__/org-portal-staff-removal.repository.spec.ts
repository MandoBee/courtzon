// ============================================================================
// P1 — removeStaffFromOrg must remove organisation + branch + resource scopes
// that belong to the target organisation, preserve other organisations, and
// deactivate the assignment only when no scopes remain.
//
// Concurrency hardening: the repository acquires a user_roles range lock before
// touching user_role_scopes, so remove and addStaffScope share one lock order
// (user_roles -> user_role_scopes).
//
// Unit-only: `getPool` is mocked; no DB connection is opened. These tests prove
// SQL shape/order and mocked lifecycle decisions only. They do NOT prove InnoDB
// locking, gap-lock behavior, or deadlock prevention. A real-MySQL concurrency
// test is still required and is not authorized in this task.
// ============================================================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
  const conn = {
    beginTransaction: vi.fn(),
    execute: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
  };
  const getConnection = vi.fn();
  const poolExecute = vi.fn();
  const getPool = vi.fn(() => ({ getConnection, execute: poolExecute }));
  return { conn, getConnection, poolExecute, getPool };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));

const { removeStaffFromOrg, assertUserBranchAccess } = await import(
  '../infrastructure/repositories/org-portal.repository.js'
);
const { canAccessOrganisation, canAccessBranch } = await import(
  '../../../shared/middleware/org-access.js'
);

function call(index: number): [string, unknown[]] {
  return mocks.conn.execute.mock.calls[index] as [string, unknown[]];
}

function noUpdateWasIssued(): boolean {
  return !mocks.conn.execute.mock.calls.some((c) => String(c[0]).includes('UPDATE user_roles'));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConnection.mockResolvedValue(mocks.conn);
  mocks.conn.beginTransaction.mockResolvedValue(undefined);
  mocks.conn.commit.mockResolvedValue(undefined);
  mocks.conn.rollback.mockResolvedValue(undefined);
  mocks.conn.release.mockReturnValue(undefined);
});

describe('removeStaffFromOrg — organisation-specific scope removal', () => {
  it('A/D — locks user_roles first, removes organisation/branch/resource scopes, then deactivates a scope-less assignment', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 10 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 10 }], []]) // SELECT affected assignments
      .mockResolvedValueOnce([{ affectedRows: 3 }, []]) // DELETE scopes
      .mockResolvedValueOnce([[{ c: 0 }], []]) // COUNT remaining
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]); // UPDATE user_roles

    await removeStaffFromOrg(42, 7);

    const [lockSql, lockParams] = call(0);
    expect(lockSql).toContain('FROM user_roles');
    expect(lockSql).toContain('FORCE INDEX (uk_user_role)');
    expect(lockSql).toContain('WHERE user_id = ?');
    expect(lockSql).toContain('FOR UPDATE');
    expect(lockParams).toEqual([42]);

    const [selectSql, selectParams] = call(1);
    expect(selectSql).toContain("scope_type = 'organisation'");
    expect(selectSql).toContain("scope_type = 'branch'");
    expect(selectSql).toContain("scope_type = 'resource'");
    expect(selectSql).toContain('SELECT b.id FROM branches b WHERE b.organisation_id = ?');
    expect(selectSql).toContain('JOIN branches b ON b.id = r.branch_id');
    expect(selectParams).toEqual([42, 7, 7, 7]);

    const [deleteSql, deleteParams] = call(2);
    expect(deleteSql).toContain('DELETE urs');
    expect(deleteSql).toContain("scope_type = 'organisation'");
    expect(deleteSql).toContain("scope_type = 'branch'");
    expect(deleteSql).toContain("scope_type = 'resource'");
    expect(deleteParams).toEqual([42, 7, 7, 7]);

    const [countSql, countParams] = call(3);
    expect(countSql).toContain('SELECT COUNT(*) AS c FROM user_role_scopes');
    expect(countParams).toEqual([10]);

    const [updateSql, updateParams] = call(4);
    expect(updateSql).toContain('UPDATE user_roles SET is_active = FALSE');
    expect(updateParams).toEqual([10]);

    // SQL-shape/order only: lock -> candidate select -> scope DELETE -> COUNT -> UPDATE.
    expect(String(call(0)[0])).toContain('FOR UPDATE');
    expect(String(call(1)[0])).toContain('JOIN user_role_scopes');
    expect(String(call(2)[0])).toContain('DELETE urs');
    expect(String(call(3)[0])).toContain('SELECT COUNT(*)');
    expect(String(call(4)[0])).toContain('UPDATE user_roles');

    expect(mocks.conn.commit).toHaveBeenCalledTimes(1);
    expect(mocks.conn.rollback).not.toHaveBeenCalled();
    expect(mocks.conn.release).toHaveBeenCalledTimes(1);
  });

  it('B — the DELETE resolves branch/resource scope_id through the organisation, never a bare scope_id match', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 10 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 10 }], []]) // SELECT affected assignments
      .mockResolvedValueOnce([{ affectedRows: 2 }, []]) // DELETE scopes
      .mockResolvedValueOnce([[{ c: 0 }], []]) // COUNT remaining
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]); // UPDATE user_roles

    await removeStaffFromOrg(42, 7);

    const [deleteSql] = call(2);
    expect(deleteSql).toContain("(urs.scope_type = 'organisation' AND urs.scope_id = ?)");
    expect(deleteSql).toContain("(urs.scope_type = 'branch' AND urs.scope_id IN (");
    expect(deleteSql).toContain("(urs.scope_type = 'resource' AND urs.scope_id IN (");
    expect(deleteSql).toContain('b.organisation_id = ?');
    expect(deleteSql).toContain('r.branch_id');
    expect(deleteSql).not.toMatch(/scope_type = 'branch' AND scope_id = \?/);
    expect(deleteSql).not.toMatch(/scope_type = 'resource' AND scope_id = \?/);
  });

  it('C — preserves another organisation scope and does not deactivate the assignment', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 10 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 10 }], []]) // assignment has target + other org scopes
      .mockResolvedValueOnce([{ affectedRows: 2 }, []]) // only target org scopes deleted
      .mockResolvedValueOnce([[{ c: 1 }], []]); // another org scope remains

    await removeStaffFromOrg(42, 7);

    expect(mocks.conn.execute).toHaveBeenCalledTimes(4);
    const [deleteSql, deleteParams] = call(2);
    expect(deleteSql).toContain('b.organisation_id = ?');
    expect(deleteParams).toEqual([42, 7, 7, 7]);
    expect(noUpdateWasIssued()).toBe(true);
    expect(mocks.conn.commit).toHaveBeenCalledTimes(1);
  });

  it('D — deactivates an assignment when the target organisation was its only scope', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 11 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 11 }], []]) // SELECT affected assignments
      .mockResolvedValueOnce([{ affectedRows: 3 }, []]) // DELETE scopes
      .mockResolvedValueOnce([[{ c: 0 }], []]) // COUNT remaining
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]); // UPDATE user_roles

    await removeStaffFromOrg(42, 7);

    const update = mocks.conn.execute.mock.calls.find((c) =>
      String(c[0]).includes('UPDATE user_roles'),
    );
    expect(update).toBeDefined();
    expect(String(update![0])).toContain('is_active = FALSE');
    expect(String(update![0])).not.toContain('DELETE FROM user_roles');
    expect(update![1]).toEqual([11]);
  });

  it('E — repeated removal is a no-op when no target scopes remain', async () => {
    mocks.conn.execute.mockResolvedValue([[], []]);

    await expect(removeStaffFromOrg(42, 7)).resolves.toBeUndefined();
    await expect(removeStaffFromOrg(42, 7)).resolves.toBeUndefined();

    // Each call: user_roles lock + candidate SELECT + scope DELETE. No
    // COUNT/UPDATE because no assignment matched.
    expect(mocks.conn.execute).toHaveBeenCalledTimes(6);
    expect(noUpdateWasIssued()).toBe(true);
    expect(mocks.conn.commit).toHaveBeenCalledTimes(2);
    expect(mocks.conn.rollback).not.toHaveBeenCalled();
  });

  it('locks user_roles before the scope DELETE, COUNT and UPDATE (SQL-shape only)', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 10 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 10 }], []]) // SELECT affected assignments
      .mockResolvedValueOnce([{ affectedRows: 3 }, []]) // DELETE scopes
      .mockResolvedValueOnce([[{ c: 0 }], []]) // COUNT remaining
      .mockResolvedValueOnce([{ affectedRows: 1 }, []]); // UPDATE user_roles

    await removeStaffFromOrg(42, 7);

    const statements = mocks.conn.execute.mock.calls.map((c) => String(c[0]));
    const lockIdx = statements.findIndex(
      (s) => s.includes('FROM user_roles') && s.includes('FOR UPDATE'),
    );
    const deleteIdx = statements.findIndex((s) => s.includes('DELETE urs'));
    const countIdx = statements.findIndex((s) => s.includes('SELECT COUNT(*)'));
    const updateIdx = statements.findIndex((s) => s.includes('UPDATE user_roles'));

    expect(lockIdx).toBe(0);
    expect(deleteIdx).toBeGreaterThan(lockIdx);
    expect(countIdx).toBeGreaterThan(deleteIdx);
    expect(updateIdx).toBeGreaterThan(countIdx);
  });

  it('rolls back and releases the connection when the delete fails', async () => {
    mocks.conn.execute
      .mockResolvedValueOnce([[{ id: 10 }], []]) // user_roles range lock
      .mockResolvedValueOnce([[{ id: 10 }], []]) // SELECT affected assignments
      .mockRejectedValueOnce(new Error('delete failed'));

    await expect(removeStaffFromOrg(42, 7)).rejects.toThrow('delete failed');
    expect(mocks.conn.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.conn.commit).not.toHaveBeenCalled();
    expect(mocks.conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('F — authorization regression after removal', () => {
  beforeEach(() => {
    mocks.poolExecute.mockReset();
  });

  it('denies the removed organisation and allows an unrelated organisation', async () => {
    // Target org: owner/super query empty; organisation-scope query empty.
    mocks.poolExecute
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[], []]);
    await expect(canAccessOrganisation(42, 7)).resolves.toBe(false);

    // Unrelated org: owner/super empty; organisation scope present.
    mocks.poolExecute
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);
    await expect(canAccessOrganisation(42, 8)).resolves.toBe(true);
  });

  it('denies a branch of the removed organisation when no scope remains', async () => {
    mocks.poolExecute
      .mockResolvedValueOnce([[{ organisation_id: 7 }], []]) // branches row
      .mockResolvedValueOnce([[], []]) // canAccessOrganisation: owner/super
      .mockResolvedValueOnce([[], []]) // canAccessOrganisation: scope
      .mockResolvedValueOnce([[], []]); // branch scope

    await expect(canAccessBranch(42, 101)).resolves.toBe(false);
  });

  it('allows a branch of an unrelated organisation when that scope remains', async () => {
    mocks.poolExecute
      .mockResolvedValueOnce([[{ organisation_id: 8 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]); // organisation scope present

    await expect(canAccessBranch(42, 202)).resolves.toBe(true);
  });

  it('assertUserBranchAccess denies when no organisation or branch scope remains', async () => {
    mocks.poolExecute
      .mockResolvedValueOnce([[], []]) // owner
      .mockResolvedValueOnce([[], []]) // platform admin
      .mockResolvedValueOnce([[], []]) // organisation scope + branches.manage
      .mockResolvedValueOnce([[], []]); // branch scope

    await expect(assertUserBranchAccess(42, 101, 7)).rejects.toThrow(
      'Access to this branch denied',
    );
  });
});
