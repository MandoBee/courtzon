import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * P7-03 Wave B — Module 15 (RBAC application layer).
 *
 * SAFETY: getPool is mocked; no database, Docker, migration, seed, Live or
 * financial environment is accessed. These specs pin the SQL and bind order
 * that moved into named repositories, plus the business rules, error types,
 * tenant scope and commit/rollback behaviour that must stay in the services.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  getRole: vi.fn(),
  lockRoleById: vi.fn(),
  getPermissionsByIds: vi.fn(),
  getRolePermissions: vi.fn(),
  rbacSetRolePermissions: vi.fn(),
  assignRole: vi.fn(),
  setUserRoleScope: vi.fn(),
  getUserById: vi.fn(),
  getUserRoles: vi.fn(),
  sharedTransaction: vi.fn(),
  recordAudit: vi.fn(),
  emit: vi.fn(),
  commandExecute: vi.fn(),
  validate: vi.fn(),
  handleExecute: vi.fn(),
  events: vi.fn(),
  rating: vi.fn(),
  isPlatformAdmin: vi.fn(),
  hasGlobalPermission: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, getConnection: mocks.getConnection }),
}));
vi.mock('../../../database/database.transaction.js', () => ({
  withTransaction: mocks.sharedTransaction,
}));
vi.mock('../infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getRole: mocks.getRole,
    lockRoleById: mocks.lockRoleById,
    getPermissionsByIds: mocks.getPermissionsByIds,
    getRolePermissions: mocks.getRolePermissions,
    setRolePermissions: mocks.rbacSetRolePermissions,
    assignRole: mocks.assignRole,
    setUserRoleScope: mocks.setUserRoleScope,
    getUserById: mocks.getUserById,
    getUserRoles: mocks.getUserRoles,
  },
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: mocks.emit } }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../match-result/application/rating/rating.service.js', () => ({
  ratingService: { recalculateSelfDeclaredForUser: mocks.rating },
}));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: mocks.isPlatformAdmin,
  hasGlobalPermission: mocks.hasGlobalPermission,
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: mocks.commandExecute },
}));
vi.mock('../../booking/commands/cancel-booking.command.js', () => ({
  cancelBookingHandler: {
    validate: mocks.validate,
    execute: mocks.handleExecute,
    events: mocks.events,
  },
}));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() }),
}));

import { rbacService } from '../application/rbac.service.js';
import { getUserCountryScope } from '../application/user-country-scope.js';
import { rbacApplicationRepository } from '../infrastructure/repositories/rbac-application.repository.js';

const norm = (value: unknown): string => String(value).replace(/\s+/g, ' ').trim();
const sqls = (calls: unknown[][], from = 0): string[] => calls.slice(from).map((call) => norm(call[0]));

interface ConnOptions {
  bookingRows?: unknown[];
  affectedRows?: number;
  order?: string[];
}

function makeConnection(options: ConnOptions = {}) {
  const order = options.order ?? [];
  const connection = {
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => { order.push('commit'); }),
    rollback: vi.fn(async () => { order.push('rollback'); }),
    release: vi.fn(),
    execute: vi.fn(async (sql: unknown) => {
      if (norm(sql).startsWith('SELECT id FROM bookings')) {
        return [options.bookingRows ?? [], []];
      }
      return [{ affectedRows: options.affectedRows ?? 1 }, []];
    }),
  };
  mocks.getConnection.mockResolvedValue(connection);
  return connection;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.execute.mockReset().mockResolvedValue([[], []]);
  mocks.getConnection.mockReset();
  mocks.sharedTransaction.mockImplementation(async (fn: any) => fn({ marker: 'shared-conn' }));
  mocks.emit.mockResolvedValue(undefined);
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.commandExecute.mockResolvedValue({ status: 'success' });
  mocks.validate.mockResolvedValue(undefined);
  mocks.handleExecute.mockResolvedValue(undefined);
  mocks.events.mockReturnValue([]);
  mocks.rating.mockResolvedValue(undefined);
  mocks.getRole.mockResolvedValue({ id: 9, organisation_id: null, slug: 'master-admin' });
  mocks.lockRoleById.mockResolvedValue({ id: 9, organisation_id: null, slug: 'master-admin', deleted_at: null });
  mocks.getPermissionsByIds.mockImplementation(async (ids: number[]) =>
    ids.map((id) => ({ id, permission_key: 'org.accounting.view' })));
  mocks.getRolePermissions.mockResolvedValue([1]);
  mocks.rbacSetRolePermissions.mockResolvedValue(undefined);
  mocks.assignRole.mockResolvedValue(55);
  mocks.setUserRoleScope.mockResolvedValue(undefined);
  mocks.getUserById.mockResolvedValue({ id: 42, email: 'u@x.invalid', full_name: 'Test User' });
  mocks.getUserRoles.mockResolvedValue([]);
  mocks.isPlatformAdmin.mockResolvedValue(false);
  mocks.hasGlobalPermission.mockResolvedValue(false);
});

describe('W15 — no direct data access remains in RBAC application services', () => {
  it.each([
    '../application/rbac.service.ts',
    '../application/user-country-scope.ts',
  ])('%s contains no pool/connection/SQL primitives', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of [
      'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
    ]) {
      expect(source).not.toContain(token);
    }
  });
});

describe('W15 — template business-data repository SQL', () => {
  it('owns the read/write SQL and bind order for default-role templates', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 1, permission_key: 'platform.admin' }], []])
      .mockResolvedValueOnce([[{ id: 7, slug: 'auditor', organisation_id: null }], []])
      .mockResolvedValueOnce([[{ permission_id: 2 }], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[{ id: 7 }], []]);

    await expect(rbacApplicationRepository.listTemplatePermissions()).resolves.toHaveLength(1);
    await expect(rbacApplicationRepository.listGlobalRolesForTemplates()).resolves.toHaveLength(1);
    await expect(rbacApplicationRepository.listRolePermissionIds(7)).resolves.toHaveLength(1);
    await rbacApplicationRepository.grantRolePermission(7, 1);
    await rbacApplicationRepository.revokeRolePermission(7, 2);
    await expect(rbacApplicationRepository.listSuperAdminRoleIds()).resolves.toHaveLength(1);

    expect(sqls(mocks.execute.mock.calls as unknown[][])).toEqual([
      'SELECT id, permission_key FROM permissions ORDER BY permission_key',
      'SELECT id, slug, name, organisation_id, is_system FROM roles WHERE organisation_id IS NULL AND deleted_at IS NULL ORDER BY id',
      'SELECT permission_id FROM role_permissions WHERE role_id = ?',
      'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
      'DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?',
      "SELECT id FROM roles WHERE slug IN ('super_admin', 'super-admin') AND organisation_id IS NULL AND deleted_at IS NULL",
    ]);
    expect(mocks.execute.mock.calls.map((call) => call[1])).toEqual([
      undefined, undefined, [7], [7, 1], [7, 2], undefined,
    ]);
  });

  it('keeps template matching, super-admin handling and org-role exclusion in the service', async () => {
    mocks.execute
      .mockResolvedValueOnce([
        [
          { id: 1, permission_key: 'platform.admin' },
          { id: 2, permission_key: 'auditor.dashboard.view' },
        ],
        [],
      ])
      .mockResolvedValueOnce([
        [
          { id: 7, slug: 'super_admin', organisation_id: null },
          { id: 8, slug: 'auditor', organisation_id: 44 },
        ],
        [],
      ])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[{ id: 7 }], []])
      .mockResolvedValueOnce([{}, []]);

    const result = await rbacService.applyRoleTemplates(true);

    expect(result.roles).toEqual([
      { slug: 'super_admin', organisationId: null, target: 2, granted: 2, pruned: 0 },
    ]);
    expect(result).toMatchObject({ granted: 2, pruned: 0 });
    const writes = mocks.execute.mock.calls.filter((call) =>
      /INSERT IGNORE INTO role_permissions/.test(norm(call[0])));
    expect(writes.map((call) => call[1])).toEqual([[7, 1], [7, 2], [7, 1]]);
    expect(mocks.execute.mock.calls.some((call) =>
      /DELETE FROM role_permissions/.test(norm(call[0])))).toBe(false);
  });
});

describe('W15 — role and permission assignment business rules', () => {
  it('replaces role permissions through the existing transactional repository, then audits', async () => {
    await rbacService.setRolePermissions(9, [2], 99);

    expect(mocks.sharedTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.getPermissionsByIds).toHaveBeenCalledWith([2], expect.anything());
    expect(mocks.rbacSetRolePermissions).toHaveBeenCalledWith(9, [2], expect.anything());
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 99,
      action: 'RBAC.ROLE_PERMISSIONS_UPDATED',
      entityId: 9,
      afterState: expect.objectContaining({ permissionIds: [2] }),
    }));
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rejects an unknown permission id without writing or auditing', async () => {
    mocks.getPermissionsByIds.mockResolvedValueOnce([]);

    await expect(rbacService.setRolePermissions(9, [999], 99)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.rbacSetRolePermissions).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('enforces organisation ownership on staff permission updates', async () => {
    mocks.lockRoleById.mockResolvedValueOnce({
      id: 9, organisation_id: 7, slug: 'branch-mgr', deleted_at: null,
    });

    await expect(rbacService.setOrganisationRolePermissions(8, 9, [2], 99)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(mocks.rbacSetRolePermissions).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('provisions a referee identity row with the original SQL and bind order', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 3, slug: 'referee' });

    await rbacService.assignRole(42, 3, 99);

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(sqls(mocks.execute.mock.calls as unknown[][])[0]).toBe(
      "INSERT INTO referees (user_id, status) VALUES (?, 'approved') ON DUPLICATE KEY UPDATE status = 'approved', deleted_at = NULL",
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([42]);
    expect(mocks.emit).toHaveBeenCalledWith(
      'user.role.changed',
      expect.objectContaining({ userId: 42, roleId: 3, assignedBy: 99 }),
      expect.anything(),
    );
  });

  it('does not touch the referee table for a non-referee role', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 3, slug: 'coach' });

    await rbacService.assignRole(42, 3, 99);

    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.emit).toHaveBeenCalled();
  });

  it('propagates referee provisioning failures without publishing a role change', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 3, slug: 'referee' });
    mocks.execute.mockRejectedValueOnce(new Error('referee insert failed'));

    await expect(rbacService.assignRole(42, 3, 99)).rejects.toThrow('referee insert failed');
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

describe('W15 — role deletion transaction', () => {
  it('detaches assignments and soft-deletes the role, then commits and releases', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 5, is_system: false });
    const order: string[] = [];
    const conn = makeConnection({ order });

    await expect(rbacService.deleteRole(5)).resolves.toBeUndefined();

    expect(sqls(conn.execute.mock.calls as unknown[][])).toEqual([
      'DELETE FROM user_roles WHERE role_id = ?',
      'UPDATE roles SET deleted_at = NOW() WHERE id = ? AND is_system = FALSE',
    ]);
    expect(conn.execute.mock.calls.map((call) => call[1])).toEqual([[5], [5]]);
    expect(order).toEqual(['commit']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and propagates a failed role delete', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 5, is_system: false });
    const conn = makeConnection();
    conn.execute.mockRejectedValueOnce(new Error('role delete failed'));

    await expect(rbacService.deleteRole(5)).rejects.toThrow('role delete failed');
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('still refuses to delete a system role before opening a connection', async () => {
    mocks.getRole.mockResolvedValueOnce({ id: 6, is_system: true });

    await expect(rbacService.deleteRole(6)).rejects.toThrow('Cannot delete system roles');
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });
});

describe('W15 — user deletion transaction', () => {
  it('cancels bookings, cascades and soft-deletes on the same connection, then emits after commit', async () => {
    const order: string[] = [];
    const conn = makeConnection({ bookingRows: [{ id: 77 }], order });
    mocks.emit.mockImplementation(async () => { order.push('emit:user:deleted'); });

    await expect(rbacService.deleteUser(42, 99)).resolves.toEqual({
      id: 42,
      email: 'u@x.invalid',
      fullName: 'Test User',
    });

    const statements = sqls(conn.execute.mock.calls as unknown[][]);
    expect(statements).toHaveLength(14);
    expect(statements[0]).toBe('SELECT id FROM bookings WHERE user_id = ? AND booking_status IN (?,?,?,?)');
    expect(conn.execute.mock.calls[0][1]).toEqual([42, 'pending', 'pending_payment', 'confirmed', 'checked_in']);
    expect(statements[1]).toBe('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = ? AND is_revoked = FALSE');
    expect(statements[11]).toBe('DELETE FROM user_roles WHERE user_id = ?');
    expect(statements[12]).toBe("UPDATE users SET account_status = 'deleted' WHERE id = ? AND deleted_at IS NULL");
    expect(statements[13]).toBe('UPDATE users SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL');
    expect(mocks.commandExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        aggregateType: 'booking',
        aggregateId: '77',
        payload: { bookingId: 77, reason: 'Auto-cancelled: user deleted' },
      }),
      expect.anything(),
    );
    expect(order).toEqual(['commit', 'emit:user:deleted']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and publishes nothing when the user row is already deleted', async () => {
    const conn = makeConnection({ affectedRows: 0 });

    await expect(rbacService.deleteUser(42, 99)).rejects.toMatchObject({ statusCode: 404 });
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rolls back and publishes nothing when a booking cancellation fails', async () => {
    const conn = makeConnection({ bookingRows: [{ id: 77 }] });
    mocks.commandExecute.mockResolvedValueOnce({ status: 'error', message: 'cancel denied' });

    await expect(rbacService.deleteUser(42, 99)).rejects.toThrow('CancelBooking failed: cancel denied');
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('refuses self-deletion before opening a connection', async () => {
    await expect(rbacService.deleteUser(99, 99)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });
});

describe('W15 — country scope resolver', () => {
  it.each(['super_admin', 'super-admin'])('resolves %s as system scope without a country lookup', async (slug) => {
    mocks.execute.mockResolvedValueOnce([[{ slug }], []]);

    await expect(getUserCountryScope(42)).resolves.toEqual({ isSystem: true, countryId: null });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(norm(mocks.execute.mock.calls[0][0])).toBe(
      'SELECT r.slug FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ? AND ur.is_active = TRUE AND r.deleted_at IS NULL AND (ur.expires_at IS NULL OR ur.expires_at > NOW())',
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([42]);
  });

  it('resolves the tenant country for a non-system user with exact SQL and binds', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ slug: 'player' }], []])
      .mockResolvedValueOnce([[{ country_id: 12 }], []]);

    await expect(getUserCountryScope(42)).resolves.toEqual({ isSystem: false, countryId: 12 });
    expect(norm(mocks.execute.mock.calls[1][0])).toBe(
      'SELECT country_id FROM users WHERE id = ? AND deleted_at IS NULL',
    );
    expect(mocks.execute.mock.calls[1][1]).toEqual([42]);
  });

  it('returns a null country for empty role and user result sets', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]).mockResolvedValueOnce([[], []]);

    await expect(getUserCountryScope(404)).resolves.toEqual({ isSystem: false, countryId: null });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it('propagates a role lookup failure without attempting the country lookup', async () => {
    mocks.execute.mockRejectedValueOnce(new Error('role lookup down'));

    await expect(getUserCountryScope(42)).rejects.toThrow('role lookup down');
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('propagates a country lookup failure unchanged', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ slug: 'player' }], []])
      .mockRejectedValueOnce(new Error('country lookup down'));

    await expect(getUserCountryScope(42)).rejects.toThrow('country lookup down');
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });
});
