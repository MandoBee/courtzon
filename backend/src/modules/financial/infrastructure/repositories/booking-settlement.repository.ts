import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';
import type { FinancialExecutor } from './financial-transaction.repository.js';

type RowData = RowDataPacket[];

export interface BookingSettlementRecord {
  bookingId: number;
  organisationId: number | null;
  amount: number;
  batchReference: string;
  createdBy: number;
  createdAt: string;
}

export const bookingSettlementRepository = {
  async findEconomics(bookingId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT b.id, b.organisation_id, b.booking_status, b.payment_status, b.booking_date, b.start_time,
              b.booking_type, b.payment_method, b.coach_amount, b.club_amount, b.refunded_amount,
              b.total_amount, b.tax_amount,
              b.coach_settled_amount, b.org_settled_amount,
              b.coach_recovered_amount, b.org_recovered_amount,
              b.coach_recovery_collected, b.org_recovery_collected,
              o.name AS org_name
       FROM bookings b LEFT JOIN organisations o ON o.id = b.organisation_id
       WHERE b.id = ?`,
      [bookingId],
    );
    return rows;
  },

  async listAvailableEntitlementLines(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const conditions: string[] = [
      `fe.source_type = 'booking'`,
      `fe.status = 'AVAILABLE'`,
      `fe.settlement_id IS NULL`,
      `b.booking_status IN ('completed', 'checked_in')`,
      `b.payment_status IN ('paid', 'partially_refunded')`,
    ];
    const params: any[] = [];
    if (organisationId != null) { conditions.push('fe.organisation_id = ?'); params.push(organisationId); }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const from = `FROM financial_entitlements fe JOIN bookings b ON b.id = fe.source_id`;
    const [rows] = await pool.execute<RowData>(
      `SELECT fe.entitlement_type, fe.amount, fe.collector, fe.organisation_id ${from} ${where}`,
      params,
    );
    return rows;
  },

  async countAvailableSources(organisationId: number | null): Promise<RowData> {
    const pool = getPool();
    const conditions: string[] = [
      `fe.source_type = 'booking'`,
      `fe.status = 'AVAILABLE'`,
      `fe.settlement_id IS NULL`,
      `b.booking_status IN ('completed', 'checked_in')`,
      `b.payment_status IN ('paid', 'partially_refunded')`,
    ];
    const params: any[] = [];
    if (organisationId != null) { conditions.push('fe.organisation_id = ?'); params.push(organisationId); }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const from = `FROM financial_entitlements fe JOIN bookings b ON b.id = fe.source_id`;
    const [rows] = await pool.execute<RowData>(
      `SELECT COUNT(DISTINCT fe.source_id) AS cnt ${from} ${where}`,
      params,
    );
    return rows;
  },

  async listAvailableSourceIds(organisationId: number | null, limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const conditions: string[] = [
      `fe.source_type = 'booking'`,
      `fe.status = 'AVAILABLE'`,
      `fe.settlement_id IS NULL`,
      `b.booking_status IN ('completed', 'checked_in')`,
      `b.payment_status IN ('paid', 'partially_refunded')`,
    ];
    const params: any[] = [];
    if (organisationId != null) { conditions.push('fe.organisation_id = ?'); params.push(organisationId); }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const from = `FROM financial_entitlements fe JOIN bookings b ON b.id = fe.source_id`;
    const [rows] = await pool.execute<RowData>(
      `SELECT fe.source_id AS bookingId, MAX(fe.created_at) AS created_at ${from} ${where}
       GROUP BY fe.source_id
       ORDER BY created_at DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return rows;
  },

  async lockBookingForSettlement(conn: FinancialExecutor, bookingId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT organisation_id, coach_amount, club_amount, refunded_amount, total_amount, tax_amount,
              coach_settled_amount, org_settled_amount,
              coach_recovered_amount, org_recovered_amount,
              coach_recovery_collected, org_recovery_collected
       FROM bookings WHERE id = ? FOR UPDATE`,
      [bookingId],
    );
    return rows;
  },

  async updateOrgRecoveryCollected(conn: FinancialExecutor, bookingId: number, amount: number): Promise<void> {
    await conn.execute(
      `UPDATE bookings SET org_recovery_collected = LEAST(org_recovered_amount, org_recovery_collected + ?) WHERE id = ?`,
      [amount, bookingId],
    );
  },

  async updateOrgSettledProjection(conn: FinancialExecutor, bookingId: number, amount: number): Promise<void> {
    await conn.execute(
      `UPDATE bookings SET org_settled_amount = LEAST(club_amount, org_settled_amount + ?) WHERE id = ?`,
      [amount, bookingId],
    );
  },

  async insertOrgSettlementRecord(conn: FinancialExecutor, record: BookingSettlementRecord): Promise<void> {
    await conn.execute(
      `INSERT INTO booking_settlements (booking_id, organisation_id, settlement_type, amount, status, batch_reference, created_by, created_at)
       VALUES (?, ?, 'org', ?, 'settled', ?, ?, ?)`,
      [record.bookingId, record.organisationId, record.amount, record.batchReference, record.createdBy, record.createdAt],
    );
  },

  async updateCoachSettled(conn: FinancialExecutor, bookingId: number, amount: number): Promise<void> {
    await conn.execute(
      `UPDATE bookings SET coach_settled_amount = LEAST(coach_amount, coach_settled_amount + ?) WHERE id = ?`,
      [amount, bookingId],
    );
  },

  async updateCoachRecoveryCollected(conn: FinancialExecutor, bookingId: number, amount: number): Promise<void> {
    await conn.execute(
      `UPDATE bookings SET coach_recovery_collected = LEAST(coach_recovered_amount, coach_recovery_collected + ?) WHERE id = ?`,
      [amount, bookingId],
    );
  },

  async insertCoachSettlementRecord(conn: FinancialExecutor, record: BookingSettlementRecord): Promise<void> {
    await conn.execute(
      `INSERT INTO booking_settlements (booking_id, organisation_id, settlement_type, amount, status, batch_reference, created_by, created_at)
       VALUES (?, ?, 'coach', ?, 'settled', ?, ?, ?)`,
      [record.bookingId, record.organisationId, record.amount, record.batchReference, record.createdBy, record.createdAt],
    );
  },

  async lockBookingForRecovery(conn: FinancialExecutor, bookingId: number): Promise<RowData> {
    const [rows] = await conn.execute<RowData>(
      `SELECT organisation_id, coach_recovered_amount, org_recovered_amount,
              coach_recovery_collected, org_recovery_collected
       FROM bookings WHERE id = ? FOR UPDATE`,
      [bookingId],
    );
    return rows;
  },

  async updateRecoveryCollected(conn: FinancialExecutor, party: 'coach' | 'org', bookingId: number, amount: number): Promise<void> {
    const col = party === 'coach'
      ? `UPDATE bookings SET coach_recovery_collected = coach_recovery_collected + ? WHERE id = ?`
      : `UPDATE bookings SET org_recovery_collected = org_recovery_collected + ? WHERE id = ?`;
    await conn.execute(col, [amount, bookingId]);
  },
};
