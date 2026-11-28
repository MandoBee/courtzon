import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data access for RBAC application workflows.
 *
 * The service keeps every business decision (role/permission policy, template
 * matching, super-admin handling, ownership checks, cancellation commands,
 * audit calls and event publication). This repository owns the SQL, bind order,
 * connection lifecycle and row projection for those workflows.
 */
export interface RBACApplicationTransaction {
  deleteRoleAssignmentsAndSoftDelete(roleId: number): Promise<void>;
  findCancellableBookingIds(userId: number, statuses: readonly string[]): Promise<RowData>;
  cascadeDeleteUser(userId: number): Promise<void>;
  softDeleteUser(userId: number): Promise<number>;
}

export class RBACApplicationRepository {
  /** Run a callback on a dedicated connection with the original commit/rollback/release semantics. */
  async withTransaction<T>(work: (tx: RBACApplicationTransaction) => Promise<T>): Promise<T> {
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(this.transactionScope(conn));
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private transactionScope(conn: mysql.PoolConnection): RBACApplicationTransaction {
    return {
      deleteRoleAssignmentsAndSoftDelete: (roleId) => this.deleteRoleAssignmentsAndSoftDelete(roleId, conn),
      findCancellableBookingIds: (userId, statuses) => this.findCancellableBookingIds(userId, statuses, conn),
      cascadeDeleteUser: (userId) => this.cascadeDeleteUser(userId, conn),
      softDeleteUser: (userId) => this.softDeleteUser(userId, conn),
    };
  }

  /** Detach user assignments and soft-delete a non-system role. */
  async deleteRoleAssignmentsAndSoftDelete(roleId: number, conn: mysql.PoolConnection): Promise<void> {
    await conn.execute(`DELETE FROM user_roles WHERE role_id = ?`, [roleId]);
    await conn.execute(
      'UPDATE roles SET deleted_at = NOW() WHERE id = ? AND is_system = FALSE',
      [roleId],
    );
  }

  /** Referees are an independent actor; provision the identity row idempotently. */
  async provisionReferee(userId: number): Promise<void> {
    await getPool().execute(
      `INSERT INTO referees (user_id, status) VALUES (?, 'approved')
         ON DUPLICATE KEY UPDATE status = 'approved', deleted_at = NULL`,
      [userId],
    );
  }

  /** Cancellable booking ids for a user being deleted; placeholders follow the supplied statuses. */
  async findCancellableBookingIds(
    userId: number,
    statuses: readonly string[],
    conn: mysql.PoolConnection,
  ): Promise<RowData> {
    const placeholders = statuses.map(() => '?').join(',');
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM bookings WHERE user_id = ? AND booking_status IN (${placeholders})`,
      [userId, ...statuses],
    );
    return rows;
  }

  /** Transactional cascade: revoke access, cancel sessions and deactivate dependent profiles. */
  async cascadeDeleteUser(userId: number, conn: mysql.PoolConnection): Promise<void> {
    await conn.execute(
      `UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = ? AND is_revoked = FALSE`,
      [userId],
    );
    await conn.execute(
      `UPDATE coach_sessions cs LEFT JOIN coach_profiles cp ON cp.id = cs.coach_id
        SET cs.status = 'cancelled'
        WHERE (cp.user_id = ? OR cs.player_id = ?) AND cs.status IN ('scheduled', 'confirmed', 'in_progress')`,
      [userId, userId],
    );
    await conn.execute(
      `UPDATE coach_org_agreements coa INNER JOIN coach_profiles cp ON cp.id = coa.coach_id
        SET coa.status = 'rejected', coa.is_active = 0
        WHERE cp.user_id = ? AND coa.status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE coach_profiles SET deleted_at = NOW(), status = 'rejected'
        WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE professional_profiles SET is_available = 0 WHERE user_id = ?`,
      [userId],
    );
    await conn.execute(
      `UPDATE seller_profiles SET deleted_at = NOW() WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE referees SET deleted_at = NOW(), status = 'inactive'
        WHERE user_id = ? AND deleted_at IS NULL`,
      [userId],
    );
    await conn.execute(
      `UPDATE branch_player_access SET status = 'rejected', review_note = 'User deleted'
        WHERE player_id = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE organisation_upgrade_requests
        SET status = 'rejected', notes = CONCAT(COALESCE(notes, ''), ' | Requester deleted')
        WHERE requested_by = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(
      `UPDATE withdrawal_requests SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'`,
      [userId],
    );
    await conn.execute(`DELETE FROM user_roles WHERE user_id = ?`, [userId]);
    await conn.execute(
      `UPDATE users SET account_status = 'deleted' WHERE id = ? AND deleted_at IS NULL`,
      [userId],
    );
  }

  /** Final user soft-delete; the returned affected-row count drives the NotFound decision in the service. */
  async softDeleteUser(userId: number, conn: mysql.PoolConnection): Promise<number> {
    const [result] = await conn.execute(
      'UPDATE users SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL',
      [userId],
    );
    return (result as { affectedRows: number }).affectedRows;
  }

  /** Permission catalogue used by default-role template application. */
  async listTemplatePermissions(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT id, permission_key FROM permissions ORDER BY permission_key',
    );
    return rows;
  }

  /** Global, non-deleted roles eligible for template application. */
  async listGlobalRolesForTemplates(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT id, slug, name, organisation_id, is_system
        FROM roles WHERE organisation_id IS NULL AND deleted_at IS NULL ORDER BY id`,
    );
    return rows;
  }

  /** Existing permission ids for a role (additive template semantics). */
  async listRolePermissionIds(roleId: number): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT permission_id FROM role_permissions WHERE role_id = ?',
      [roleId],
    );
    return rows;
  }

  /** Additive grant used by templates and the platform.admin super-admin guarantee. */
  async grantRolePermission(roleId: number, permissionId: number): Promise<void> {
    await getPool().execute(
      'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
      [roleId, permissionId],
    );
  }

  /** Template pruning (never applied to super_admin). */
  async revokeRolePermission(roleId: number, permissionId: number): Promise<void> {
    await getPool().execute(
      'DELETE FROM role_permissions WHERE role_id = ? AND permission_id = ?',
      [roleId, permissionId],
    );
  }

  /** Both super-admin slug spellings, global and non-deleted. */
  async listSuperAdminRoleIds(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT id FROM roles
          WHERE slug IN ('super_admin', 'super-admin')
            AND organisation_id IS NULL
            AND deleted_at IS NULL`,
    );
    return rows;
  }
}

export const rbacApplicationRepository = new RBACApplicationRepository();
