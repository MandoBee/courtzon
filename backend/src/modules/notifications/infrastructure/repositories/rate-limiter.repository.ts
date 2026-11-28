import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/** Transactional executor accepted by rate-limit writes and reads. */
export type RateLimitConnection = mysql.PoolConnection;

type Queryable = mysql.Pool | mysql.PoolConnection;

function resolveExecutor(conn?: RateLimitConnection): Queryable {
  return conn ?? getPool();
}

/**
 * P7-03 Wave B / Module 1 audit follow-up.
 * Owns the notification_rate_limits SQL only. Window arithmetic, count
 * decisions and retryAfter calculations remain in rate-limiter.service.ts.
 * The optional executor preserves transactional consistency; SQL and binds are
 * always constructed here and never accepted from the caller.
 */
export class RateLimiterRepository {
  async sumWindowCount(
    userId: number,
    categorySlug: string,
    windowStart: Date,
    conn?: RateLimitConnection,
  ): Promise<RowData> {
    const db = resolveExecutor(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT COALESCE(SUM(count), 0) as total FROM notification_rate_limits
       WHERE user_id = ? AND category_slug = ?
       AND window_start >= ?`,
      [userId, categorySlug, windowStart],
    );
    return rows;
  }

  async findEarliestWindow(
    userId: number,
    categorySlug: string,
    conn?: RateLimitConnection,
  ): Promise<RowData> {
    const db = resolveExecutor(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT window_start FROM notification_rate_limits
       WHERE user_id = ? AND category_slug = ?
       ORDER BY window_start ASC LIMIT 1`,
      [userId, categorySlug],
    );
    return rows;
  }

  async incrementCount(
    userId: number,
    categorySlug: string,
    eventName: string,
    windowStart: Date,
    conn?: RateLimitConnection,
  ): Promise<void> {
    const db = resolveExecutor(conn);
    await db.execute(
      `INSERT INTO notification_rate_limits
       (user_id, category_slug, event_name, count, window_start)
       VALUES (?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE count = count + 1`,
      [userId, categorySlug, eventName, windowStart],
    );
  }
}

export const rateLimitRepository = new RateLimiterRepository();
