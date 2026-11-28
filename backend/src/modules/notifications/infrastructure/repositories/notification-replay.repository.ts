import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface ReplayLogOptions {
  replayedBy?: number;
  reason?: string;
  affectedUsers?: number;
}

export class NotificationReplayRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async listByEvent(eventName: string, from: Date, to: Date, limit: number): Promise<RowData> {
    const [rows] = await this.pool.query<RowData>(
      `SELECT * FROM notification_replay_log
       WHERE event_name = ? AND created_at >= ? AND created_at <= ?
       ORDER BY created_at ASC LIMIT ?`,
      [eventName, from, to, limit],
    );
    return rows;
  }

  async insertEvent(
    eventName: string,
    payload: any,
    options: ReplayLogOptions,
  ): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO notification_replay_log
       (event_name, payload, replayed_by, reason, affected_users)
       VALUES (?, ?, ?, ?, ?)`,
      [
        eventName,
        JSON.stringify(payload),
        options.replayedBy || null,
        options.reason || null,
        options.affectedUsers || 0,
      ],
    );
    return result.insertId;
  }

  async listLogs(limit: number, offset: number): Promise<RowData> {
    const [rows] = await this.pool.query<RowData>(
      `SELECT * FROM notification_replay_log
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows;
  }
}

export const notificationReplayRepository = new NotificationReplayRepository();
