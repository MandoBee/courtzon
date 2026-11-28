import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export const commissionRateRepository = {
  async findOrganisationId(branchOrOrgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT organisation_id FROM branches WHERE id = ? AND deleted_at IS NULL`,
      [branchOrOrgId],
    );
    return rows;
  },

  async findPlanRates(planId: number, lookupKeys: string[]): Promise<RowData> {
    const pool = getPool();
    const placeholders = lookupKeys.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowData>(
      `SELECT amount, rate_type FROM subscription_plan_rates
       WHERE plan_id = ? AND applicable_entity IN (${placeholders})
       LIMIT 1`,
      [planId, ...lookupKeys],
    );
    return rows;
  },
};
