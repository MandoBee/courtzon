import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * Business-data access for the enterprise notification admin presentation.
 *
 * The presentation layer keeps permission checks, request parsing, audit and
 * realtime concerns; every statement below (including dynamic filters and
 * JSON coercion) is owned by this repository.
 */

export interface CreateWebhookData {
  organisationId: any;
  url: any;
  secret: string;
  events?: any;
  headers?: any;
}

export interface UpdateWebhookData {
  url?: any;
  events?: any;
  isActive?: any;
}

export interface UpdateChannelPreferenceData {
  categorySlug: any;
  channels?: any;
  failoverEnabled?: any;
  failoverChain?: any;
}

export const notificationAdminPresentationRepository = {
  async listActiveTemplates(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM notification_templates
       WHERE is_active = TRUE ORDER BY event_name, locale`,
    );
    return rows;
  },

  async listWebhooks(organisationId?: any): Promise<RowData> {
    const pool = getPool();
    let sql = 'SELECT * FROM notification_webhooks';
    const params: any[] = [];
    if (organisationId) {
      sql += ' WHERE organisation_id = ?';
      params.push(Number(organisationId));
    }
    sql += ' ORDER BY created_at DESC';
    const [rows] = await pool.execute<RowData>(sql, params);
    return rows;
  },

  async createWebhook(data: CreateWebhookData): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO notification_webhooks
       (organisation_id, url, secret, events, headers, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        data.organisationId,
        data.url,
        data.secret,
        JSON.stringify({ events: data.events || [] }),
        data.headers ? JSON.stringify(data.headers) : null,
        1,
      ],
    );
    return result.insertId;
  },

  async updateWebhook(id: any, patch: UpdateWebhookData): Promise<void> {
    const pool = getPool();
    const setParts: string[] = [];
    const params: any[] = [];

    if (patch.url !== undefined) { setParts.push('url = ?'); params.push(patch.url); }
    if (patch.events !== undefined) { setParts.push('events = ?'); params.push(JSON.stringify({ events: patch.events })); }
    if (patch.isActive !== undefined) { setParts.push('is_active = ?'); params.push(patch.isActive ? 1 : 0); }

    if (!setParts.length) return;
    params.push(Number(id));
    await pool.execute(
      `UPDATE notification_webhooks SET ${setParts.join(', ')} WHERE id = ?`,
      params,
    );
  },

  async deleteWebhook(id: any): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM notification_webhooks WHERE id = ?', [Number(id)]);
  },

  async listUserChannelPreferences(userId: any): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM user_channel_preferences WHERE user_id = ? ORDER BY category_slug`,
      [userId],
    );
    return rows;
  },

  async upsertUserChannelPreference(userId: any, data: UpdateChannelPreferenceData): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT INTO user_channel_preferences (user_id, category_slug, channels, failover_enabled, failover_chain)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE channels = VALUES(channels), failover_enabled = VALUES(failover_enabled), failover_chain = VALUES(failover_chain)`,
      [
        userId,
        data.categorySlug,
        JSON.stringify(data.channels || ['in_app']),
        data.failoverEnabled ? 1 : 0,
        data.failoverChain ? JSON.stringify(data.failoverChain) : null,
      ],
    );
  },

  async listAuditTrail(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM notification_audit_trail
       ORDER BY created_at DESC LIMIT 100`,
    );
    return rows;
  },
};
