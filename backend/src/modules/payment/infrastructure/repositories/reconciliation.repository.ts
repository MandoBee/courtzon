import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface ReconciliationQueryOptions {
  dateFrom?: string;
  dateTo?: string;
  limit?: number | string;
}

function dateSuffix(pool: mysql.Pool, options: ReconciliationQueryOptions): { dateFilter: string; dateFilter2: string } {
  return {
    dateFilter: options.dateFrom ? `AND pt.created_at >= ${pool.escape(options.dateFrom)}` : '',
    dateFilter2: options.dateTo ? `AND pt.created_at <= ${pool.escape(options.dateTo)}` : '',
  };
}

function limitSuffix(options: ReconciliationQueryOptions): string {
  return options.limit ? `LIMIT ${options.limit}` : '';
}

/**
 * Read-only reconciliation queries. The service keeps every classification,
 * severity, counter, report-only guard and auto-fix decision; this repository
 * only owns SQL, bind parameters and date/limit composition.
 */
export const reconciliationRepository = {
  async findPendingPayments(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const { dateFilter, dateFilter2 } = dateSuffix(pool, options);
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.*
       FROM payment_transactions pt
       WHERE pt.payment_status IN ('created', 'pending', 'processing')
       AND pt.gateway_provider != 'wallet'
       AND pt.gateway_reference != ''
       AND pt.created_at > NOW() - INTERVAL 7 DAY
       ${dateFilter} ${dateFilter2}
       ${limit}`
    );
    return rows as RowData;
  },

  async findPaidNotConfirmedBookings(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const { dateFilter, dateFilter2 } = dateSuffix(pool, options);
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.*, b.booking_status, b.id as booking_id
       FROM payment_transactions pt
       JOIN bookings b ON b.id = pt.reference_id AND pt.reference_type = 'booking'
       WHERE pt.payment_status = 'paid'
       AND b.booking_status NOT IN ('confirmed', 'completed', 'checked_in')
       AND pt.created_at > NOW() - INTERVAL 7 DAY
       ${dateFilter} ${dateFilter2}
       ${limit}`
    );
    return rows as RowData;
  },

  async findWalletDeductions(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const { dateFilter, dateFilter2 } = dateSuffix(pool, options);
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT wt.*, pt.payment_status
       FROM wallet_transactions wt
       LEFT JOIN payment_transactions pt ON pt.id = wt.reference_id
       WHERE wt.transaction_type = 'payment'
       AND (pt.payment_status IS NULL OR pt.payment_status NOT IN ('paid', 'refunded'))
       AND wt.created_at > NOW() - INTERVAL 7 DAY
       ${dateFilter} ${dateFilter2}
       ${limit}`
    );
    return rows as RowData;
  },

  async findOrphanPayments(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const { dateFilter, dateFilter2 } = dateSuffix(pool, options);
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.*
       FROM payment_transactions pt
       WHERE pt.payment_status = 'paid'
       AND pt.reference_type IS NULL
       AND pt.reference_id IS NULL
       AND pt.created_at > NOW() - INTERVAL 7 DAY
       ${dateFilter} ${dateFilter2}
       ${limit}`
    );
    return rows as RowData;
  },

  async findBookingsWithoutPayment(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const { dateFilter, dateFilter2 } = dateSuffix(pool, options);
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT b.*, pt.payment_status
       FROM bookings b
       LEFT JOIN payment_transactions pt ON pt.reference_id = b.id AND pt.reference_type = 'booking'
       WHERE b.booking_status = 'confirmed'
       AND (pt.payment_status IS NULL OR pt.payment_status NOT IN ('paid', 'refunded'))
       AND b.created_at > NOW() - INTERVAL 7 DAY
       AND (
         b.series_id IS NULL
         OR NOT (
           EXISTS (
             SELECT 1 FROM payment_transactions pt_series
             WHERE pt_series.reference_type = 'booking_series'
               AND pt_series.reference_id = b.series_id
               AND pt_series.payment_status = 'paid'
           )
           OR EXISTS (
             SELECT 1 FROM bookings b2
             WHERE b2.series_id = b.series_id
               AND b2.booking_status = 'confirmed'
               AND b2.payment_status = 'paid'
           )
         )
       )
       ${dateFilter} ${dateFilter2}
       ${limit}`
    );
    return rows as RowData;
  },

  async findTournamentRegistrationsPaidWithoutPayment(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT tr.id AS registration_id, tr.tournament_id, tr.payment_status
       FROM tournament_registrations tr
       WHERE tr.payment_status = 'paid'
         AND NOT EXISTS (
           SELECT 1 FROM payment_transactions pt
           WHERE pt.reference_type = 'tournament'
             AND pt.reference_id = tr.id
             AND pt.payment_status IN ('paid', 'refunded')
         )
       ORDER BY tr.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findTournamentPaymentsWithoutPaidRegistration(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, tr.payment_status
       FROM payment_transactions pt
       LEFT JOIN tournament_registrations tr ON tr.id = pt.reference_id
       WHERE pt.reference_type = 'tournament'
         AND pt.payment_status = 'paid'
         AND (tr.id IS NULL OR tr.payment_status <> 'paid')
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findRefundedTournamentPaymentsStillPaid(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, tr.payment_status
       FROM payment_transactions pt
       JOIN tournament_registrations tr ON tr.id = pt.reference_id
       WHERE pt.reference_type = 'tournament'
         AND pt.payment_status = 'refunded'
         AND tr.payment_status = 'paid'
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findSettledTournamentPaymentsMissingHistory(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, pt.gateway_settlement_id
       FROM payment_transactions pt
       WHERE pt.reference_type = 'tournament'
         AND pt.gateway_settlement_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM gateway_settlement_transactions gst
           WHERE gst.payment_transaction_id = pt.id
         )
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findTournamentRefundBankClearing(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, pt.amount,
              COALESCE(SUM(CASE WHEN c.code = '1100' THEN gl.credit - gl.debit ELSE 0 END), 0) AS clearing_net,
              COALESCE(SUM(CASE WHEN c.code = '1120' THEN gl.debit - gl.credit ELSE 0 END), 0) AS bank_debit
       FROM payment_transactions pt
       JOIN ledger_entries le
         ON le.source_type = 'tournament'
        AND le.source_id = pt.id
        AND le.event_type = 'tournament_registration_card_refund_settled'
       JOIN general_ledger gl ON gl.ledger_entry_id = le.id
       JOIN chart_of_accounts c ON c.id = gl.account_id
       WHERE pt.reference_type = 'tournament'
       GROUP BY pt.id, pt.reference_id, pt.amount
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findTournamentSettlementLineMismatches(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.reference_id AS registration_id, pt.gateway_settlement_id,
              gst.id AS line_id, gst.gateway_settlement_id AS line_settlement_id,
              gst.active_payment_transaction_id
       FROM payment_transactions pt
       JOIN gateway_settlement_transactions gst ON gst.payment_transaction_id = pt.id
       WHERE pt.reference_type = 'tournament'
         AND pt.gateway_settlement_id IS NOT NULL
         AND (gst.gateway_settlement_id <> pt.gateway_settlement_id
              OR gst.active_payment_transaction_id IS NULL)
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findSettledMarketplacePaymentsMissingHistory(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.order_id, pt.gateway_settlement_id
       FROM payment_transactions pt
       WHERE pt.reference_type = 'order'
         AND pt.gateway_settlement_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM gateway_settlement_transactions gst
           WHERE gst.payment_transaction_id = pt.id
         )
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findSettledMarketplaceRefundsMissingVariant(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.order_id, pt.amount
       FROM payment_transactions pt
       WHERE pt.reference_type = 'order'
         AND pt.payment_status = 'refunded'
         AND EXISTS (
           SELECT 1 FROM gateway_settlement_transactions gst
           JOIN gateway_settlements gs ON gs.id = gst.gateway_settlement_id
           WHERE gst.payment_transaction_id = pt.id
             AND gs.settlement_status = 'completed'
         )
         AND NOT EXISTS (
           SELECT 1 FROM ledger_entries le
           WHERE le.source_type = 'marketplace' AND le.source_id = pt.order_id
             AND le.event_type = 'marketplace_merchant_refund_settled'
         )
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async findMarketplaceRefundBankClearing(options: ReconciliationQueryOptions) {
    const pool = getPool();
    const limit = limitSuffix(options);
    const [rows] = await pool.execute<RowData>(
      `SELECT pt.id AS payment_id, pt.order_id, pt.amount,
              COALESCE(SUM(CASE WHEN c.code = '1100' THEN gl.credit - gl.debit ELSE 0 END), 0) AS clearing_net,
              COALESCE(SUM(CASE WHEN c.code = '1120' THEN gl.credit - gl.debit ELSE 0 END), 0) AS bank_credit
       FROM payment_transactions pt
       JOIN ledger_entries le
         ON le.source_type = 'marketplace'
        AND le.source_id = pt.order_id
        AND le.event_type = 'marketplace_merchant_refund_settled'
       JOIN general_ledger gl ON gl.ledger_entry_id = le.id
       JOIN chart_of_accounts c ON c.id = gl.account_id
       WHERE pt.reference_type = 'order'
       GROUP BY pt.id, pt.order_id, pt.amount
       ORDER BY pt.id DESC ${limit}`,
    );
    return rows as RowData;
  },

  async getHistory(limit: number) {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT * FROM audit_logs
       WHERE action = 'RECONCILIATION.RUN'
       ORDER BY created_at DESC
       LIMIT ?`,
      [limit]
    );
    return rows as RowData;
  },
};
