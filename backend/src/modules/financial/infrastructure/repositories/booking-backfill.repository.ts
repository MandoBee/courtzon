import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * Read-only persistence for the D-06 Booking #39 accounting backfill runner.
 *
 * This repository intentionally contains SELECT statements ONLY. The runner is
 * dry-run by default and must never write through this repository; the actual
 * accounting is produced exclusively by the official accounting engine
 * (`postBookingPaymentAccountingForBackfill`).
 *
 * SQL lives here (not in the application layer) to satisfy the CI architecture
 * rule that SQL is confined to repositories.
 */
export const bookingBackfillRepository = {
  async findBooking(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, organisation_id, payment_method, payment_status, booking_status,
              total_amount, club_amount, commission_amount, tax_amount, coach_amount, series_id
       FROM bookings WHERE id = ? LIMIT 1`,
      [bookingId],
    );
    return rows;
  },

  async findPaidPayment(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, currency, payment_status, amount, payment_method
       FROM payment_transactions
       WHERE (booking_id = ? OR (reference_type = 'booking' AND reference_id = ?))
         AND payment_status = 'paid'
       ORDER BY id DESC LIMIT 1`,
      [bookingId, bookingId],
    );
    return rows;
  },

  async findBookingLedgerRows(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT le.id, le.transaction_id, le.event_type, le.side, le.amount,
              le.organisation_id, le.period_id, le.chart_account_id,
              coa.code AS account_code, coa.name AS account_name,
              gl.id AS gl_id, gl.entry_date
       FROM ledger_entries le
       LEFT JOIN chart_of_accounts coa ON coa.id = le.chart_account_id
       LEFT JOIN general_ledger gl ON gl.ledger_entry_id = le.id
       WHERE le.source_type = 'booking' AND le.source_id = ?
       ORDER BY le.id`,
      [bookingId],
    );
    return rows;
  },

  async findMappings(eventTypes: string[], organisationId: number): Promise<RowData> {
    const pool = getPool();
    const placeholders = eventTypes.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowData>(
      `SELECT m.event_type, m.concept, m.organisation_id, m.account_id,
              a.code AS account_code, a.name AS account_name
       FROM accounting_event_mapping_lines m
       LEFT JOIN chart_of_accounts a ON a.id = m.account_id
       WHERE m.is_active = 1
         AND m.event_type IN (${placeholders})
         AND (m.organisation_id IS NULL OR m.organisation_id = ?)
       ORDER BY m.event_type, m.organisation_id, m.concept`,
      [...eventTypes, organisationId],
    );
    return rows;
  },

  async findGlobalAccountsByCode(codes: string[]): Promise<RowData> {
    const unique = [...new Set(codes)].filter(Boolean);
    if (unique.length === 0) return [];
    const pool = getPool();
    const placeholders = unique.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowData>(
      `SELECT id, code, name FROM chart_of_accounts
       WHERE organisation_id IS NULL AND code IN (${placeholders}) AND is_active = 1`,
      unique,
    );
    return rows;
  },

  async findOrgAccountsByCode(organisationId: number, codes: string[]): Promise<RowData> {
    const unique = [...new Set(codes)].filter(Boolean);
    if (unique.length === 0) return [];
    const pool = getPool();
    const placeholders = unique.map(() => '?').join(', ');
    const [rows] = await pool.execute<RowData>(
      `SELECT id, code, name FROM chart_of_accounts
       WHERE organisation_id = ? AND code IN (${placeholders})`,
      [organisationId, ...unique],
    );
    return rows;
  },

  async findSettlementLedgerRows(settlementId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT le.id, le.transaction_id, le.event_type, le.side, le.amount,
              le.organisation_id, le.period_id, le.chart_account_id,
              coa.code AS account_code, coa.name AS account_name,
              gl.id AS gl_id, gl.entry_date
       FROM ledger_entries le
       LEFT JOIN chart_of_accounts coa ON coa.id = le.chart_account_id
       LEFT JOIN general_ledger gl ON gl.ledger_entry_id = le.id
       WHERE le.source_type = 'settlement' AND le.source_id = ?
       ORDER BY le.id`,
      [settlementId],
    );
    return rows;
  },
};
