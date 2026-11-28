import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface InvitationRow {
  match_id: number;
  user_id: number;
  status: string;
}

/** Invitation state data; the domain service owns the invitation state machine. */
export class InvitationRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async insert(matchId: number, userId: number, expiresAt: Date | null, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO invitations (match_id, user_id, status, sent_at, expires_at)
       VALUES (?, ?, 'sent', NOW(), ?)`,
      [matchId, userId, expiresAt]
    );
    return result.insertId;
  }

  async findById(invitationId: number, executor?: Executor): Promise<InvitationRow | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT match_id, user_id, status FROM invitations WHERE id = ?', [invitationId]
    );
    return rows[0] as InvitationRow | undefined;
  }

  async markDeclined(invitationId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE invitations SET status = 'declined', responded_at = NOW() WHERE id = ?",
      [invitationId]
    );
  }

  async expireByMatchId(matchId: number, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      "UPDATE invitations SET status = 'expired', responded_at = NOW() WHERE match_id = ? AND status IN ('sent', 'read')",
      [matchId]
    );
    return result.affectedRows;
  }

  async findExpiredUserIds(matchId: number, executor?: Executor): Promise<number[]> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT user_id FROM invitations WHERE match_id = ? AND status = \'expired\'',
      [matchId]
    );
    return (rows as any[]).map((row) => row.user_id);
  }

  async expireByMatch(matchId: number, userId: number, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      "UPDATE invitations SET status = 'expired', responded_at = NOW() WHERE match_id = ? AND user_id = ? AND status IN ('sent', 'read')",
      [matchId, userId]
    );
    return result.affectedRows;
  }
}

export const invitationRepository = new InvitationRepository();
