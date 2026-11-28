import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data source for active-player search. The service computes the LIKE
 * pattern, page offset and viewer scope; this repository owns the two fixed
 * statements and their exact bind order.
 */
export const playerSearchRepository = {
  async countActivePlayers(like: string): Promise<any> {
    const pool = getPool();
    const [[countRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS total FROM users WHERE full_name LIKE ? AND account_status = 'active' AND deleted_at IS NULL",
      [like],
    );
    return countRow;
  },

  async findActivePlayers(viewerId: number, like: string, limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT u.id, u.full_name, u.email, u.avatar_url, u.is_public,
              (SELECT 1 FROM user_follows uf WHERE uf.follower_id = ? AND uf.following_id = u.id) AS is_following
       FROM users u
       WHERE u.full_name LIKE ? AND u.account_status = 'active' AND u.deleted_at IS NULL
       ORDER BY u.full_name ASC
       LIMIT ? OFFSET ?`,
      [viewerId, like, limit, offset],
    );
    return rows;
  },
};
