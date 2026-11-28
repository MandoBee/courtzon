import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

/**
 * Complaint-only write statements that must execute on the caller's
 * transaction connection. The application service passes only business data;
 * it never builds or executes SQL itself.
 */
export const marketplaceComplaintWriteRepository = {
  /** Pessimistic lock used by the max-attempts concurrency guard. */
  async lockOrderItem(orderItemId: number, conn: mysql.PoolConnection): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id FROM order_items WHERE id = ? FOR UPDATE',
      [orderItemId],
    );
    return rows;
  },

  async setEntitlementIds(heldIds: number[], complaintId: number, conn: mysql.PoolConnection): Promise<void> {
    await conn.execute(
      'UPDATE marketplace_complaints SET entitlement_ids = ? WHERE id = ?',
      [JSON.stringify(heldIds), complaintId],
    );
  },

  async recordRefundSnapshot(
    refundAmount: number,
    refundRatio: number,
    complaintId: number,
    conn: mysql.PoolConnection,
  ): Promise<void> {
    await conn.execute(
      `UPDATE marketplace_complaints
       SET refund_amount = ?, refund_ratio = ?
       WHERE id = ? AND (refund_amount IS NULL OR refund_amount = ?)`,
      [refundAmount, refundRatio, complaintId, refundAmount],
    );
  },
};
