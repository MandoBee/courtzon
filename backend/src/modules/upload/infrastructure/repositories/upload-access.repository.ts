import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface UploadOrgRow {
  id: number;
  owner_id: number;
}

/**
 * Ownership/scope lookups used by the upload route guards. Each method owns
 * its SQL and row projection; the route layer keeps parameter parsing,
 * authentication, HTTP status codes and error mapping.
 */
export const uploadAccessRepository = {
  async findBranchWithOrg(branchId: number): Promise<UploadOrgRow | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT o.id, o.owner_id FROM branches b
       JOIN organisations o ON o.id = b.organisation_id
       WHERE b.id = ? LIMIT 1`,
      [branchId],
    );
    return (rows[0] as UploadOrgRow) ?? null;
  },

  async findResourceWithOrg(resourceId: number): Promise<UploadOrgRow | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT o.id, o.owner_id FROM resources r
       JOIN branches b ON b.id = r.branch_id
       JOIN organisations o ON o.id = b.organisation_id
       WHERE r.id = ? LIMIT 1`,
      [resourceId],
    );
    return (rows[0] as UploadOrgRow) ?? null;
  },

  async isPlatformAdmin(userId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = ? AND r.slug IN ('super_admin','super-admin','admin') AND ur.is_active = TRUE LIMIT 1`,
      [userId],
    );
    return rows.length > 0;
  },

  async hasOrganisationScope(userId: number, orgId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM user_role_scopes urs
       JOIN user_roles ur ON ur.id = urs.user_role_id
       WHERE ur.user_id = ? AND urs.scope_type = 'organisation' AND urs.scope_id = ?
         AND ur.is_active = TRUE LIMIT 1`,
      [userId, orgId],
    );
    return rows.length > 0;
  },
};
