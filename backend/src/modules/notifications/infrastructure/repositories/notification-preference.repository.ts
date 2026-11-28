import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class NotificationPreferenceRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async listEnabledTypes(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT id, code, event_key, name, category, priority, default_channels
       FROM notification_types
       WHERE enabled = 1
       ORDER BY sort_order`,
    );
    return rows;
  }

  async listUserPreferences(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_notification_preferences WHERE user_id = ?`,
      [userId],
    );
    return rows;
  }

  async listUserChannelPreferences(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_channel_preferences WHERE user_id = ?`,
      [userId],
    );
    return rows;
  }

  async listActiveQuietHours(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_quiet_hours WHERE user_id = ? AND is_active = 1 ORDER BY weekday`,
      [userId],
    );
    return rows;
  }

  async findCategoryByTypeId(notificationTypeId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT category FROM notification_types WHERE id = ?',
      [notificationTypeId],
    );
    return rows;
  }

  async upsertChannelPreference(
    userId: number,
    categorySlug: string,
    channelsJson: string,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO user_channel_preferences (user_id, category_slug, channels, is_active)
       VALUES (?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE channels = VALUES(channels)`,
      [userId, categorySlug, channelsJson],
    );
  }

  async upsertNotificationPreference(
    userId: number,
    notificationTypeId: number,
    isAllowed: boolean | undefined,
    pushEnabled: boolean | undefined,
    emailEnabled: boolean | undefined,
    smsEnabled: boolean | undefined,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO user_notification_preferences (user_id, category_id, is_allowed, push_enabled, email_enabled, sms_enabled)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE is_allowed = VALUES(is_allowed), push_enabled = VALUES(push_enabled),
       email_enabled = VALUES(email_enabled), sms_enabled = VALUES(sms_enabled)`,
      [
        userId,
        notificationTypeId,
        isAllowed !== undefined ? (isAllowed ? 1 : 0) : 1,
        pushEnabled !== undefined ? (pushEnabled ? 1 : 0) : 1,
        emailEnabled !== undefined ? (emailEnabled ? 1 : 0) : 0,
        smsEnabled !== undefined ? (smsEnabled ? 1 : 0) : 0,
      ],
    );
  }

  async upsertQuietHoursWithActive(
    userId: number,
    weekday: string | null | undefined,
    startTime: string,
    endTime: string,
    timezone: string | undefined,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO user_quiet_hours (user_id, weekday, start_time, end_time, timezone, is_active)
       VALUES (?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE start_time = VALUES(start_time), end_time = VALUES(end_time),
       timezone = VALUES(timezone), is_active = 1`,
      [userId, weekday ?? null, startTime, endTime, timezone ?? 'UTC'],
    );
  }

  async listActiveQuietHoursByWeekday(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_quiet_hours
       WHERE user_id = ? AND is_active = TRUE`,
      [userId],
    );
    return rows;
  }

  async listActiveQuietHoursByFieldOrder(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM user_quiet_hours
       WHERE user_id = ? AND is_active = TRUE
       ORDER BY FIELD(weekday, 'mon','tue','wed','thu','fri','sat','sun')`,
      [userId],
    );
    return rows;
  }

  async upsertQuietHours(
    userId: number,
    weekday: string | null,
    startTime: string,
    endTime: string,
    timezone: string,
  ): Promise<void> {
    await this.pool.execute(
      `INSERT INTO user_quiet_hours (user_id, weekday, start_time, end_time, timezone)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE start_time = VALUES(start_time), end_time = VALUES(end_time), timezone = VALUES(timezone)`,
      [userId, weekday, startTime, endTime, timezone],
    );
  }

  async deleteQuietHours(id: number, userId: number): Promise<void> {
    await this.pool.execute(
      'DELETE FROM user_quiet_hours WHERE id = ? AND user_id = ?',
      [id, userId],
    );
  }

  async findFailoverPreference(userId: number, categorySlug: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT failover_enabled, failover_chain FROM user_channel_preferences
       WHERE user_id = ? AND category_slug = ? AND is_active = TRUE
       LIMIT 1`,
      [userId, categorySlug],
    );
    return rows;
  }

  async findChannelPreference(userId: number, categorySlug: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT channels, failover_enabled, failover_chain FROM user_channel_preferences
       WHERE user_id = ? AND category_slug = ? AND is_active = TRUE
       LIMIT 1`,
      [userId, categorySlug],
    );
    return rows;
  }

  async findUserChannels(userId: number, categorySlug: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT channels FROM user_channel_preferences WHERE user_id = ? AND category_slug = ? AND is_active = 1`,
      [userId, categorySlug],
    );
    return rows;
  }
}

export const notificationPreferenceRepository = new NotificationPreferenceRepository();
