import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];
type Row = mysql.RowDataPacket;

export interface PushLogFilters {
  status?: string;
  platform?: string;
  from?: string;
  to?: string;
}

export interface PushLogPage {
  rows: RowData;
  total: number;
}

export interface MobileDashboardRows {
  totalTokens: RowData;
  platformBreakdown: RowData;
  pushStats: RowData;
  versionCount: RowData;
}

/**
 * Business-data operations backing the mobile presentation layer.
 * Each method owns its SQL, parameter construction, filtering, sorting and
 * pagination; the controller keeps validation, audit and response shaping.
 */
export const mobilePresentationRepository = {
  async getLatestAppVersion(platform: string | null): Promise<RowData> {
    const pool = getPool();
    let sql = `SELECT id, version, build_number, platform, min_version, is_forced, release_notes, download_url, created_at
               FROM app_versions WHERE is_active = 1`;
    const params: any[] = [];
    if (platform) {
      sql += ` AND platform = ?`;
      params.push(platform);
    }
    sql += ` ORDER BY created_at DESC LIMIT 1`;
    const [rows] = await pool.execute<RowData>(sql, params);
    return rows;
  },

  async listAppVersions(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM app_versions ORDER BY created_at DESC`,
    );
    return rows;
  },

  async createAppVersion(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO app_versions (version, build_number, platform, min_version, is_forced, is_active, release_notes, download_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [body.version, body.buildNumber || null, body.platform || null, body.minVersion || null,
       body.isForced ? 1 : 0, body.isActive !== undefined ? (body.isActive ? 1 : 0) : 1,
       body.releaseNotes || null, body.downloadUrl || null],
    );
    return (result as any).insertId;
  },

  async findAppVersion(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM app_versions WHERE id = ?`, [id]);
    return rows;
  },

  async updateAppVersion(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE app_versions SET version = COALESCE(?, version), build_number = COALESCE(?, build_number),
         platform = COALESCE(?, platform), min_version = COALESCE(?, min_version),
         is_forced = COALESCE(?, is_forced), is_active = COALESCE(?, is_active),
         release_notes = COALESCE(?, release_notes), download_url = COALESCE(?, download_url)
       WHERE id = ?`,
      [body.version ?? null, body.buildNumber ?? null, body.platform ?? null,
       body.minVersion ?? null, body.isForced ?? null, body.isActive ?? null,
       body.releaseNotes ?? null, body.downloadUrl ?? null, id],
    );
  },

  async getAppConfig(platform: string | null): Promise<RowData> {
    const pool = getPool();
    let sql = `SELECT config_key, config_value FROM app_config WHERE is_active = 1`;
    const params: any[] = [];
    if (platform) {
      sql += ` AND (platform = ? OR platform IS NULL)`;
      params.push(platform);
    }
    const [rows] = await pool.execute<RowData>(sql, params);
    return rows;
  },

  async listAppConfig(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM app_config ORDER BY config_key ASC`,
    );
    return rows;
  },

  async findAppConfig(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM app_config WHERE id = ?`, [id]);
    return rows;
  },

  async updateAppConfig(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE app_config SET config_key = COALESCE(?, config_key), config_value = COALESCE(?, config_value),
         description = COALESCE(?, description), platform = COALESCE(?, platform),
         is_active = COALESCE(?, is_active)
       WHERE id = ?`,
      [body.configKey ?? null, body.configValue ?? null, body.description ?? null,
       body.platform ?? null, body.isActive ?? null, id],
    );
  },

  async createAppConfig(body: any): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO app_config (config_key, config_value, description, platform, is_active)
       VALUES (?, ?, ?, ?, ?)`,
      [body.configKey, body.configValue || '', body.description || null,
       body.platform || null, body.isActive !== undefined ? (body.isActive ? 1 : 0) : 1],
    );
    return (result as any).insertId;
  },

  async getPushLog(filters: PushLogFilters, limit: number, offset: number): Promise<PushLogPage> {
    const pool = getPool();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.status) { conditions.push('pl.status = ?'); params.push(filters.status); }
    if (filters.platform) { conditions.push('pt.platform = ?'); params.push(filters.platform); }
    if (filters.from) { conditions.push('pl.created_at >= ?'); params.push(filters.from); }
    if (filters.to) { conditions.push('pl.created_at <= ?'); params.push(filters.to); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM push_log pl
       LEFT JOIN push_tokens pt ON pt.id = pl.push_token_id
       ${where}`,
      params,
    );
    const total = countRows[0].total;

    const [rows] = await pool.query<RowData>(
      `SELECT pl.*, pt.platform, pt.device_name, pt.token
       FROM push_log pl
       LEFT JOIN push_tokens pt ON pt.id = pl.push_token_id
       ${where}
       ORDER BY pl.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    return { rows, total };
  },

  async getDashboard(): Promise<MobileDashboardRows> {
    const pool = getPool();

    const [totalTokens] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM push_tokens WHERE is_active = 1`,
    );

    const [platformBreakdown] = await pool.execute<RowData>(
      `SELECT platform, COUNT(*) AS count FROM push_tokens WHERE is_active = 1 GROUP BY platform`,
    );

    const [pushStats] = await pool.execute<RowData>(
      `SELECT
         SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM push_log WHERE DATE(created_at) = CURDATE()`,
    );

    const [versionCount] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM app_versions`,
    );

    return { totalTokens, platformBreakdown, pushStats, versionCount };
  },
};
