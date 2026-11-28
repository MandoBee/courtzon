import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export const taxRateRepository = {
  /** Org-specific active rate first, then the global fallback (unchanged SQL). */
  async findActiveForOrganisation(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    let orgClause = 'organisation_id IS NULL';
    if (organisationId != null) {
      orgClause = '(organisation_id = ? OR organisation_id IS NULL)';
      params.push(organisationId);
    }
    const [rows] = await pool.execute<RowData>(
      `SELECT id, rate, type, tax_category FROM tax_rates
       WHERE is_active = 1 AND ${orgClause}
       ORDER BY (organisation_id IS NOT NULL) DESC, id ASC
       LIMIT 1`,
      params,
    );
    return rows;
  },
};
