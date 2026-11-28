import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export const coaValidationRepository = {
  async findActiveAccountNode(accountId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, parent_id FROM chart_of_accounts WHERE id = ? AND is_active = 1 LIMIT 1`,
      [accountId],
    );
    return rows;
  },

  async findActiveChild(accountId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 1 FROM chart_of_accounts WHERE parent_id = ? AND is_active = 1 LIMIT 1`,
      [accountId],
    );
    return rows;
  },

  async findActiveFlag(accountId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT is_active FROM chart_of_accounts WHERE id = ? LIMIT 1`,
      [accountId],
    );
    return rows;
  },

  async findActiveGlobalAccountByCode(code: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id FROM chart_of_accounts WHERE code = ? AND organisation_id IS NULL AND is_active = 1 LIMIT 1`,
      [code],
    );
    return rows;
  },
};
