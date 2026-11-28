import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

export interface PlayerStatisticsCounterRows {
  bookingsRow: any;
  matchesRow: any;
  academyRow: any;
  tournRow: any;
  followersRow: any;
  followingRow: any;
  walletRow: any;
}

/**
 * Business-data source for the player statistics summary. The service decides
 * which counters are exposed and how they are coerced; this repository only
 * runs the seven fixed user-scoped reads.
 */
export const playerStatisticsRepository = {
  async loadStatisticsCounters(userId: number): Promise<PlayerStatisticsCounterRows> {
    const pool = getPool();
    const [[bookingsRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM bookings WHERE user_id = ?', [userId],
    );
    const [[matchesRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM tournament_matches WHERE (player1_id = ? OR player2_id = ?) AND status = 'completed'",
      [userId, userId],
    );
    const [[academyRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM academy_enrollments WHERE player_id = ?', [userId],
    );
    const [[tournRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM tournament_registrations WHERE player_id = ?', [userId],
    );
    const [[followersRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?', [userId],
    );
    const [[followingRow]] = await pool.execute<RowData>(
      'SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?', [userId],
    );
    const [[walletRow]] = await pool.execute<RowData>(
      'SELECT COALESCE(balance, 0) AS balance FROM user_wallets WHERE user_id = ?', [userId],
    );

    return {
      bookingsRow, matchesRow, academyRow, tournRow, followersRow, followingRow, walletRow,
    };
  },
};
