import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * Business-data access for the websocket reconnect snapshot. The placeholder
 * list is built from the caller-supplied queue ids; no raw SQL or parameter
 * array is accepted from the presentation layer.
 */
export const notificationReconnectRepository = {
  async listReconnectNotifications(ids: any[]): Promise<RowData> {
    if (!ids.length) return [];
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM notifications WHERE id IN (${ids.map(() => '?').join(',')}) AND deleted_at IS NULL`,
      ids,
    );
    return rows;
  },
};
