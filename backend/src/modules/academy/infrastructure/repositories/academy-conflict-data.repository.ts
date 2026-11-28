// ============================================================================
// P7-03 Wave B — Module 16 (academy) conflict-detection data.
//
// SQL for the G5-B coach-availability overlay only. Timezone conversion,
// weekly-overlap logic, priority rules and result shaping remain in
// AcademyConflictService; this repository supplies the shared coach rows.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Matches the service's `fmtTime` parameter coercion ('HH:mm' from a time value). */
const fmtTime = (t: string): string => (t ? String(t).slice(0, 5) : t);

export class AcademyConflictDataRepository {
  /** Group.coach_id is a USER id; shared coach tables are keyed by profile id. */
  async findCoachProfileIdByUser(coachUserId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id FROM coach_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1',
      [coachUserId],
    );
    return rows;
  }

  /** Coach venue-local timezone (first active location), falling back to branch tz in the service. */
  async findCoachVenueTimezone(profileId: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT b.timezone FROM coach_service_locations csl
       JOIN branches b ON b.id = csl.branch_id AND b.deleted_at IS NULL
       WHERE csl.coach_id = ? ORDER BY csl.id ASC LIMIT 1`,
      [profileId],
    );
    return rows;
  }

  /** Weekly availability for the coach-local day of week (0=Sun..6=Sat). */
  async listCoachAvailability(profileId: number, dayOfWeek: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT start_time, end_time FROM coach_availability WHERE coach_id = ? AND day_of_week = ?',
      [profileId, dayOfWeek],
    );
    return rows;
  }

  /** Coach-local blackout date. */
  async findCoachBlackout(profileId: number, localDate: string): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      'SELECT id FROM coach_availability_blackouts WHERE coach_id = ? AND blackout_date = ? LIMIT 1',
      [profileId, localDate],
    );
    return rows;
  }

  /** Active 1:1 coach sessions overlapping the coach-local candidate window. */
  async findOverlappingCoachSession(profileId: number, localDate: string, localStart: string, localEnd: string): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT id FROM coach_sessions
       WHERE coach_id = ? AND DATE(start_time) = ?
         AND status NOT IN ('cancelled','no_show','completed')
         AND start_time < ? AND end_time > ?
       LIMIT 1`,
      [profileId, localDate, `${localDate}T${localEnd}:00`, `${localDate}T${localStart}:00`],
    );
    return rows;
  }

  /** Other Academy sessions of the same coach, excluding the current session id. */
  async findOverlappingAcademySession(
    coachUserId: number,
    date: string,
    excludeSessionId: number | null,
    start: string,
    end: string,
  ): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT id FROM academy_group_sessions
       WHERE coach_id = ? AND session_date = ? AND status <> 'cancelled' AND id <> ?
         AND ((start_time < ? AND end_time > ?) OR (start_time < ? AND end_time > ?))
       LIMIT 1`,
      [coachUserId, date, excludeSessionId ?? 0, fmtTime(end), fmtTime(start), fmtTime(end), fmtTime(start)],
    );
    return rows;
  }
}

export const academyConflictDataRepository = new AcademyConflictDataRepository();
