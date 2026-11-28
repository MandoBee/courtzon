import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';

type RowData = RowDataPacket[];

/**
 * Business-data access for notification platform configuration screens.
 * Dynamic UPDATE column sets, defaults, JSON coercion and condition writes are
 * owned here so the presentation layer never builds SQL or forwards params.
 */

export const notificationConfigPresentationRepository = {
  // ── Global Settings ──

  async listGlobalSettings(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM notification_global_settings ORDER BY setting_key',
    );
    return rows;
  },

  async upsertGlobalSetting(key: any, value: any): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'INSERT INTO notification_global_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
      [key, String(value)],
    );
  },

  // ── Retry Policies ──

  async listRetryPolicies(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM notification_retry_policies ORDER BY id',
    );
    return rows;
  },

  async updateRetryPolicy(id: any, body: any): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      policyKey: 'policy_key',
      categorySlug: 'category_slug',
      maxRetries: 'max_retries',
      retryDelayMs: 'retry_delay_ms',
      exponentialBackoff: 'exponential_backoff',
      maxDelayMs: 'max_delay_ms',
      isActive: 'is_active',
    };
    for (const [k, c] of Object.entries(map)) {
      if (body[k] !== undefined) { fields.push(`${c} = ?`); params.push(body[k]); }
    }
    if (!fields.length) return;
    params.push(Number(id));
    await pool.execute(
      `UPDATE notification_retry_policies SET ${fields.join(', ')} WHERE id = ?`,
      params,
    );
  },

  async createRetryPolicy(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO notification_retry_policies (policy_key, category_slug, max_retries, retry_delay_ms, exponential_backoff, max_delay_ms, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        body.policyKey,
        body.categorySlug || null,
        body.maxRetries || 3,
        body.retryDelayMs || 30000,
        body.exponentialBackoff !== undefined ? body.exponentialBackoff : 1,
        body.maxDelayMs || 300000,
        body.isActive !== undefined ? body.isActive : 1,
      ],
    );
    return result.insertId;
  },

  async deleteRetryPolicy(id: any): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM notification_retry_policies WHERE id = ?', [Number(id)]);
  },

  // ── Notification Rules ──

  async listRules(): Promise<RowData> {
    const pool = getPool();
    const [rules] = await pool.execute<RowData>(
      `SELECT r.*, (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', c.id, 'field', c.field, 'operator', c.operator, 'value', c.value))
        FROM notification_rule_conditions c WHERE c.rule_id = r.id) AS conditions
       FROM notification_rules r ORDER BY r.priority, r.id`,
    );
    return rules;
  },

  async updateRule(id: any, body: any): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = {
      name: 'name',
      description: 'description',
      eventName: 'event_name',
      categorySlug: 'category_slug',
      isActive: 'is_active',
      priority: 'priority',
      action: 'action',
      actionData: 'action_data',
    };
    for (const [k, c] of Object.entries(map)) {
      if (body[k] !== undefined) {
        fields.push(`${c} = ?`);
        params.push(typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]);
      }
    }
    if (fields.length) {
      params.push(Number(id));
      await pool.execute(`UPDATE notification_rules SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    if (body.conditions) {
      await pool.execute('DELETE FROM notification_rule_conditions WHERE rule_id = ?', [Number(id)]);
      for (const c of body.conditions) {
        await pool.execute(
          'INSERT INTO notification_rule_conditions (rule_id, field, operator, value) VALUES (?, ?, ?, ?)',
          [Number(id), c.field, c.operator, c.value],
        );
      }
    }
  },

  async createRule(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO notification_rules (name, description, event_name, category_slug, is_active, priority, action, action_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.name,
        body.description || null,
        body.eventName || null,
        body.categorySlug || null,
        body.isActive !== undefined ? body.isActive : 1,
        body.priority || 100,
        body.action,
        body.actionData ? JSON.stringify(body.actionData) : null,
      ],
    );
    if (body.conditions?.length) {
      for (const c of body.conditions) {
        await pool.execute(
          'INSERT INTO notification_rule_conditions (rule_id, field, operator, value) VALUES (?, ?, ?, ?)',
          [(result as any).insertId, c.field, c.operator, c.value],
        );
      }
    }
    return result.insertId;
  },

  async deleteRule(id: any): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM notification_rules WHERE id = ?', [Number(id)]);
  },

  // ── Providers ──

  async listProviders(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM notification_providers ORDER BY priority, slug',
    );
    return rows;
  },

  async updateProvider(id: any, body: any): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    const map: Record<string, string> = { isEnabled: 'is_enabled', priority: 'priority', config: 'config' };
    for (const [k, c] of Object.entries(map)) {
      if (body[k] !== undefined) {
        fields.push(`${c} = ?`);
        params.push(typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]);
      }
    }
    if (!fields.length) return;
    params.push(Number(id));
    await pool.execute(`UPDATE notification_providers SET ${fields.join(', ')} WHERE id = ?`, params);
  },
};
