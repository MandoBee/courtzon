import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export const entitlementMembershipRepository = {
  async findPaymentMethodById(paymentId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT payment_method FROM payment_transactions WHERE id = ? LIMIT 1',
      [paymentId],
    );
    return rows;
  },
};
