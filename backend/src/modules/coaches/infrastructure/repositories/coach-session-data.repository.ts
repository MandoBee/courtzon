import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];
type Executor = mysql.Pool | mysql.PoolConnection;

/** Ordered column updates for a coach-session state transition. Which fields
 *  are present is decided by the application service; this repository owns the
 *  SQL text and the bind order. */
export interface CoachSessionStatusUpdate {
  timestampColumn: string | null;
  timestampValue?: Date;
  cancelledBy?: unknown;
  cancellationReason?: unknown;
  proposedStartTime?: unknown;
  proposedEndTime?: unknown;
  proposedCourtId?: unknown;
  status: string;
}

export interface CoachSessionEventActor {
  id: number;
  role: string;
}

/**
 * P7-03 Wave B — Module 20 (coaches) application data access.
 *
 * Owns every statement and bind list previously embedded in the coach-session
 * state service and mutation-access guard. The services keep the state machine,
 * idempotency, ownership/permission decisions, error types and response
 * shaping; this repository only selects the executor, builds SQL and binds.
 */
export class CoachSessionDataRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  /** Transactional executor acquisition; transaction control stays in the service. */
  async acquireConnection(): Promise<mysql.PoolConnection> {
    return getPool().getConnection();
  }

  async findSessionById(sessionId: number, executor?: Executor): Promise<RowData> {
    const [rows] = await this.resolve(executor).execute<RowData>(
      'SELECT * FROM coach_sessions WHERE id = ? LIMIT 1',
      [sessionId],
    );
    return rows;
  }

  async findSessionByIdForUpdate(sessionId: number, executor: Executor): Promise<RowData> {
    const [rows] = await this.resolve(executor).execute<RowData>(
      'SELECT * FROM coach_sessions WHERE id = ?',
      [sessionId],
    );
    return rows;
  }

  async findLatestTransitionEvent(
    sessionId: number,
    event: string,
    executor?: Executor,
  ): Promise<RowData> {
    const [rows] = await this.resolve(executor).execute<RowData>(
      'SELECT id FROM coach_session_events WHERE session_id = ? AND event = ? ORDER BY id DESC LIMIT 1',
      [sessionId, event],
    );
    return rows;
  }

  async updateSessionStatus(
    sessionId: number,
    updates: CoachSessionStatusUpdate,
    executor?: Executor,
  ): Promise<void> {
    const sets: string[] = [];
    const params: any[] = [];

    if (updates.timestampColumn) {
      sets.push(`${updates.timestampColumn} = ?`);
      params.push(updates.timestampValue);
    }
    if (updates.cancelledBy !== undefined) {
      sets.push('cancelled_by = ?');
      params.push(updates.cancelledBy);
    }
    if (updates.cancellationReason !== undefined) {
      sets.push('cancellation_reason = ?');
      params.push(updates.cancellationReason);
    }
    if (updates.proposedStartTime !== undefined) {
      sets.push('proposed_start_time = ?');
      params.push(updates.proposedStartTime);
    }
    if (updates.proposedEndTime !== undefined) {
      sets.push('proposed_end_time = ?');
      params.push(updates.proposedEndTime);
    }
    if (updates.proposedCourtId !== undefined) {
      sets.push('proposed_court_id = ?');
      params.push(updates.proposedCourtId);
    }
    sets.push('status = ?');
    params.push(updates.status);

    await this.resolve(executor).execute(
      `UPDATE coach_sessions SET ${sets.join(', ')} WHERE id = ?`,
      [...params, sessionId],
    );
  }

  async insertEvent(
    sessionId: number,
    event: string,
    actor: CoachSessionEventActor,
    metadata: Record<string, any> | undefined,
    executor?: Executor,
  ): Promise<number> {
    const [result] = await this.resolve(executor).execute<mysql.ResultSetHeader>(
      `INSERT INTO coach_session_events (session_id, event, actor_id, actor_role, metadata)
       VALUES (?, ?, ?, ?, ?)`,
      [sessionId, event, actor.id, actor.role, metadata ? JSON.stringify(metadata) : null],
    );
    return result.insertId;
  }

  async findTimeline(sessionId: number): Promise<RowData> {
    const [rows] = await this.resolve().execute<RowData>(
      'SELECT * FROM coach_session_events WHERE session_id = ? ORDER BY created_at ASC',
      [sessionId],
    );
    return rows;
  }

  async findSessionWithCoachOwner(sessionId: number): Promise<RowData> {
    const [rows] = await this.resolve().execute<RowData>(
      `SELECT cs.*, cp.user_id AS coach_user_id
       FROM coach_sessions cs
       LEFT JOIN coach_profiles cp ON cp.id = cs.coach_id
       WHERE cs.id = ?`,
      [sessionId],
    );
    return rows;
  }
}

export const coachSessionDataRepository = new CoachSessionDataRepository();
