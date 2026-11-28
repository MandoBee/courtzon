import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data source for visible targeted achievements. The service decides
 * whether the fallback catalogue is returned; this repository only reads the
 * rows the player has actually unlocked and not hidden.
 */
export const playerAchievementsRepository = {
  async findVisibleAchievements(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT uta.id, uta.achievement_key AS \`key\`, a.title, a.description, a.icon_url, uta.unlocked_at,
              uta.progress, a.max_progress
       FROM user_targeted_achievements uta
       JOIN achievements a ON a.achievement_key = uta.achievement_key
       WHERE uta.user_id = ? AND uta.is_hidden = 0
       ORDER BY uta.unlocked_at DESC`,
      [userId],
    );
    return rows;
  },
};
