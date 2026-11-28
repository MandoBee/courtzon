import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Match session rows and the match status writes that accompany their lifecycle. */
export class MatchSessionRepository {
  async findByMatchId(matchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM match_sessions WHERE match_id = ?', [matchId]
    );
    return rows;
  }

  async findMatchStatus(matchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT status FROM matches WHERE id = ?', [matchId]
    );
    return rows;
  }

  async insertStarted(matchId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT INTO match_sessions (match_id, status, started_at)
       VALUES (?, 'in_progress', NOW())`,
      [matchId]
    );
  }

  async markInProgress(matchId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE matches SET status = 'in_progress' WHERE id = ?",
      [matchId]
    );
  }

  async findActive(matchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      "SELECT id FROM match_sessions WHERE match_id = ? AND status = 'in_progress'", [matchId]
    );
    return rows;
  }

  async completeActive(matchId: number, winnerId: number | null, scores: string | null): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE match_sessions
       SET status = 'completed', ended_at = NOW(),
           duration_minutes = TIMESTAMPDIFF(MINUTE, started_at, NOW()),
           winner_id = ?, scores = ?
       WHERE match_id = ? AND status = 'in_progress'`,
      [winnerId, scores, matchId]
    );
  }

  async markCompleted(matchId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE matches SET status = 'completed' WHERE id = ?",
      [matchId]
    );
  }

  async voidActive(matchId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE match_sessions SET status = 'voided', ended_at = NOW() WHERE match_id = ? AND status = 'in_progress'",
      [matchId]
    );
  }
}

export const matchSessionRepository = new MatchSessionRepository();
