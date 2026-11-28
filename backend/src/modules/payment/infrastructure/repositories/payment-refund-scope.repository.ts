import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * Canonical source lookups for payment refund scope resolution.
 *
 * Owns the SQL only. Source-type interpretation, fail-closed validation,
 * organisation de-duplication and entitlement composition remain in
 * `payment-refund-scope.ts`.
 */
export const paymentRefundScopeRepository = {
  async findBookingById(id: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, organisation_id FROM bookings WHERE id = ? LIMIT 1',
      [id],
    );
    return rows as RowData;
  },

  async findBookingsBySeriesId(seriesId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, organisation_id FROM bookings WHERE series_id = ? ORDER BY id',
      [seriesId],
    );
    return rows as RowData;
  },

  async findOrderItemsByOrderId(orderId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT oi.id AS item_id, oi.seller_id AS organisation_id
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE o.id = ?
           OR (
             o.checkout_group_id IS NOT NULL
             AND o.checkout_group_id = (SELECT checkout_group_id FROM orders WHERE id = ?)
           )
        ORDER BY oi.id`,
      [orderId, orderId],
    );
    return rows as RowData;
  },

  async findAcademyProgramOrganisation(enrollmentId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT p.organisation_id
         FROM academy_enrollments e
         JOIN academy_programs p ON p.id = e.program_id
        WHERE e.id = ?
        LIMIT 1`,
      [enrollmentId],
    );
    return rows as RowData;
  },

  async findTournamentOrganisation(registrationId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT t.organisation_id
         FROM tournament_registrations r
         JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.id = ?
        LIMIT 1`,
      [registrationId],
    );
    return rows as RowData;
  },

  async findMembershipSubscription(subscriptionId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, organisation_id FROM membership_subscriptions WHERE id = ? LIMIT 1',
      [subscriptionId],
    );
    return rows as RowData;
  },

  async findMembershipInstallmentsByPayment(paymentId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM membership_installments WHERE payment_transaction_id = ? ORDER BY id',
      [paymentId],
    );
    return rows as RowData;
  },
};
