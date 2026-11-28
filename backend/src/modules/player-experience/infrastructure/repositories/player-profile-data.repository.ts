import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

export interface PlayerQrProfileCounters {
  bookingsRow: any;
  matchesRow: any;
  followersRow: any;
}

/**
 * Business-data source for public/profile reads. The service decides whether a
 * user row is sufficient and when the counter reads may run; this repository
 * supplies only the fixed user-scoped rows.
 */
export const playerProfileDataRepository = {
  async findQrUserRow(userId: number): Promise<any> {
    const pool = getPool();
    const [[userRow]] = await pool.execute<RowData>(
      'SELECT id, full_name, avatar_url, created_at, is_public FROM users WHERE id = ?', [userId],
    );
    return userRow;
  },

  async findQrProfileCounters(userId: number): Promise<PlayerQrProfileCounters> {
    const pool = getPool();
    const [[bookingsRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM bookings WHERE user_id = ?', [userId],
    );
    const [[matchesRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM tournament_matches WHERE (player1_id = ? OR player2_id = ?) AND status = 'completed'",
      [userId, userId],
    );
    const [[followersRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?', [userId],
    );

    return { bookingsRow, matchesRow, followersRow };
  },

  async findActivePlayerRow(playerId: number, viewerId: number): Promise<any> {
    const pool = getPool();
    const [[userRow]] = await pool.execute<RowData>(
      `SELECT u.id, u.full_name, u.email, u.avatar_url, u.gender, u.is_public, u.created_at,
              (SELECT 1 FROM user_follows uf WHERE uf.follower_id = ? AND uf.following_id = u.id) AS is_following
       FROM users u WHERE u.id = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [viewerId, playerId],
    );
    return userRow;
  },
};
