// ============================================================================
// P7-03 Wave B — Module 28 (scheduling) booking data.
// Owns the coach-slot conflict SQL and its binds only. Availability detection,
// booking orchestration, saga/compensation and response shaping stay in
// SchedulingBookingService.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export class SchedulingBookingDataRepository {
  /**
   * Active coach sessions overlapping the requested window.
   * An empty result means the coach slot is free; callers decide the outcome.
   */
  async findConflictingCoachSessions(
    coachId: number,
    date: string,
    startTime: string,
    endTime: string,
  ): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT id FROM coach_sessions
       WHERE coach_id = ? AND DATE(start_time) = ?
       AND status NOT IN ('cancelled', 'no_show', 'completed')
       AND start_time < ? AND end_time > ?`,
      [coachId, date, `${date}T${endTime}:00`, `${date}T${startTime}:00`],
    );
    return rows;
  }
}

export const schedulingBookingDataRepository = new SchedulingBookingDataRepository();
