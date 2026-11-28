import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Currency-resolution data only; precedence rules stay in the application service. */
export const organisationCurrencyRepository = {
  async findBranchCurrency(branchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT c.code AS code
       FROM branches b
       JOIN currencies c ON c.id = b.currency_id
       WHERE b.id = ? AND b.currency_id IS NOT NULL
       LIMIT 1`,
      [branchId],
    );
    return rows;
  },

  async findOrganisationCountryCurrency(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT c.default_currency AS code
       FROM organisations o
       JOIN countries c ON c.id = o.country_id
       WHERE o.id = ? AND c.default_currency IS NOT NULL
       LIMIT 1`,
      [orgId],
    );
    return rows;
  },
};
