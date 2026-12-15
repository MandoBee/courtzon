import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class DigestRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findOpenWindow(
    userId: number,
    categorySlug: string,
    eventName: string,
    conn?: mysql.PoolConnection,
  ): Promise<RowData> {
    const db: mysql.Pool | mysql.PoolConnection = conn ?? this.pool;
    const [rows] = await db.execute<RowData>(
      `SELECT * FROM notification_digest_windows
       WHERE user_id = ? AND category_slug = ? AND event_name = ? AND is_aggregated = 0 AND window_closes_at > NOW()
       LIMIT 1`,
      [userId, categorySlug, eventName],
    );
    return rows;
  }

  async incrementWindow(id: number, conn?: mysql.PoolConnection): Promise<void> {
    const db: mysql.Pool | mysql.PoolConnection = conn ?? this.pool;
    await db.execute(
      'UPDATE notification_digest_windows SET count = count + 1 WHERE id = ?',
      [id],
    );
  }

  async insertWindow(
    userId: number,
    categorySlug: string,
    eventName: string,
    windowClosesAt: Date,
    conn?: mysql.PoolConnection,
  ): Promise<void> {
    const db: mysql.Pool | mysql.PoolConnection = conn ?? this.pool;
    await db.execute(
      `INSERT INTO notification_digest_windows
       (user_id, category_slug, event_name, count, window_opens_at, window_closes_at, is_aggregated)
       VALUES (?, ?, ?, 1, NOW(), ?, 0)`,
      [userId, categorySlug, eventName, windowClosesAt],
    );
  }

  async listDueWindows(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_digest_windows
       WHERE is_aggregated = 0 AND window_closes_at <= NOW()
       ORDER BY window_closes_at ASC LIMIT 50`,
    );
    return rows;
  }

  async markAggregated(id: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_digest_windows SET is_aggregated = 1 WHERE id = ?',
      [id],
    );
  }

  async listUnreadDigestUsers(since: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT n.user_id,
              COUNT(*) as notification_count,
              GROUP_CONCAT(DISTINCT nc.slug) as categories
       FROM notifications n
       LEFT JOIN notification_categories nc ON nc.id = n.category_id
       WHERE n.created_at >= ? AND n.is_read = 0
         AND (n.event_name IS NULL OR n.event_name <> 'system:digest')
       GROUP BY n.user_id
       HAVING notification_count > 0
       LIMIT 500`,
      [since],
    );
    return rows;
  }
}

export const digestRepository = new DigestRepository();
