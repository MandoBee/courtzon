import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

type Executor = mysql.Pool | mysql.PoolConnection;

function resolveExecutor(conn?: mysql.PoolConnection): Executor {
  return conn ?? getPool();
}

/**
 * Payment lifecycle writes extracted from the application service.
 *
 * Every method owns one explicit SQL statement and its bind order. Business
 * decisions (idempotency, status transitions, event emission, refund recovery,
 * error types and audit) stay in `payment.service.ts`. A caller-supplied
 * connection keeps the statement inside the existing transaction; without one,
 * the repository uses the pool exactly as the service did before extraction.
 */
export const paymentStatusRepository = {
  async cancelPending(id: number, status: string, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET payment_status = ?, cancelled_at = NOW(), updated_at = NOW()
       WHERE id = ? AND payment_status NOT IN ('paid', 'failed', 'cancelled', 'expired', 'refunded')`,
      [status, id],
    );
    return result;
  },

  async markOutcome(id: number, status: string, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET payment_status = ?, paid_at = IF(? = 'paid', NOW(), paid_at), updated_at = NOW()
       WHERE id = ? AND payment_status NOT IN ('paid', 'failed', 'cancelled', 'expired', 'refunded')`,
      [status, status, id],
    );
    return result;
  },

  async findOutcomeProjection(id: number, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT id, reference_type, reference_id, booking_id, order_id, user_id,
              amount, payment_method, currency
       FROM payment_transactions WHERE id = ? LIMIT 1`,
      [id],
    );
    return rows as RowData;
  },

  async markWalletRefunded(id: number, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET payment_status = 'refunded', updated_at = NOW()
       WHERE id = ? AND payment_status = 'paid'`,
      [id],
    );
    return result;
  },

  async writeRefundIntent(id: number, gatewayResponse: string, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    await db.execute(
      `UPDATE payment_transactions
       SET gateway_response = ?, updated_at = NOW()
       WHERE id = ? AND payment_status = 'paid'`,
      [gatewayResponse, id],
    );
  },

  async markAllocationRefunded(allocationId: number, refundedAmount: number, status: string, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    await db.execute(
      `UPDATE payment_allocations
       SET refunded_amount = ?, status = ?, updated_at = NOW()
       WHERE id = ?`,
      [refundedAmount, status, allocationId],
    );
  },

  async markRefundedById(id: number, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions SET payment_status = 'refunded', updated_at = NOW(), cancelled_at = COALESCE(cancelled_at, NOW())
       WHERE id = ? AND payment_status = 'paid'`,
      [id],
    );
    return result;
  },

  async finalizeRefund(id: number, gatewayResponse: string, conn: mysql.PoolConnection) {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET payment_status = 'refunded', gateway_response = ?, updated_at = NOW()
       WHERE id = ? AND payment_status = 'paid'`,
      [gatewayResponse, id],
    );
    return result;
  },

  /**
   * B38-F1-01 — conditional expiry transition.
   *
   * Returns the number of rows actually transitioned by the conditional UPDATE.
   * `0` means the payment was already final (e.g. a concurrent webhook marked it
   * paid), so the caller MUST NOT emit an expiry event or count an expiry.
   */
  async expireConfirmed(id: number, conn: mysql.PoolConnection): Promise<number> {
    const db = resolveExecutor(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions SET payment_status = 'expired', expired_at = NOW(), updated_at = NOW() WHERE id = ? AND payment_status NOT IN ('paid', 'failed', 'cancelled', 'expired', 'refunded')`,
      [id],
    );
    return result.affectedRows;
  },
};
