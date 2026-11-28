import type mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * Lazy pool resolution keeps module loading side-effect free. Business modules
 * may import this repository without eagerly initialising the database client.
 */
async function getDb(): Promise<mysql.Pool> {
  const { getPool } = await import('../../../../database/mysql.js');
  return getPool();
}

export class NotificationExternalDataRepository {
  async findBookingForReminder(bookingId: number): Promise<RowData> {
    const pool = await getDb();
    const [rows] = await pool.execute<RowData>(
      'SELECT user_id, start_at_utc FROM bookings WHERE id = ?', [bookingId],
    );
    return rows;
  }

  async findActiveCoachOrganisations(coachId: number): Promise<RowData> {
    const pool = await getDb();
    const [rows] = await pool.execute<RowData>(
      `SELECT DISTINCT o.id, o.name FROM coach_org_agreements coa
       JOIN organisations o ON o.id = coa.organisation_id
       WHERE coa.coach_id = ? AND coa.status = 'active'`,
      [coachId],
    );
    return rows;
  }
}

export const notificationExternalDataRepository = new NotificationExternalDataRepository();
