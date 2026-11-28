import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Platform default-currency setting only; JSON parsing and EGP fallback stay in the geo application service. */
export const geoPlatformSettingsRepository = {
  async findDefaultCurrencyValue(): Promise<string | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT value FROM system_settings WHERE setting_key = 'platform.default_currency' LIMIT 1`,
    );
    return rows[0]?.value as string | undefined;
  },
};
