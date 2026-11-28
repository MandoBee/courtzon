import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/** Deadline-worker data: expiry candidates, closure and empty-match voiding. */
export class DeadlineRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findExpiredOpenMatchIds(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT m.id FROM matches m
       JOIN public_match_details pmd ON pmd.match_id = m.id
       WHERE m.status IN ('open', 'full')
         AND pmd.deadline IS NOT NULL
         AND pmd.deadline < NOW()`
    );
    return rows;
  }

  async closeMatch(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'closed', updated_at = NOW() WHERE id = ?",
      [matchId]
    );
  }

  async findVoidCandidateIds(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT m.id FROM matches m
       WHERE m.status = 'closed'
         AND (SELECT COUNT(*) FROM match_participants WHERE match_id = m.id) <= 1
         AND m.updated_at < DATE_SUB(NOW(), INTERVAL 7 DAY)`
    );
    return rows;
  }

  async voidMatch(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE matches SET status = 'void' WHERE id = ?",
      [matchId]
    );
  }
}

export const deadlineRepository = new DeadlineRepository();
