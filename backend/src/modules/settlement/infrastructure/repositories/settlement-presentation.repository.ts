import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Organisation-scope and platform-admin predicates used by the settlement
 * presentation layer. Each method owns its SQL, parameter order and the
 * two-step owner → role-scope fallback; controllers keep the HTTP guards.
 */
export const settlementPresentationRepository = {
  async isSuperAdmin(userId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ? AND r.slug IN ('super_admin', 'super-admin')
         AND ur.is_active = TRUE LIMIT 1`,
      [userId],
    );
    return rows.length > 0;
  },

  async verifyOrgAccess(userId: number, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM organisations WHERE id = ? AND owner_id = ? LIMIT 1`,
      [orgId, userId],
    );
    if (rows.length) return true;
    const [scopeRows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_role_scopes urs
       JOIN user_roles ur ON ur.id = urs.user_role_id
       WHERE ur.user_id = ? AND urs.scope_type = 'organisation' AND urs.scope_id = ?
         AND ur.is_active = TRUE LIMIT 1`,
      [userId, orgId],
    );
    return scopeRows.length > 0;
  },

  async verifyOrgOwnership(userId: number, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM organisations WHERE id = ? AND (owner_id = ? OR ? IN (
         SELECT user_id FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ? AND r.slug IN ('super_admin', 'super-admin', 'admin')
       )) LIMIT 1`,
      [orgId, userId, userId, userId],
    );
    if (rows.length) return true;
    const [scopeRows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_role_scopes urs
       JOIN user_roles ur ON ur.id = urs.user_role_id
       WHERE ur.user_id = ? AND urs.scope_type = 'organisation' AND urs.scope_id = ?
         AND ur.is_active = TRUE LIMIT 1`,
      [userId, orgId],
    );
    return scopeRows.length > 0;
  },
};
