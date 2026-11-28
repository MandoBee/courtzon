import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data source for the player's followed clubs and coaches. Every
 * statement is keyed on the acting user id; the service owns the response
 * mapping and the caller-supplied target coercion is unchanged.
 */
export const playerFavoritesRepository = {
  async findFollowedClubs(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT o.id, o.name, o.logo_url AS image_url, o.description, uf.created_at
       FROM user_follows uf
       JOIN organisations o ON o.id = uf.following_id
       WHERE uf.follower_id = ?
       ORDER BY uf.created_at DESC`,
      [userId],
    );
    return rows;
  },

  async followClub(userId: number, orgId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'INSERT IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)', [userId, orgId],
    );
  },

  async unfollowClub(userId: number, orgId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?', [userId, orgId],
    );
  },

  async findFollowedCoaches(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT u.id, u.full_name AS name, u.avatar_url AS image_url, uf.created_at
       FROM user_follows uf
       JOIN users u ON u.id = uf.following_id
       WHERE uf.follower_id = ? AND u.account_status = 'active' AND u.deleted_at IS NULL
       ORDER BY uf.created_at DESC`,
      [userId],
    );
    return rows;
  },

  async unfollowCoach(userId: number, coachId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?', [userId, coachId],
    );
  },
};
