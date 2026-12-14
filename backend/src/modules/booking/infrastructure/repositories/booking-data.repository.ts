import type mysql from 'mysql2/promise';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { getPool } from '../../../../database/mysql.js';
import { withTransaction, runProvidedTransaction } from '../../../../database/database.transaction.js';

type RowData = RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/**
 * Booking business-data repository.
 *
 * Owns the raw SQL and connection/transaction plumbing that used to live in the
 * booking application services. The application layer keeps the business
 * decisions, event publication and compensation ordering; this repository only
 * executes the exact same statements against the same executor (pool or
 * supplied transaction connection) with the same bind order and coercion.
 */
export class BookingDataRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  private resolve(conn?: mysql.PoolConnection): Executor {
    return conn ?? this.pool;
  }

  // ── Connection / transaction lifecycle ───────────────────────────────────

  getConnection(): Promise<mysql.PoolConnection> {
    return this.pool.getConnection();
  }

  async beginTransaction(conn: mysql.PoolConnection): Promise<void> {
    await conn.beginTransaction();
  }

  async commit(conn: mysql.PoolConnection): Promise<void> {
    await conn.commit();
  }

  async rollback(conn: mysql.PoolConnection): Promise<void> {
    await conn.rollback();
  }

  release(conn: mysql.PoolConnection): void {
    conn.release();
  }

  withTransaction<T>(callback: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
    return withTransaction(callback);
  }

  runProvidedTransaction<T>(conn: mysql.PoolConnection, callback: () => Promise<T>): Promise<T> {
    return runProvidedTransaction(conn, callback);
  }

  // ── Branch / user lookups ─────────────────────────────────────────────────

  /**
   * B38-F1-05 — serialization parent for the booking-prepare reservation.
   *
   * Locking an EXISTING row makes two different-key prepare requests for the same
   * court run the cross-key guard + reservation one at a time (the guard read
   * inside the same transaction is a current read and sees the winner's row).
   * Returns false when the resource row is missing so the caller can fail closed
   * instead of proceeding unserialized. Never held during provider I/O.
   */
  async lockResourceRow(conn: mysql.PoolConnection, resourceId: number): Promise<boolean> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id FROM resources WHERE id = ? FOR UPDATE',
      [resourceId],
    );
    return rows.length > 0;
  }

  async findBranchDetails(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id, organisation_id, timezone, opening_time, closing_time FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  async findBranchTimezone(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT timezone FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  async findBranchOrganisationTimezone(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id, organisation_id, timezone FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  async findBranchOrganisationId(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT organisation_id FROM branches WHERE id = ?', [branchId],
    );
    return rows;
  }

  async findBranchResourceDetails(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id, timezone, name FROM branches WHERE id = ?`, [branchId],
    );
    return rows;
  }

  async findGatewayCustomer(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT full_name, email, full_phone FROM users WHERE id = ?', [userId],
    );
    return rows;
  }

  async findSeriesPaymentUser(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT full_name, email, full_phone FROM users WHERE id = ? LIMIT 1',
      [userId],
    );
    return rows;
  }

  async findActivePlayerById(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id FROM users WHERE id = ? AND deleted_at IS NULL', [userId],
    );
    return rows;
  }

  async findResourceSportId(resourceId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT sport_id FROM resources WHERE id = ?', [resourceId],
    );
    return rows;
  }

  async findUserName(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT full_name FROM users WHERE id = ?', [userId],
    );
    return rows;
  }

  // ── Booking footprint writes ─────────────────────────────────────────────

  async insertBookingSlots(
    conn: mysql.PoolConnection,
    bookingId: number,
    resourceId: number,
    date: string,
    slots: { start: string; end: string }[],
  ): Promise<void> {
    const db = this.resolve(conn);
    for (const slot of slots) {
      await db.execute(
        `INSERT INTO booking_slots (booking_id, resource_id, booking_date, slot_start, slot_end, is_available)
         VALUES (?, ?, ?, ?, ?, FALSE)`,
        [bookingId, resourceId, date, slot.start, slot.end],
      );
    }
  }

  async insertBookingParticipants(
    conn: mysql.PoolConnection,
    bookingId: number,
    phones: Array<string | null | undefined>,
  ): Promise<void> {
    const db = this.resolve(conn);
    for (const phone of phones) {
      await db.execute(
        `INSERT INTO booking_participants (booking_id, full_name, email, phone)
         VALUES (?, ?, ?, ?)`,
        [bookingId, null, null, phone || null],
      );
    }
  }

  // ── Cash / COD operational history ───────────────────────────────────────

  async insertCodBookingPayment(
    conn: mysql.PoolConnection,
    bookingId: number,
    amount: number,
  ): Promise<ResultSetHeader> {
    const db = this.resolve(conn);
    const [result] = await db.execute<ResultSetHeader>(
      `INSERT INTO transactions (type, source_type, source_id, currency_id, total_amount, status)
       VALUES ('booking_payment', 'booking', ?, 2, ?, 'completed')`,
      [bookingId, amount],
    );
    return result;
  }

  async insertCodBookingPaymentEntries(
    conn: mysql.PoolConnection,
    txnId: number,
    userId: number,
    amount: number,
    branchId: number,
    organisationId: number,
    bookingId: number,
  ): Promise<void> {
    const db = this.resolve(conn);
    await db.execute(
      `INSERT INTO transaction_entries (transaction_id, side, entity_type, entity_id, amount, currency_id, branch_id, organisation_id, description)
       VALUES (?, 'debit', 'user_wallet', ?, ?, 2, ?, ?, ?),
               (?, 'credit', 'branch', ?, ?, 2, ?, ?, ?)`,
      [txnId, userId, amount, branchId, organisationId, `COD booking #${bookingId}`,
       txnId, branchId, amount, branchId, organisationId, `COD booking #${bookingId}`],
    );
  }

  async insertCODTransaction(
    bookingId: number,
    currencyId: number,
    amount: number,
    type: string,
  ): Promise<ResultSetHeader> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO transactions (type, source_type, source_id, currency_id, total_amount, status)
       VALUES (?, 'booking', ?, ?, ?, 'completed')`,
      [type, bookingId, currencyId, amount],
    );
    return result;
  }

  async insertCODDoubleEntryLines(
    txnId: number,
    walletSide: string,
    counterSide: string,
    walletId: number,
    amount: number,
    currencyId: number,
    branchId: number,
    organisationId: number,
    description: string,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO transaction_entries (transaction_id, side, entity_type, entity_id, amount, currency_id, branch_id, organisation_id, description)
       VALUES (?, ?, 'user_wallet', ?, ?, ?, ?, ?, ?),
              (?, ?, 'platform_account', 1, ?, ?, ?, ?, ?)`,
      [
        txnId, walletSide, walletId, amount, currencyId, branchId, organisationId, description,
        txnId, counterSide, amount, currencyId, branchId, organisationId, description,
      ],
    );
  }

  // ── Prepare → booking payment linkage ────────────────────────────────────

  async linkPreparePaymentByCachedId(bookingId: number, paymentId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `UPDATE payment_transactions SET booking_id = ?, reference_id = ?, reference_type = 'booking'
       WHERE id = ? AND reference_type = 'booking_prepare' AND booking_id IS NULL`,
      [bookingId, bookingId, paymentId],
    );
    return rows;
  }

  async findPaymentStatusById(paymentId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id, payment_status FROM payment_transactions WHERE id = ? LIMIT 1`,
      [paymentId],
    );
    return rows;
  }

  async linkPreparePaymentByUser(bookingId: number, userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `UPDATE payment_transactions SET booking_id = ?, reference_id = ?, reference_type = 'booking'
       WHERE user_id = ? AND reference_type = 'booking_prepare' AND booking_id IS NULL
       ORDER BY id DESC LIMIT 1`,
      [bookingId, bookingId, userId],
    );
    return rows;
  }

  async findPaymentStatusByBookingId(bookingId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id, payment_status FROM payment_transactions WHERE booking_id = ? AND reference_type = 'booking' LIMIT 1`,
      [bookingId],
    );
    return rows;
  }

  async findPaidPaymentIdByBooking(bookingId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id FROM payment_transactions WHERE booking_id = ? AND reference_type = 'booking' AND payment_status = 'paid' ORDER BY id DESC LIMIT 1`,
      [bookingId],
    );
    return rows;
  }

  // ── Cancellation policy ───────────────────────────────────────────────────

  async hasWalletDebitForBooking(bookingId: number): Promise<boolean> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT 1 FROM wallet_transactions
       WHERE reference_type = 'booking' AND reference_id = ? AND direction = 'debit' LIMIT 1`,
      [bookingId],
    );
    return rows.length > 0;
  }

  async findCancellationPolicyLevel(organisationId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT cancellation_policy_level FROM organisations WHERE id = ?`,
      [organisationId],
    );
    return rows;
  }

  async findMaxCancellationWindow(policyColumn: string, policyId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT MAX(cancellation_window_minutes) as max_window
       FROM cancellation_policies
       WHERE ${policyColumn} = ? AND is_active = 1`,
      [policyId],
    );
    return rows;
  }

  async findOrgCancellationConfig(organisationId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT cancellation_policy_level, cancellation_before_hours,
              cancellation_fee_percentage, cancellation_fee_fixed
       FROM organisations WHERE id = ?`,
      [organisationId],
    );
    return rows;
  }

  async findCancellationPolicies(policyColumn: string, policyId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT cancellation_window_minutes, refund_percent
       FROM cancellation_policies
       WHERE ${policyColumn} = ? AND is_active = 1
       ORDER BY cancellation_window_minutes DESC`,
      [policyId],
    );
    return rows;
  }

  // ── Refund / settlement reads and writes ─────────────────────────────────

  async findBookingRefundAmount(conn: mysql.PoolConnection | undefined, bookingId: number): Promise<RowData> {
    const db = this.resolve(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT COALESCE(refunded_amount, 0) AS refunded_amount FROM bookings WHERE id = ?${conn ? ' FOR UPDATE' : ''}`,
      [bookingId],
    );
    return rows;
  }

  async incrementBookingRefundedAmount(
    conn: mysql.PoolConnection | undefined,
    amount: number,
    bookingId: number,
  ): Promise<void> {
    const db = this.resolve(conn);
    await db.execute(
      `UPDATE bookings SET refunded_amount = refunded_amount + ? WHERE id = ?`,
      [amount, bookingId],
    );
  }

  async sumCapturedPaymentsForBooking(bookingId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT COALESCE(SUM(amount), 0) AS paid
       FROM payment_transactions
       WHERE booking_id = ? AND payment_status IN ('paid', 'refunded')`,
      [bookingId],
    );
    return rows;
  }

  /**
   * Round 2.10M — read-only classification aid for automated saga compensation.
   *
   * Returns the DISTINCT payment methods of the booking's CAPTURED payments,
   * using the same "captured" definition as sumCapturedPaymentsForBooking
   * (paid/refunded). It lets the compensation path detect a booking whose
   * stored payment_method says wallet/cash while the money was actually
   * collected through a gateway — such a case must never be compensated
   * locally while automated Paymob outbound is disabled.
   */
  async findCapturedPaymentMethodsForBooking(bookingId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT payment_method
       FROM payment_transactions
       WHERE booking_id = ? AND payment_status IN ('paid', 'refunded')`,
      [bookingId],
    );
    return rows;
  }

  async findBookingForRefundUpdate(conn: mysql.PoolConnection, bookingId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, refunded_amount, total_amount, tax_amount, payment_method, payment_status, user_id, organisation_id, branch_id
       FROM bookings WHERE id = ? FOR UPDATE`,
      [bookingId],
    );
    return rows;
  }

  async findLatestPaymentTransactionId(conn: mysql.PoolConnection, bookingId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT id FROM payment_transactions WHERE booking_id = ? ORDER BY id DESC LIMIT 1`,
      [bookingId],
    );
    return rows;
  }

  // ── Recurring series persistence reads ───────────────────────────────────

  async findSeriesOccurrenceId(
    conn: mysql.PoolConnection,
    seriesId: number,
    date: string,
    startTime: string,
  ): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      'SELECT id FROM bookings WHERE series_id = ? AND booking_date = ? AND start_time = ? LIMIT 1',
      [seriesId, date, startTime],
    );
    return rows;
  }

  /**
   * Recurring series cash payment stamps the ELIGIBLE occurrences in one
   * unparameterised IN-list, exactly as before: the caller builds the trusted
   * numeric id list server-side and the bind array stays empty.
   */
  async markOccurrencePaymentMethodsCash(ids: number[]): Promise<void> {
    await this.pool.execute(
      `UPDATE bookings SET payment_method = 'cash' WHERE id IN (${ids.join(',')})`,
      [],
    );
  }
}

export const bookingDataRepository = new BookingDataRepository();
