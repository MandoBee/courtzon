import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface AuditEventOptions {
  channel?: string;
  providerSlug?: string;
  attempt?: number;
  metadata?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

export class NotificationAuditRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async insertLifecycleEvent(
    notificationId: number,
    userId: number,
    lifecycleEvent: string,
    options?: AuditEventOptions,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO notification_audit_trail
       (notification_id, user_id, lifecycle_event, channel, provider_slug, attempt, metadata, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        notificationId,
        userId,
        lifecycleEvent,
        options?.channel || null,
        options?.providerSlug || null,
        options?.attempt || 1,
        options?.metadata ? JSON.stringify(options.metadata) : null,
        options?.ipAddress || null,
        options?.userAgent || null,
      ],
    );
  }

  async listByNotification(notificationId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_audit_trail
       WHERE notification_id = ?
       ORDER BY created_at ASC`,
      [notificationId],
    );
    return rows;
  }

  async listByUser(userId: number, limit: number, offset: number): Promise<RowData> {
    const [rows] = await this.pool.query<RowData>(
      `SELECT * FROM notification_audit_trail
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, offset],
    );
    return rows;
  }
}

export const notificationAuditRepository = new NotificationAuditRepository();
