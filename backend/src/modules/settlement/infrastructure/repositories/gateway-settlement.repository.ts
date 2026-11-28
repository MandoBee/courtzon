import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** A pooled connection or the pool itself — the pool is used only by the
 * payment-scoped dismantle that is called from refund flows which already own
 * a transaction; those callers pass their connection instead. */
export type SettlementSqlExecutor = mysql.Pool | mysql.PoolConnection;
export type SettlementConnection = mysql.PoolConnection;

function executor(conn?: SettlementSqlExecutor): SettlementSqlExecutor {
  return conn ?? getPool();
}

/**
 * Sole SQL owner for the gateway settlement lifecycle and its payment-scoped
 * dismantle. Business rules (eligibility, fee computation, currency guard,
 * idempotency, snapshots, error codes and event emission) stay in the
 * application service; this module owns statements, bind order and coercion.
 */
export const gatewaySettlementRepository = {
  acquireConnection(): Promise<mysql.PoolConnection> {
    return getPool().getConnection();
  },

  async findEligiblePaymentTransactions(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id, pt.reference_type, pt.reference_id, pt.order_id, pt.booking_id,
              pt.gateway_reference, pt.gateway_provider, pt.payment_method, pt.currency,
              pt.amount, pt.paid_at, pm.id AS payment_method_id,
              pm.processing_fee_pct, pm.processing_fee_fixed
       FROM payment_transactions pt
       LEFT JOIN payment_methods pm ON pm.slug = pt.payment_method
       WHERE pt.payment_status = 'paid'
         AND pt.payment_method IN ('card','online')
         AND pt.gateway_settlement_id IS NULL
         AND pt.paid_at IS NOT NULL
         AND pt.amount > 0
       ORDER BY pt.paid_at ASC, pt.id ASC`,
    );
    return rows;
  },

  async lockPaymentTransaction(id: number, conn: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT pt.id, pt.payment_status, pt.payment_method, pt.currency, pt.amount, pt.gateway_settlement_id,
              pm.id AS payment_method_id, pm.processing_fee_pct, pm.processing_fee_fixed
       FROM payment_transactions pt
       LEFT JOIN payment_methods pm ON pm.slug = pt.payment_method
       WHERE pt.id = ?
       FOR UPDATE`,
      [id],
    );
    return rows;
  },

  async findActiveLineForPayment(id: number, conn: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT gst.id, gst.gateway_settlement_id
       FROM gateway_settlement_transactions gst
       WHERE gst.active_payment_transaction_id = ?
       LIMIT 1`,
      [id],
    );
    return rows;
  },

  async insertSettlement(data: {
    batchCode: string;
    grossTotal: number;
    feeTotal: number;
    netTotal: number;
    currency: string;
    count: number;
    settledBy: number;
    notes: string | null;
  }, conn: SettlementSqlExecutor): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO gateway_settlements
         (batch_code, settlement_status, gross_amount, gateway_fee_amount, net_amount,
          currency, transaction_count, settled_by, settled_at, notes)
       VALUES (?, 'completed', ?, ?, ?, ?, ?, ?, NOW(), ?)`,
      [data.batchCode, data.grossTotal, data.feeTotal, data.netTotal, data.currency, data.count, data.settledBy, data.notes],
    );
    return result.insertId;
  },

  async insertSettlementLine(line: {
    settlementId: number;
    id: number;
    methodId: number | null;
    gross: number;
    feePct: number;
    feeFixed: number;
    fee: number;
    net: number;
    currency: string;
  }, conn: SettlementSqlExecutor): Promise<void> {
    await conn.execute<mysql.ResultSetHeader>(
      `INSERT INTO gateway_settlement_transactions
         (gateway_settlement_id, payment_transaction_id, active_payment_transaction_id, payment_method_id,
          gross_amount, gateway_fee_pct, gateway_fee_fixed, gateway_fee_amount,
          net_amount, currency)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [line.settlementId, line.id, line.id, line.methodId, line.gross, line.feePct, line.feeFixed, line.fee, line.net, line.currency],
    );
  },

  async markPaymentSettled(settlementId: number, paymentId: number, conn: SettlementSqlExecutor): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET gateway_settlement_id = ?, gateway_settled_at = NOW(), updated_at = NOW()
       WHERE id = ? AND gateway_settlement_id IS NULL`,
      [settlementId, paymentId],
    );
    return result.affectedRows;
  },

  async lockSettlementHeader(settlementId: number, conn: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, batch_code, settlement_status, gross_amount, gateway_fee_amount,
              net_amount, currency
       FROM gateway_settlements
       WHERE id = ?
       FOR UPDATE`,
      [settlementId],
    );
    return rows;
  },

  async lockActiveLines(settlementId: number, conn: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT gst.id AS line_id, gst.payment_transaction_id
       FROM gateway_settlement_transactions gst
       WHERE gst.gateway_settlement_id = ?
         AND gst.active_payment_transaction_id IS NOT NULL
       ORDER BY gst.id ASC
       FOR UPDATE`,
      [settlementId],
    );
    return rows;
  },

  async lockPaymentTransactionsByIds(ids: number[], conn: SettlementSqlExecutor): Promise<void> {
    const placeholders = ids.map(() => '?').join(',');
    await conn.execute<RowData>(
      `SELECT pt.id FROM payment_transactions pt WHERE pt.id IN (${placeholders}) FOR UPDATE`,
      ids,
    );
  },

  async restorePaymentLinkage(paymentTransactionId: number, settlementId: number, conn: SettlementSqlExecutor): Promise<number> {
    const [result] = await conn.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET gateway_settlement_id = NULL, gateway_settled_at = NULL, updated_at = NOW()
       WHERE id = ? AND gateway_settlement_id = ?`,
      [paymentTransactionId, settlementId],
    );
    return result.affectedRows;
  },

  async releaseActiveLine(lineId: number, conn: SettlementSqlExecutor): Promise<void> {
    await conn.execute<mysql.ResultSetHeader>(
      `UPDATE gateway_settlement_transactions
       SET active_payment_transaction_id = NULL
       WHERE id = ? AND active_payment_transaction_id IS NOT NULL`,
      [lineId],
    );
  },

  async markSettlementReversed(data: {
    settlementId: number;
    reversedBy: number;
    reason: string;
    reversalReference: string;
  }, conn: SettlementSqlExecutor): Promise<void> {
    await conn.execute<mysql.ResultSetHeader>(
      `UPDATE gateway_settlements
       SET settlement_status = 'reversed',
           reversed_at = NOW(),
           reversed_by = ?,
           reversal_reason = ?,
           reversal_reference = ?
       WHERE id = ?`,
      [data.reversedBy, data.reason, data.reversalReference, data.settlementId],
    );
  },

  async listSettlements(filters: { status?: string; limit: number; offset: number }): Promise<{ rows: RowData; total: number }> {
    const pool = getPool();
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (filters.status === 'completed' || filters.status === 'reversed') {
      where.push('gs.settlement_status = ?');
      params.push(filters.status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM gateway_settlements gs ${whereSql}`,
      params,
    );
    const total = Number((countRows as any[])[0]?.total || 0);
    const [rows] = await pool.query<RowData>(
      `SELECT gs.*,
              u.full_name AS settled_by_name,
              rb.full_name AS reversed_by_name,
              (SELECT COUNT(*) FROM gateway_settlement_transactions gst
                WHERE gst.gateway_settlement_id = gs.id
                  AND gst.active_payment_transaction_id IS NOT NULL) AS transaction_count,
              (SELECT COUNT(*) FROM gateway_settlement_transactions gst
                WHERE gst.gateway_settlement_id = gs.id) AS total_line_count,
              (SELECT COUNT(*) FROM gateway_settlement_transactions gst
                WHERE gst.gateway_settlement_id = gs.id
                  AND gst.active_payment_transaction_id IS NULL) AS released_line_count
       FROM gateway_settlements gs
       LEFT JOIN users u ON u.id = gs.settled_by
       LEFT JOIN users rb ON rb.id = gs.reversed_by
       ${whereSql}
       ORDER BY gs.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, filters.limit, filters.offset],
    );
    return { rows, total };
  },

  async findSettlementHeader(settlementId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gs.*, u.full_name AS settled_by_name, rb.full_name AS reversed_by_name
       FROM gateway_settlements gs
       LEFT JOIN users u ON u.id = gs.settled_by
       LEFT JOIN users rb ON rb.id = gs.reversed_by
       WHERE gs.id = ?`,
      [settlementId],
    );
    return rows;
  },

  async findSettlementLines(settlementId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gst.*, pt.reference_type, pt.reference_id, pt.order_id, pt.booking_id,
              pt.gateway_reference, pt.gateway_provider, pt.paid_at, pm.name AS payment_method_name
       FROM gateway_settlement_transactions gst
       LEFT JOIN payment_transactions pt ON pt.id = gst.payment_transaction_id
       LEFT JOIN payment_methods pm ON pm.id = gst.payment_method_id
       WHERE gst.gateway_settlement_id = ?
       ORDER BY gst.id ASC`,
      [settlementId],
    );
    return rows;
  },

  // ── Payment-scoped dismantle primitives (the G11.4 refund path) ──
  async lockPaymentForDismantle(paymentId: number, db?: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await executor(db).execute<RowData>(
      `SELECT id, gateway_settlement_id
       FROM payment_transactions WHERE id = ? FOR UPDATE`,
      [paymentId],
    );
    return rows;
  },

  async lockActiveLineForPayment(paymentId: number, db?: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await executor(db).execute<RowData>(
      `SELECT id, gateway_settlement_id, payment_transaction_id,
              gross_amount, gateway_fee_amount, net_amount
       FROM gateway_settlement_transactions
       WHERE active_payment_transaction_id = ?
       LIMIT 1
       FOR UPDATE`,
      [paymentId],
    );
    return rows;
  },

  async lockHeaderForDismantle(settlementId: number, db?: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await executor(db).execute<RowData>(
      `SELECT id, gross_amount, gateway_fee_amount, net_amount, transaction_count, settlement_status
       FROM gateway_settlements WHERE id = ? FOR UPDATE`,
      [settlementId],
    );
    return rows;
  },

  async releaseActiveLineForPayment(lineId: number, paymentId: number, db?: SettlementSqlExecutor): Promise<number> {
    const [result] = await executor(db).execute<mysql.ResultSetHeader>(
      `UPDATE gateway_settlement_transactions
       SET active_payment_transaction_id = NULL
       WHERE id = ? AND active_payment_transaction_id = ?`,
      [lineId, paymentId],
    );
    return result.affectedRows;
  },

  async decrementHeaderForDismantle(data: {
    settlementId: number;
    gross: number;
    fee: number;
    net: number;
  }, db?: SettlementSqlExecutor): Promise<void> {
    await executor(db).execute<mysql.ResultSetHeader>(
      `UPDATE gateway_settlements
       SET gross_amount = GREATEST(gross_amount - ?, 0),
           gateway_fee_amount = GREATEST(gateway_fee_amount - ?, 0),
           net_amount = GREATEST(net_amount - ?, 0),
           transaction_count = GREATEST(transaction_count - 1, 0)
       WHERE id = ?`,
      [data.gross, data.fee, data.net, data.settlementId],
    );
  },

  async readHeaderForDismantle(settlementId: number, db?: SettlementSqlExecutor): Promise<RowData> {
    const [rows] = await executor(db).execute<RowData>(
      'SELECT gross_amount, gateway_fee_amount, net_amount, transaction_count FROM gateway_settlements WHERE id = ?',
      [settlementId],
    );
    return rows;
  },

  async clearPaymentSettlementLinkage(paymentId: number, db?: SettlementSqlExecutor): Promise<number> {
    const [result] = await executor(db).execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET gateway_settlement_id = NULL, gateway_settled_at = NULL, updated_at = NOW()
       WHERE id = ? AND gateway_settlement_id IS NOT NULL`,
      [paymentId],
    );
    return result.affectedRows;
  },
};
