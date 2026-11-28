import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class NotificationSchedulerRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findUserLocaleCode(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT l.code FROM users u
       LEFT JOIN languages l ON l.id = u.language_id
       WHERE u.id = ? LIMIT 1`,
      [userId],
    );
    return rows;
  }
}

export const notificationSchedulerRepository = new NotificationSchedulerRepository();
