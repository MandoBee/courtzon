import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

export interface CoachRevenueSummaryRows {
  totals: mysql.RowDataPacket | undefined;
  byMonth: RowData;
}

export interface CoachStatisticsRows {
  profile: RowData;
  stats: mysql.RowDataPacket | undefined;
}

/**
 * Business-data operations backing coach presentation handlers.
 * Each method resolves the coach identity and owns its SQL and parameters;
 * the controller keeps error semantics and response shaping. A `null` return
 * means the authenticated user has no active coach profile.
 */
export const coachPresentationRepository = {
  async getSessions(userId: number): Promise<RowData | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT cp.id FROM coach_profiles cp WHERE cp.user_id = ? AND cp.deleted_at IS NULL`,
      [userId],
    );
    if (!rows.length) return null;
    const coachId = (rows[0] as any).id;
    const [sessions] = await pool.query<RowData>(
      `SELECT cs.*, u.full_name AS player_name
       FROM coach_sessions cs
       LEFT JOIN users u ON u.id = cs.player_id
       WHERE cs.coach_id = ?
       ORDER BY cs.start_time DESC`,
      [coachId],
    );
    return sessions;
  },

  async getRevenueSummary(userId: number): Promise<CoachRevenueSummaryRows | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM coach_profiles WHERE user_id = ? AND deleted_at IS NULL',
      [userId],
    );
    if (!rows.length) return null;
    const coachId = (rows[0] as any).id;
    const [[totals]] = await pool.query<RowData>(
      `SELECT
         COUNT(*) AS total_sessions,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN cs.price ELSE 0 END), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN cs.coach_earnings ELSE 0 END), 0) AS total_coach_earnings,
         COALESCE(SUM(CASE WHEN cs.status IN ('scheduled','confirmed','in_progress') THEN cs.price ELSE 0 END), 0) AS pending_revenue,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN 1 ELSE 0 END), 0) AS paid_count
       FROM coach_sessions cs
       WHERE cs.coach_id = ?`,
      [coachId],
    );
    const [byMonth] = await pool.query<RowData>(
      `SELECT
         DATE_FORMAT(cs.start_time, '%Y-%m') AS month,
         COUNT(*) AS session_count,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN cs.coach_earnings ELSE 0 END), 0) AS earnings
       FROM coach_sessions cs
       WHERE cs.coach_id = ?
       GROUP BY DATE_FORMAT(cs.start_time, '%Y-%m')
       ORDER BY month DESC`,
      [coachId],
    );
    return { totals, byMonth };
  },

  async getAttendance(userId: number): Promise<mysql.RowDataPacket | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM coach_profiles WHERE user_id = ? AND deleted_at IS NULL',
      [userId],
    );
    if (!rows.length) return null;
    const coachId = (rows[0] as any).id;
    const [[stats]] = await pool.query<RowData>(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
         COALESCE(SUM(CASE WHEN cs.status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled,
         COALESCE(SUM(CASE WHEN cs.status = 'no_show' THEN 1 ELSE 0 END), 0) AS no_show
       FROM coach_sessions cs
       WHERE cs.coach_id = ?`,
      [coachId],
    );
    return stats;
  },

  async getStatistics(userId: number): Promise<CoachStatisticsRows | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT cp.id, pp.rating_avg
       FROM coach_profiles cp
       LEFT JOIN professional_profiles pp ON pp.user_id = cp.user_id
       WHERE cp.user_id = ? AND cp.deleted_at IS NULL`,
      [userId],
    );
    if (!rows.length) return null;
    const coachId = (rows[0] as any).id;
    const [[stats]] = await pool.query<RowData>(
      `SELECT
         COUNT(*) AS total_sessions,
         COALESCE(COUNT(DISTINCT cs.player_id), 0) AS total_players,
         COALESCE(SUM(TIMESTAMPDIFF(HOUR, cs.start_time, cs.end_time)), 0) AS total_hours,
         COALESCE(SUM(CASE WHEN cs.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_sessions
       FROM coach_sessions cs
       WHERE cs.coach_id = ?`,
      [coachId],
    );
    return { profile: rows, stats };
  },
};
