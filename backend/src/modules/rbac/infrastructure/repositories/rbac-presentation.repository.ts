import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data lookups backing the RBAC presentation layer.
 * The controller keeps country-scope decisions and HTTP responses; this
 * repository owns the SQL and row projection for the target user's country.
 */
export const rbacPresentationRepository = {
  async getCountryIdForUser(targetUserId: number): Promise<number | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT country_id FROM users WHERE id = ?',
      [targetUserId],
    );
    if (!rows.length) return null;
    return (rows[0] as any).country_id ?? null;
  },
};
