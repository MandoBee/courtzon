import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Raw security-setting lookup only; parsing, fallbacks and caching stay in the application service. */
export const bruteForceSettingsRepository = {
  async findValueByKey(key: string): Promise<string | undefined> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT value FROM system_settings WHERE `key` = ? LIMIT 1', [key]
    );
    return rows[0]?.value as string | undefined;
  },
};
