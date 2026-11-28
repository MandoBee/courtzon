import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Active country ISO for a default currency; ISO normalisation and EGP fallback stay in the geo application service. */
export const geoCountryLookupRepository = {
  async findActiveIsoByDefaultCurrency(currencyCode: string): Promise<string | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT iso_code FROM countries WHERE default_currency = ? AND is_active = TRUE ORDER BY sort_order, id LIMIT 1`,
      [currencyCode.toUpperCase()],
    );
    return rows[0]?.iso_code as string | undefined;
  },
};
