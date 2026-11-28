import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import type { FinancialExecutor } from './financial-transaction.repository.js';

type RowData = RowDataPacket[];

export const entitlementTournamentRepository = {
  async findPaymentById(paymentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, amount, currency, payment_method, payment_status
       FROM payment_transactions WHERE id = ?`,
      [paymentId],
    );
    return rows;
  },

  async lockRegistration(conn: FinancialExecutor, registrationId: number): Promise<void> {
    await conn.execute<RowData>(
      'SELECT id FROM tournament_registrations WHERE id = ? FOR UPDATE',
      [registrationId],
    );
  },

  async findEntitlementBySource(conn: FinancialExecutor, registrationId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM financial_entitlements
       WHERE source_type = 'tournament' AND source_id = ? LIMIT 1`,
      [registrationId],
    );
    return rows;
  },
};
