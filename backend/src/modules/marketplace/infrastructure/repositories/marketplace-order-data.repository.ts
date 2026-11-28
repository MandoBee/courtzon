import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

function resolve(conn?: Executor): Executor {
  return conn ?? getPool();
}

/** Order-scoped data access used by checkout and refund flows. */
export const marketplaceOrderDataRepository = {
  /** Active tax rate for a seller: organisation-specific first, then global. */
  async findActiveTaxRate(organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT rate, type FROM tax_rates
       WHERE is_active = 1 AND (organisation_id = ? OR organisation_id IS NULL)
       ORDER BY (organisation_id IS NOT NULL) DESC, id ASC
       LIMIT 1`,
      [organisationId],
    );
    return rows;
  },

  /** COD orders must remain unpaid after confirmation. */
  async resetCashOrderPaymentStatus(orderId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE orders SET payment_status = 'unpaid', paid_at = NULL WHERE id = ?",
      [orderId],
    );
  },

  /**
   * Final payment closure for a group refund. Accepts the caller's transaction
   * connection so the update commits atomically with the wallet credit.
   */
  async markPaymentTransactionRefunded(paymentTransactionId: number, conn?: Executor): Promise<void> {
    const db = resolve(conn);
    await db.execute(
      `UPDATE payment_transactions
       SET payment_status = 'refunded', updated_at = NOW()
       WHERE id = ? AND payment_status IN ('paid', 'refunded')`,
      [paymentTransactionId],
    );
  },
};
