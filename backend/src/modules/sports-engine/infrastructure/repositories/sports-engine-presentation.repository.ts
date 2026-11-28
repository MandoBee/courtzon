import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface SportsTrendRows {
  bookings: RowData;
  tournaments: RowData;
  academy: RowData;
}

/**
 * Read models backing the sports-engine presentation layer. Every method owns
 * its own SQL, parameter order, sorting and limiting; the controller keeps
 * parsing, validation and all response shaping.
 */
export const sportsEnginePresentationRepository = {
  async getOptimizedResources(limit: number): Promise<RowData> {
    const pool = getPool();
    const [resources] = await pool.query<RowData>(
      `SELECT r.id, r.name, r.sport_id, r.hourly_price, r.opening_time, r.closing_time,
              b.name AS branch_name, b.id AS branch_id, b.organisation_id,
              COALESCE((SELECT COUNT(*) FROM bookings bk WHERE bk.resource_id = r.id AND bk.booking_date >= CURDATE() AND bk.booking_date < DATE_ADD(CURDATE(), INTERVAL 7 DAY) AND bk.booking_status NOT IN ('cancelled','no_show')), 0) AS booking_count
       FROM resources r
       JOIN branches b ON b.id = r.branch_id
       WHERE r.is_active = 1
       ORDER BY booking_count ASC
       LIMIT ?`, [limit],
    );
    return resources;
  },

  async findUser(userId: number): Promise<any | undefined> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id, full_name, avatar_url FROM users WHERE id = ?',
      [userId],
    );
    return rows[0] as any | undefined;
  },

  async getPlayerMatchStats(userId: number): Promise<any | undefined> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN pm.winner_id = ? THEN 1 ELSE 0 END) AS wins,
              SUM(CASE WHEN pm.winner_id IS NOT NULL AND pm.winner_id != ? THEN 1 ELSE 0 END) AS losses
       FROM tournament_matches pm WHERE (pm.player1_id = ? OR pm.player2_id = ?) AND pm.status = 'completed'`,
      [userId, userId, userId, userId],
    );
    return rows[0] as any | undefined;
  },

  async getPlayerSportBreakdown(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT s.name AS sport_name, COUNT(*) AS matches, SUM(CASE WHEN pm.winner_id = ? THEN 1 ELSE 0 END) AS wins
       FROM tournament_matches pm JOIN tournaments t ON t.id = pm.tournament_id JOIN sports s ON s.id = t.sport_id
       WHERE (pm.player1_id = ? OR pm.player2_id = ?) AND pm.status = 'completed'
       GROUP BY s.name`, [userId, userId, userId],
    );
    return rows;
  },

  async getMatchQualityRows(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT pm.id AS match_id, pm.status, pm.winner_id IS NOT NULL AS has_winner,
              COALESCE(ABS(COALESCE(e1.rating, 1200) - COALESCE(e2.rating, 1200)), 500) AS rating_gap
       FROM tournament_matches pm
       LEFT JOIN elo_ratings e1 ON e1.user_id = pm.player1_id AND e1.sport_id = 1
       LEFT JOIN elo_ratings e2 ON e2.user_id = pm.player2_id AND e2.sport_id = 1
       WHERE pm.status = 'completed'
       ORDER BY pm.created_at DESC LIMIT 50`,
    );
    return rows;
  },

  async getSportsTrends(months: number): Promise<SportsTrendRows> {
    const pool = getPool();
    const [bookings] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(booking_date, '%Y-%m') AS month, COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS revenue
       FROM bookings WHERE booking_date >= DATE_SUB(CURDATE(), INTERVAL ? MONTH) AND booking_status NOT IN ('cancelled','no_show')
       GROUP BY DATE_FORMAT(booking_date, '%Y-%m') ORDER BY month`, [months],
    );
    const [tournaments] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS count FROM tournaments
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? MONTH) GROUP BY DATE_FORMAT(created_at, '%Y-%m') ORDER BY month`, [months],
    );
    const [academy] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS count FROM academy_enrollments
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? MONTH) GROUP BY DATE_FORMAT(created_at, '%Y-%m') ORDER BY month`, [months],
    );
    return { bookings, tournaments, academy };
  },

  async getEloRatings(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT sport_id, rating FROM elo_ratings WHERE user_id = ?',
      [userId],
    );
    return rows;
  },

  async findPartnerCandidates(userId: number, sportId: number, userRating: number, limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT er.user_id, u.full_name, u.avatar_url, er.rating, er.matches_played, er.sport_id
       FROM elo_ratings er JOIN users u ON u.id = er.user_id
       WHERE er.user_id != ? AND er.sport_id = ?
       ORDER BY ABS(er.rating - ?) ASC, er.matches_played DESC
       LIMIT ?`, [userId, sportId, userRating, limit],
    );
    return rows;
  },

  async findCoachCandidates(limit: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT cp.user_id, u.full_name, u.avatar_url,
              ps.price AS hourly_rate, pp.rating_avg,
              pp.experience_years, pp.sports
       FROM coach_profiles cp
       JOIN professional_profiles pp ON pp.user_id = cp.user_id
       LEFT JOIN professional_services ps ON ps.professional_profile_id = pp.id
         AND ps.service_key = 'coach_default' AND ps.is_active = 1
       JOIN users u ON u.id = cp.user_id
       WHERE cp.status = 'approved' AND pp.is_available = 1
       ORDER BY pp.rating_avg DESC, pp.experience_years DESC
       LIMIT ?`, [limit],
    );
    return rows;
  },
};
