import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Sole SQL owner for the READ-ONLY G11.4 gateway settlement reconciliation.
 * The service performs every comparison, severity assignment and issue shaping;
 * this repository only executes the nine fixed SELECTs. `limit` is validated by
 * the caller (Math.max/Math.floor) and inlined because MySQL prepared statements
 * reject a parameterised LIMIT. */
export const gatewaySettlementReconciliationRepository = {
  async findHeaderTotalsVsActiveLines(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gs.id, gs.batch_code, gs.gross_amount, gs.gateway_fee_amount, gs.net_amount,
              COALESCE(agg.active_gross, 0) AS active_gross,
              COALESCE(agg.active_fee, 0)   AS active_fee,
              COALESCE(agg.active_net, 0)   AS active_net
       FROM gateway_settlements gs
       LEFT JOIN (
         SELECT gateway_settlement_id,
                SUM(gross_amount)       AS active_gross,
                SUM(gateway_fee_amount) AS active_fee,
                SUM(net_amount)         AS active_net
         FROM gateway_settlement_transactions
         WHERE active_payment_transaction_id IS NOT NULL
         GROUP BY gateway_settlement_id
       ) agg ON agg.gateway_settlement_id = gs.id
       WHERE gs.settlement_status = 'completed'
       ORDER BY gs.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findTransactionCountVsActiveLines(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gs.id, gs.batch_code, gs.transaction_count,
              (SELECT COUNT(*) FROM gateway_settlement_transactions gst
                WHERE gst.gateway_settlement_id = gs.id
                  AND gst.active_payment_transaction_id IS NOT NULL) AS active_lines
       FROM gateway_settlements gs
       WHERE gs.settlement_status = 'completed'
       ORDER BY gs.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findActiveLineOwnership(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, gateway_settlement_id, payment_transaction_id, active_payment_transaction_id
       FROM gateway_settlement_transactions
       WHERE active_payment_transaction_id IS NOT NULL
         AND active_payment_transaction_id <> payment_transaction_id
       ORDER BY id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findPaymentLinkageGaps(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.payment_status, pt.gateway_settlement_id, pt.gateway_settled_at
       FROM payment_transactions pt
       WHERE pt.gateway_settlement_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM gateway_settlement_transactions gst
           WHERE gst.payment_transaction_id = pt.id
             AND gst.gateway_settlement_id = pt.gateway_settlement_id
             AND gst.active_payment_transaction_id IS NOT NULL
         )
       ORDER BY pt.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findRefundedPaymentsStillActive(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gst.id AS line_id, gst.gateway_settlement_id, gst.payment_transaction_id, pt.payment_status
       FROM gateway_settlement_transactions gst
       JOIN payment_transactions pt ON pt.id = gst.payment_transaction_id
       WHERE gst.active_payment_transaction_id IS NOT NULL
         AND pt.payment_status = 'refunded'
       ORDER BY gst.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findLinePaymentSettlementMismatches(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT gst.id AS line_id, gst.gateway_settlement_id, gst.payment_transaction_id,
              pt.gateway_settlement_id AS payment_settlement_id, pt.payment_status
       FROM gateway_settlement_transactions gst
       JOIN payment_transactions pt ON pt.id = gst.payment_transaction_id
       WHERE gst.active_payment_transaction_id IS NOT NULL
         AND (pt.gateway_settlement_id IS NULL OR pt.gateway_settlement_id <> gst.gateway_settlement_id)
       ORDER BY gst.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findRefundedTournamentPaymentsStillSettled(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, pt.gateway_settlement_id, pt.gateway_settled_at
       FROM payment_transactions pt
       WHERE pt.reference_type = 'tournament'
         AND pt.payment_status = 'refunded'
         AND pt.gateway_settlement_id IS NOT NULL
       ORDER BY pt.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findTournamentPaymentsUnsettledAfterDrawLock(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, pt.amount, pt.currency, pt.gateway_reference
       FROM payment_transactions pt
       WHERE pt.reference_type = 'tournament'
         AND pt.payment_status = 'paid'
         AND pt.payment_method IN ('card', 'online')
         AND pt.gateway_settlement_id IS NULL
         AND EXISTS (
           SELECT 1
           FROM tournament_registrations tr
           JOIN tournament_draws d ON d.tournament_id = tr.tournament_id AND d.is_current = 1
           WHERE tr.id = pt.reference_id AND d.status = 'locked'
         )
       ORDER BY pt.id DESC
       LIMIT ${limit}`,
    );
    return rows;
  },

  async findDuplicateActiveOwnership(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT active_payment_transaction_id AS payment_id, COUNT(*) AS line_count,
              GROUP_CONCAT(id ORDER BY id) AS line_ids,
              GROUP_CONCAT(gateway_settlement_id ORDER BY id) AS settlement_ids
       FROM gateway_settlement_transactions
       WHERE active_payment_transaction_id IS NOT NULL
       GROUP BY active_payment_transaction_id
       HAVING COUNT(*) > 1
       ORDER BY line_count DESC
       LIMIT ${limit}`,
    );
    return rows;
  },
};
