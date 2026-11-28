// ============================================================================
// P7-03 Wave B — Module 29 (match-result) rating evidence data.
//
// Every match-result rating SQL statement lives here. The service keeps the
// transaction decisions (begin, early return, guard rollback, commit, error
// rollback, release) and calls only these named repository methods.
// ============================================================================
import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface RatingRecordRow {
  id: number;
  sport_id: number;
  outcome: string;
  played_at: string | Date;
  evidence_counted: number | boolean;
  rating_applied_at: string | Date | null;
}

export interface RatingParticipantRow {
  id: number;
  user_id: number;
  match_evidence: number | string | null;
  outcome: 'win' | 'draw' | 'loss';
}

export interface MatchResultRatingTransaction {
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
  findRatingRecord(resultId: number): Promise<RatingRecordRow | null>;
  findRatingParticipants(resultId: number): Promise<RatingParticipantRow[]>;
  clearParticipantRating(participantId: number, before: number, after: number): Promise<void>;
  clearRecordEvidence(resultId: number): Promise<void>;
  applyParticipantRating(participantId: number, snapshot: number, before: number, after: number): Promise<void>;
  applyRecordEvidence(resultId: number): Promise<void>;
}

class MatchResultRatingTransactionImpl implements MatchResultRatingTransaction {
  constructor(private readonly conn: mysql.PoolConnection) {}

  async begin(): Promise<void> {
    await this.conn.beginTransaction();
  }

  async commit(): Promise<void> {
    await this.conn.commit();
  }

  async rollback(): Promise<void> {
    await this.conn.rollback();
  }

  release(): void {
    this.conn.release();
  }

  private async read(sql: string, params: any[]): Promise<RowData> {
    const [rows] = await this.conn.execute<RowData>(sql, params);
    return rows;
  }

  private async write(sql: string, params: any[]): Promise<void> {
    await this.conn.execute(sql, params);
  }

  async findRatingRecord(resultId: number): Promise<RatingRecordRow | null> {
    const rows = await this.read(
      'SELECT * FROM match_result_records WHERE id = ?',
      [resultId],
    );
    return (rows[0] as unknown as RatingRecordRow | undefined) ?? null;
  }

  async findRatingParticipants(resultId: number): Promise<RatingParticipantRow[]> {
    const rows = await this.read(
      'SELECT * FROM match_result_participants WHERE result_id = ?',
      [resultId],
    );
    return rows as unknown as RatingParticipantRow[];
  }

  async clearParticipantRating(participantId: number, before: number, after: number): Promise<void> {
    await this.write(
      [
        'UPDATE match_result_participants',
        '           SET rating_before = ?, rating_after = ?, evidence_counted = 0',
        '           WHERE id = ?',
      ].join('\r\n'),
      [before, after, participantId],
    );
  }

  async clearRecordEvidence(resultId: number): Promise<void> {
    await this.write(
      `UPDATE match_result_records SET evidence_counted = 0, rating_applied_at = NULL WHERE id = ?`,
      [resultId],
    );
  }

  async applyParticipantRating(participantId: number, snapshot: number, before: number, after: number): Promise<void> {
    await this.write(
      [
        'UPDATE match_result_participants',
        '             SET rating_snapshot_percent = ?, rating_before = ?, rating_after = ?, evidence_counted = 1',
        '             WHERE id = ?',
      ].join('\r\n'),
      [snapshot, before, after, participantId],
    );
  }

  async applyRecordEvidence(resultId: number): Promise<void> {
    await this.write(
      `UPDATE match_result_records SET evidence_counted = 1, rating_applied_at = NOW() WHERE id = ?`,
      [resultId],
    );
  }
}

export class MatchResultRatingDataRepository {
  /**
   * Acquires a connection and exposes transaction primitives. It deliberately
   * does NOT begin, commit or roll back on the caller's behalf: the service
   * owns those decision points exactly as before.
   */
  async acquireTransaction(): Promise<MatchResultRatingTransaction> {
    const conn = await getPool().getConnection();
    return new MatchResultRatingTransactionImpl(conn);
  }
}

export const matchResultRatingDataRepository = new MatchResultRatingDataRepository();
