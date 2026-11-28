import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface DeviceRegistrationOptions {
  deviceName?: string;
  deviceType?: string;
  os?: string;
  browser?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface PushTokenRegistrationOptions {
  deviceName?: string;
  appVersion?: string;
  osVersion?: string;
  deviceModel?: string;
}

export class DeviceRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findByFingerprint(userId: number, deviceFingerprint: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id FROM user_devices WHERE user_id = ? AND device_fingerprint = ?',
      [userId, deviceFingerprint],
    );
    return rows;
  }

  async refreshExisting(
    deviceId: number,
    options: DeviceRegistrationOptions,
  ): Promise<void> {
    await this.pool.execute(
      'UPDATE user_devices SET last_seen_at = NOW(), ip_address = ?, user_agent = ?, device_name = COALESCE(?, device_name), device_type = COALESCE(?, device_type), os = COALESCE(?, os), browser = COALESCE(?, browser) WHERE id = ?',
      [
        options.ipAddress || null, options.userAgent || null,
        options.deviceName || null, options.deviceType || null,
        options.os || null, options.browser || null,
        deviceId,
      ],
    );
  }

  async insert(
    userId: number,
    deviceFingerprint: string,
    options: DeviceRegistrationOptions,
  ): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO user_devices (user_id, device_fingerprint, device_name, device_type, os, browser, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, deviceFingerprint, options.deviceName || null,
        options.deviceType || null, options.os || null, options.browser || null,
        options.ipAddress || null, options.userAgent || null,
      ],
    );
    return result.insertId;
  }

  async listForUser(userId: number, activeOnly: boolean): Promise<RowData> {
    let sql = 'SELECT * FROM user_devices WHERE user_id = ?';
    if (activeOnly) sql += ' AND is_active = TRUE';
    sql += ' ORDER BY last_seen_at DESC';
    const [rows] = await this.pool.execute<RowData>(sql, [userId]);
    return rows;
  }

  async deactivate(userId: number, deviceFingerprint: string): Promise<void> {
    await this.pool.execute(
      'UPDATE user_devices SET is_active = FALSE WHERE user_id = ? AND device_fingerprint = ?',
      [userId, deviceFingerprint],
    );
  }

  async touch(userId: number, deviceFingerprint: string): Promise<void> {
    await this.pool.execute(
      'UPDATE user_devices SET last_seen_at = NOW() WHERE user_id = ? AND device_fingerprint = ?',
      [userId, deviceFingerprint],
    );
  }

  async getActivePushTokens(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      "SELECT token, platform FROM push_tokens WHERE user_id = ? AND is_active = TRUE",
      [userId],
    );
    return rows;
  }

  async listPushTokens(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id, token, platform, device_name, is_active, created_at, updated_at
         FROM push_tokens WHERE user_id = ? ORDER BY created_at DESC`,
      [userId],
    );
    return rows;
  }

  async findPushToken(userId: number, token: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id, platform, device_name FROM push_tokens WHERE user_id = ? AND token = ? LIMIT 1',
      [userId, token],
    );
    return rows;
  }

  async findPushTokenIdForSave(userId: number, token: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT id FROM push_tokens WHERE user_id = ? AND token = ?',
      [userId, token],
    );
    return rows;
  }

  async refreshPushToken(
    tokenId: number,
    platform: 'ios' | 'android' | 'web',
    options?: PushTokenRegistrationOptions,
  ): Promise<void> {
    await this.pool.execute(
      'UPDATE push_tokens SET last_used_at = NOW(), is_active = TRUE, platform = ?, device_name = COALESCE(?, device_name), app_version = COALESCE(?, app_version), os_version = COALESCE(?, os_version), device_model = COALESCE(?, device_model) WHERE id = ?',
      [platform, options?.deviceName || null, options?.appVersion || null, options?.osVersion || null, options?.deviceModel || null, tokenId],
    );
  }

  async insertPushToken(
    userId: number,
    token: string,
    platform: 'ios' | 'android' | 'web',
    options?: PushTokenRegistrationOptions,
  ): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `INSERT INTO push_tokens (user_id, token, platform, device_name, app_version, os_version, device_model, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [userId, token, platform, options?.deviceName || null, options?.appVersion || null, options?.osVersion || null, options?.deviceModel || null],
    );
    return result.insertId;
  }

  async deactivatePushToken(userId: number, token: string): Promise<void> {
    await this.pool.execute(
      'UPDATE push_tokens SET is_active = FALSE WHERE user_id = ? AND token = ?',
      [userId, token],
    );
  }
}

export const deviceRepository = new DeviceRepository();
