import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export const bookingAccountingRepository = {
  /** Authoritative booking economics snapshot — no recalculation in the repo. */
  async findBookingEconomics(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT id, organisation_id, series_id, total_amount, tax_amount, commission_amount,
              club_amount, coach_amount, payment_method
       FROM bookings WHERE id = ? LIMIT 1`,
      [bookingId],
    );
    return rows;
  },

  async findCoachEarnings(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT coach_earnings, org_earnings FROM coach_sessions WHERE booking_id = ? AND status IN ('completed','confirmed','in_progress') LIMIT 1`,
      [bookingId],
    );
    return rows;
  },

  async findRefundRecoverySnapshot(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT COALESCE(coach_settled_amount, 0) AS coach_settled,
              COALESCE(org_settled_amount, 0) AS org_settled,
              COALESCE(coach_recovered_amount, 0) AS coach_recovered,
              COALESCE(org_recovered_amount, 0) AS org_recovered
       FROM bookings WHERE id = ?`,
      [bookingId],
    );
    return rows;
  },
};
