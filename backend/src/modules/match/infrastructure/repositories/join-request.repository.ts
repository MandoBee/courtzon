import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ParticipantSide } from '../../domain/match.types.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

export interface JoinRequestRow {
  match_id: number;
  user_id: number;
  status: string;
  requested_side?: ParticipantSide | null;
}

export interface PublicMatchDetailRow {
  auto_accept: number;
  max_players: number;
  creator_id: number;
}

/**
 * Match join-request business data. Owns every SQL statement and bind used by
 * the join-request application service; callers keep the guards, side
 * assignment, capacity decisions, event publication and transaction boundaries.
 */
export class JoinRequestRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findDetails(matchId: number, executor?: Executor): Promise<PublicMatchDetailRow | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT auto_accept, max_players, creator_id FROM public_match_details WHERE match_id = ?', [matchId]
    );
    return (rows as any[])[0];
  }

  async insertSubmitted(matchId: number, userId: number, requestedSide: ParticipantSide | null | undefined, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO join_requests (match_id, user_id, status, requested_side, submitted_at)
       VALUES (?, ?, 'submitted', ?, NOW())`,
      [matchId, userId, requestedSide ?? null]
    );
    return result.insertId;
  }

  async addWaitingListEntry(matchId: number, userId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      `INSERT IGNORE INTO waiting_list (match_id, user_id, position)
       VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM waiting_list w2 WHERE w2.match_id = ?))`,
      [matchId, userId, matchId]
    );
  }

  async findForApproval(requestId: number, executor?: Executor): Promise<JoinRequestRow | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT match_id, user_id, status, requested_side FROM join_requests WHERE id = ?', [requestId]
    );
    return rows[0] as JoinRequestRow | undefined;
  }

  async findForResponse(requestId: number, executor?: Executor): Promise<JoinRequestRow | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT match_id, user_id, status FROM join_requests WHERE id = ?', [requestId]
    );
    return rows[0] as JoinRequestRow | undefined;
  }

  async findMaxPlayers(matchId: number, executor?: Executor): Promise<number | undefined> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT max_players FROM public_match_details WHERE match_id = ?', [matchId]
    );
    const row = (rows as any[])[0];
    return row ? Number(row.max_players) : undefined;
  }

  async countParticipants(matchId: number, executor?: Executor): Promise<number> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      'SELECT COUNT(*) as cnt FROM match_participants WHERE match_id = ?', [matchId]
    );
    return Number((rows[0] as any).cnt);
  }

  async markApproved(requestId: number, responderId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE join_requests SET status = 'approved', responded_at = NOW(), responder_id = ? WHERE id = ?",
      [responderId, requestId]
    );
  }

  async markRejected(requestId: number, responderId: number, reason: string | null, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE join_requests SET status = 'rejected', responded_at = NOW(), responder_id = ?, rejection_reason = ? WHERE id = ?",
      [responderId, reason, requestId]
    );
  }

  async markWithdrawn(requestId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE join_requests SET status = 'withdrawn', responded_at = NOW() WHERE id = ?",
      [requestId]
    );
  }

  async findPendingByMatchId(matchId: number, executor?: Executor): Promise<JoinRequestRow[]> {
    const db = this.resolve(executor);
    const [rows] = await db.execute<RowData>(
      "SELECT id, user_id FROM join_requests WHERE match_id = ? AND status = 'submitted'", [matchId]
    );
    return rows as any[];
  }

  async markAutoRejected(requestId: number, executor?: Executor): Promise<void> {
    const db = this.resolve(executor);
    await db.execute(
      "UPDATE join_requests SET status = 'auto_rejected', responded_at = NOW() WHERE id = ?",
      [requestId]
    );
  }
}

export const joinRequestRepository = new JoinRequestRepository();
