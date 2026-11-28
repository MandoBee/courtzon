// ============================================================================
// P7-03 Wave B — Module 21 (sports-engine) ranking data.
//
// This repository owns the elo_ratings SQL and its bind order. Ranking filters
// are supplied already normalised by the application service; ELO maths,
// defaults, audit and response shaping stay in the service.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export class RankingRepository {
  /** Leaderboard rows in the original rating-descending order. */
  async findRankings(sportId: number | undefined, limit: number): Promise<RowData> {
    const pool = getPool();
    const where: string[] = ['1 = 1'];
    const params: any[] = [];

    if (sportId !== undefined) { where.push('er.sport_id = ?'); params.push(sportId); }
    params.push(limit);

    const [rows] = await pool.query<RowData>(
      `SELECT er.user_id, u.full_name, u.avatar_url, er.rating, er.matches_played,
              COALESCE(er.matches_played, 0) AS wins, 0 AS losses, 0 AS win_rate,
              ROW_NUMBER() OVER (ORDER BY er.rating DESC) AS rank_position,
              s.name AS sport_name, er.last_match_at
       FROM elo_ratings er
       JOIN users u ON u.id = er.user_id
       LEFT JOIN sports s ON s.id = er.sport_id
       WHERE ${where.join(' AND ')}
       ORDER BY er.rating DESC
       LIMIT ?`, params,
    );
    return rows;
  }

  /** First stored rating for the player/sport pair, or undefined when absent. */
  async findEloRating(userId: number, sportId: number): Promise<any | undefined> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT rating FROM elo_ratings WHERE user_id = ? AND sport_id = ?', [userId, sportId],
    );
    return rows[0] as any | undefined;
  }

  /** Seed a missing rating using the service-supplied defaults. */
  async insertEloRating(userId: number, sportId: number, rating: number, kFactor: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'INSERT INTO elo_ratings (user_id, sport_id, rating, matches_played, k_factor) VALUES (?, ?, ?, 0, ?)',
      [userId, sportId, rating, kFactor],
    );
  }

  /** Apply one post-match rating update; the service calls this for each player. */
  async updateEloRating(rating: number, userId: number, sportId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'UPDATE elo_ratings SET rating = ?, matches_played = matches_played + 1, last_match_at = NOW() WHERE user_id = ? AND sport_id = ?',
      [rating, userId, sportId],
    );
  }
}

export const rankingRepository = new RankingRepository();
