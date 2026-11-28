import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data operations for the financial presentation layer.
 *
 * The method owns its SQL and connection lifecycle; the controller keeps only
 * request parsing, response shaping and error semantics.
 */
export const ledgerPresentationRepository = {
  async getWalletSummary(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT COALESCE(SUM(balance), 0) AS total_balance, COUNT(*) AS total_wallets FROM user_wallets',
    );
    return rows;
  },
};
