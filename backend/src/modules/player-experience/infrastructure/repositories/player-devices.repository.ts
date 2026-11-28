import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data source for the player's registered devices. Ownership holds
 * the deletion gate; the service interprets affectedRows and raises the
 * domain error.
 */
export const playerDevicesRepository = {
  async findDevices(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id, device_name, device_type, os, browser, last_seen_at AS last_active_at, created_at FROM user_devices WHERE user_id = ? ORDER BY last_seen_at DESC',
      [userId],
    );
    return rows;
  },

  async deleteOwnedDevice(userId: number, deviceId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<any>(
      'DELETE FROM user_devices WHERE id = ? AND user_id = ?', [deviceId, userId],
    );
    return result.affectedRows;
  },
};
