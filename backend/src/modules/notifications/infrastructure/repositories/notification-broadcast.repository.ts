import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface BroadcastInsertData {
  title: string;
  body: string;
  type: string;
  priority: string;
  actionKey: string | null;
  routePattern: string | null;
  imageUrls: string | null;
  actions: string | null;
  targetScope: string;
  targetValue: string | null;
  createdBy: number;
  scheduledAt: Date | null;
}

export class NotificationBroadcastRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async insert(data: BroadcastInsertData): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO notification_broadcasts
       (title, body, type, priority, action_key, route_pattern, image_urls, actions,
        target_scope, target_value, created_by, scheduled_at, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, NOW())`,
      [
        data.title,
        data.body,
        data.type,
        data.priority,
        data.actionKey,
        data.routePattern,
        data.imageUrls,
        data.actions,
        data.targetScope,
        data.targetValue,
        data.createdBy,
        data.scheduledAt,
      ],
    );
    return result.insertId;
  }

  async list(activeOnly: boolean, limit: number, offset: number): Promise<RowData> {
    let sql = `SELECT * FROM notification_broadcasts`;
    const params: any[] = [];

    if (activeOnly) {
      sql += ' WHERE is_active = TRUE';
    }

    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const [rows] = await this.pool.execute<RowData>(sql, params);
    return rows;
  }

  async cancel(broadcastId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_broadcasts SET is_active = FALSE WHERE id = ?',
      [broadcastId],
    );
  }

  async listDue(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_broadcasts
       WHERE is_active = 1 AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()
       ORDER BY scheduled_at ASC LIMIT 50`,
    );
    return rows;
  }

  async deactivate(broadcastId: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_broadcasts SET is_active = 0 WHERE id = ?',
      [broadcastId],
    );
  }
}

export const notificationBroadcastRepository = new NotificationBroadcastRepository();
