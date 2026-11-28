import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

export interface PlayerDashboardRowBundle {
  walletRow: any;
  notifRow: any;
  bookingsRow: any;
  matchesRow: any;
  academyRow: any;
  tournRow: any;
  leagueRow: any;
  activityRows: RowData;
}

/**
 * Business-data source for the player dashboard. All counters and the activity
 * union remain fixed, user-scoped reads; the service composes the response and
 * applies the numeric/date coercion rules.
 */
export const playerDashboardRepository = {
  async loadDashboardRows(userId: number): Promise<PlayerDashboardRowBundle> {
    const pool = getPool();
    const [[walletRow]] = await pool.execute<RowData>(
      'SELECT COALESCE(balance, 0) AS balance FROM user_wallets WHERE user_id = ?', [userId],
    );
    const [[notifRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0', [userId],
    );
    const [[bookingsRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM bookings WHERE user_id = ? AND start_at_utc > NOW() AND booking_status IN ('confirmed','pending')",
      [userId],
    );
    const [[matchesRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM tournament_matches WHERE (player1_id = ? OR player2_id = ?) AND start_time > NOW() AND status = 'scheduled'",
      [userId, userId],
    );
    const [[academyRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM academy_enrollments WHERE player_id = ? AND status = 'confirmed'",
      [userId],
    );
    const [[tournRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM tournament_registrations WHERE player_id = ? AND status IN ('registered','confirmed')",
      [userId],
    );
    const [[leagueRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM league_teams WHERE captain_id = ? AND status = 'confirmed'",
      [userId],
    );

    const [activityRows] = await pool.execute<RowData>(
      `SELECT 'booking' AS type, 'Upcoming Booking' AS title, NULL AS description, start_at_utc AS timestamp, booking_status AS status, id AS reference_id, 'booking' AS reference_type
       FROM bookings WHERE user_id = ? AND start_at_utc > NOW()
       UNION ALL
       SELECT 'tournament' AS type, t.name AS title, NULL AS description, tm.start_time AS timestamp, tm.status, tm.id, 'tournament_match'
       FROM tournament_matches tm JOIN tournaments t ON t.id = tm.tournament_id
       WHERE (tm.player1_id = ? OR tm.player2_id = ?) AND tm.start_time > NOW()
       ORDER BY timestamp ASC LIMIT 10`,
      [userId, userId, userId],
    );

    return {
      walletRow, notifRow, bookingsRow, matchesRow, academyRow, tournRow, leagueRow, activityRows,
    };
  },

  async findUpcomingRows(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT 'booking' AS type, b.id, b.start_at_utc AS start_time, b.booking_status AS status
       FROM bookings b WHERE b.user_id = ? AND b.start_at_utc > NOW()
       UNION ALL
       SELECT 'match', tm.id, tm.start_time, tm.status
       FROM tournament_matches tm WHERE (tm.player1_id = ? OR tm.player2_id = ?) AND tm.start_time > NOW() AND tm.status = 'scheduled'
       UNION ALL
       SELECT 'academy', ae.id, ae.enrolled_at, ae.status
       FROM academy_enrollments ae WHERE ae.player_id = ? AND ae.status = 'confirmed'
       ORDER BY start_time ASC LIMIT 50`,
      [userId, userId, userId, userId],
    );
    return rows;
  },
};
