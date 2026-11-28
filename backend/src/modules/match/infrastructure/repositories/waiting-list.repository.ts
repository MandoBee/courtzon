import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/** Waiting-list membership, ordering and promotion source data. */
export class WaitingListRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findEntry(matchId: number, userId: number, executor?: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT id FROM waiting_list WHERE match_id = ? AND user_id = ?', [matchId, userId]
    );
    return rows;
  }

  async add(matchId: number, userId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      `INSERT INTO waiting_list (match_id, user_id, position)
       VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM waiting_list w2 WHERE w2.match_id = ?))`,
      [matchId, userId, matchId]
    );
  }

  async remove(matchId: number, userId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      'DELETE FROM waiting_list WHERE match_id = ? AND user_id = ?',
      [matchId, userId]
    );
  }

  async findNext(matchId: number, executor?: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT user_id FROM waiting_list WHERE match_id = ? ORDER BY position ASC LIMIT 1',
      [matchId]
    );
    return rows;
  }

  /** Reindexes in the original SELECT order, with one UPDATE per surviving row. */
  async reindex(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT id FROM waiting_list WHERE match_id = ? ORDER BY position ASC', [matchId]
    );
    for (let i = 0; i < rows.length; i++) {
      await db.execute(
        'UPDATE waiting_list SET position = ? WHERE id = ?',
        [i + 1, (rows[i] as any).id]
      );
    }
  }

  async deleteByMatchId(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute('DELETE FROM waiting_list WHERE match_id = ?', [matchId]);
  }
}

export const waitingListRepository = new WaitingListRepository();
