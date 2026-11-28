import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ParticipantSide } from '../../domain/match.types.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface ParticipantSeed {
  userId: number;
  role: 'host' | 'joiner';
  side: ParticipantSide | null;
  teamIndex: number | null;
}

/** Match participant roster data and its participant-cap related writes. */
export class ParticipantRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findRole(matchId: number, userId: number, executor?: Executor): Promise<RowData> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT role FROM match_participants WHERE match_id = ? AND user_id = ?',
      [matchId, userId]
    );
    return rows;
  }

  async remove(matchId: number, userId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      'DELETE FROM match_participants WHERE match_id = ? AND user_id = ?',
      [matchId, userId]
    );
  }

  async count(matchId: number, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM match_participants WHERE match_id = ?', [matchId]
    );
    return Number((rows[0] as any).cnt);
  }

  async insertJoiner(
    matchId: number,
    userId: number,
    side: ParticipantSide | null,
    teamIndex: number | null,
    executor?: Executor,
  ): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      `INSERT INTO match_participants (match_id, user_id, role, side, team_index, joined_at)
       VALUES (?, ?, 'joiner', ?, ?, NOW())`,
      [matchId, userId, side, teamIndex]
    );
  }

  async insertHost(
    matchId: number,
    userId: number,
    side: ParticipantSide | null,
    teamIndex: number | null,
    executor?: Executor,
  ): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      `INSERT INTO match_participants (match_id, user_id, role, side, team_index, joined_at)
       VALUES (?, ?, 'host', ?, ?, NOW())`,
      [matchId, userId, side, teamIndex]
    );
  }

  async insertSeeds(matchId: number, participants: ParticipantSeed[], executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    for (const p of participants) {
      await db.execute(
        `INSERT INTO match_participants (match_id, user_id, role, side, team_index, joined_at)
         VALUES (?, ?, ?, ?, ?, NOW())`,
        [matchId, p.userId, p.role ?? 'joiner', p.side, p.teamIndex],
      );
    }
  }

  async updateSide(
    matchId: number,
    userId: number,
    side: ParticipantSide,
    teamIndex: number,
    executor?: Executor,
  ): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      'UPDATE match_participants SET side = ?, team_index = ?, joined_at = joined_at WHERE match_id = ? AND user_id = ?',
      [side, teamIndex, matchId, userId]
    );
  }

  async deleteByMatchId(matchId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute('DELETE FROM match_participants WHERE match_id = ?', [matchId]);
  }
}

export const participantRepository = new ParticipantRepository();
