import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data lookups for the country-scope resolver.
 * The application module decides whether the caller is a system role and what
 * the resolved scope means; this repository owns the two SQL reads and their
 * row projection.
 */
export const userCountryScopeRepository = {
  /** Active, unexpired, non-deleted role slugs of the target user. */
  async getActiveRoleSlugs(userId: number): Promise<string[]> {
    const [roleRows] = await getPool().execute<RowData>(
      `SELECT r.slug FROM roles r
      JOIN user_roles ur ON ur.role_id = r.id
      WHERE ur.user_id = ? AND ur.is_active = TRUE AND r.deleted_at IS NULL
        AND (ur.expires_at IS NULL OR ur.expires_at > NOW())`,
      [userId],
    );
    return roleRows.map((r: any) => r.slug);
  },

  /** Country of an existing, non-deleted user; null when absent. */
  async getCountryIdForActiveUser(userId: number): Promise<number | null> {
    const [userRows] = await getPool().execute<RowData>(
      'SELECT country_id FROM users WHERE id = ? AND deleted_at IS NULL',
      [userId],
    );
    return userRows[0]?.country_id || null;
  },
};
