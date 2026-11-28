import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class AbTestingRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findActiveTest(eventName: string, categorySlug: string): Promise<RowData> {
    const [tests] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_ab_tests
       WHERE event_name = ? AND category_slug = ? AND is_active = TRUE
       AND (starts_at IS NULL OR starts_at <= NOW())
       AND (ends_at IS NULL OR ends_at >= NOW())
       LIMIT 1`,
      [eventName, categorySlug],
    );
    return tests;
  }

  async insertResult(
    testId: number,
    notificationId: number,
    userId: number,
    variant: 'A' | 'B',
    templateId: number,
    templateVersion: number | null,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO notification_ab_results
       (test_id, notification_id, user_id, variant, template_id, template_version)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [testId, notificationId, userId, variant, templateId, templateVersion],
    );
  }

  async recordAction(notificationId: number, action: string): Promise<void> {
    await this.pool.execute(
      `UPDATE notification_ab_results SET action = ? WHERE notification_id = ?`,
      [action, notificationId],
    );
  }

  async getResultCounts(testId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT variant, action, COUNT(*) as cnt FROM notification_ab_results
       WHERE test_id = ? GROUP BY variant, action`,
      [testId],
    );
    return rows;
  }

  async insertTest(
    testKey: string,
    templateIdA: number,
    templateIdB: number,
    categorySlug: string,
    eventName: string,
    trafficSplit: number,
    startsAt: Date | null,
    endsAt: Date | null,
    createdBy: number | null,
  ): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO notification_ab_tests
       (test_key, template_id_a, template_id_b, category_slug, event_name, traffic_split, starts_at, ends_at, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
      [testKey, templateIdA, templateIdB, categorySlug, eventName, trafficSplit, startsAt, endsAt, createdBy],
    );
    return result.insertId;
  }

  async listTests(activeOnly: boolean): Promise<RowData> {
    let sql = 'SELECT * FROM notification_ab_tests';
    if (activeOnly) sql += ' WHERE is_active = TRUE';
    sql += ' ORDER BY created_at DESC';
    const [rows] = await this.pool.execute<RowData>(sql);
    return rows;
  }

  async setActive(testId: number, active: boolean): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_ab_tests SET is_active = ? WHERE id = ?',
      [active ? 1 : 0, testId],
    );
  }
}

export const abTestingRepository = new AbTestingRepository();
