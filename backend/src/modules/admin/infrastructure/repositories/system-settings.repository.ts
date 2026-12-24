import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';
import type { Pagination } from '../../../../shared/utils/pagination.js';
import { paginationClause } from '../../../../shared/utils/pagination.js';
import { isPlatformContactKey } from '../../../platform-contact/domain/platform-contact.js';

type RowData = mysql.RowDataPacket[];

export interface SettingRow {
  id: number;
  category: string;
  key: string;
  value: unknown;
  value_type: string;
  description: string | null;
  display_name: string | null;
  unit: string | null;
  min_value: string | null;
  max_value: string | null;
  allowed_values: string | null;
  placeholder: string | null;
  help_text: string | null;
  sort_order: number;
  is_visible: number;
  is_required: number;
  is_public: number;
  is_editable: number;
  scope: string;
  restart_policy: string | null;
  feature_flag: string | null;
  setting_version: number;
  validation_rules: string | null;
  created_at: string;
  updated_at: string;
  created_by: number | null;
  updated_by: number | null;
}

export interface ConfigurationProfileRow {
  id: number;
  name: string;
  [column: string]: unknown;
}

export interface ConfigurationProfileSettingRow {
  profile_id: number;
  setting_key: string;
  setting_value: string;
}

export interface MetadataRows {
  categories: RowData;
  scopes: RowData;
  types: RowData;
  settings: RowData;
}

function protectedSettingError(key: string): Error {
  return Object.assign(
    new Error(`Setting "${key}" is protected and can only be modified through the Platform Contact & Location API`),
    {
      statusCode: 403,
      errorCode: 'PLATFORM_CONTACT_PROTECTED',
      code: 'PLATFORM_CONTACT_PROTECTED',
    },
  );
}

function assertNotPlatformContactKey(key: string): void {
  if (isPlatformContactKey(key)) {
    throw protectedSettingError(key);
  }
}

export const systemSettingsRepository = {
  async listSettings(
    filters: { category?: string; search?: string },
    pag: Pagination,
  ): Promise<{ rows: SettingRow[]; total: number }> {
    const pool = getPool();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.category) {
      conditions.push('s.category = ?');
      params.push(filters.category);
    }
    if (filters.search) {
      conditions.push('(s.key LIKE ? OR s.description LIKE ?)');
      params.push(`%${filters.search}%`, `%${filters.search}%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) as total FROM system_settings s ${where}`,
      params,
    );
    const total = countRows[0]?.total || 0;

    const [rows] = await pool.execute<RowData>(
      `SELECT s.* FROM system_settings s ${where} ORDER BY s.category, s.key${paginationClause(pag)}`,
      params,
    );

    return { rows: rows as unknown as SettingRow[], total };
  },

  async findByKey(key: string, connection?: mysql.PoolConnection): Promise<SettingRow | null> {
    const [rows] = await (connection ?? getPool()).execute<RowData>(
      'SELECT * FROM system_settings WHERE `key` = ? LIMIT 1',
      [key],
    );
    if (!rows.length) return null;
    return rows[0] as unknown as SettingRow;
  },

  async findByKeys(keys: readonly string[], connection?: mysql.PoolConnection): Promise<SettingRow[]> {
    if (keys.length === 0) return [];
    const placeholders = keys.map(() => '?').join(', ');
    const [rows] = await (connection ?? getPool()).execute<RowData>(
      `SELECT * FROM system_settings WHERE \`key\` IN (${placeholders})`,
      [...keys],
    );
    return rows as unknown as SettingRow[];
  },

  async updateSettingValue(value: string, userId: number, key: string, connection?: mysql.PoolConnection): Promise<void> {
    assertNotPlatformContactKey(key);
    await (connection ?? getPool()).execute(
      'UPDATE system_settings SET value = ?, updated_by = ? WHERE `key` = ?',
      [value, userId, key],
    );
  },

  /** Dedicated writer used only by the Super Admin platform-contact service. */
  async updatePlatformContactSettingValue(
    value: string,
    userId: number,
    key: string,
    connection?: mysql.PoolConnection,
  ): Promise<void> {
    if (!isPlatformContactKey(key)) {
      throw Object.assign(
        new Error(`Setting "${key}" is not a Platform Contact & Location setting`),
        {
          statusCode: 403,
          errorCode: 'PLATFORM_CONTACT_KEY_INVALID',
          code: 'PLATFORM_CONTACT_KEY_INVALID',
        },
      );
    }
    await (connection ?? getPool()).execute(
      'UPDATE system_settings SET value = ?, updated_by = ? WHERE `key` = ?',
      [value, userId, key],
    );
  },

  async insertHistory(
    key: string,
    oldValue: string | null,
    newValue: string,
    userId: number,
    connection?: mysql.PoolConnection,
  ): Promise<void> {
    await (connection ?? getPool()).execute(
      `INSERT INTO application_settings_history (setting_key, old_value, new_value, changed_by, created_at)
       VALUES (?, ?, ?, ?, NOW())`,
      [key, oldValue, newValue, userId],
    );
  },

  async listProfiles(): Promise<{
    profiles: ConfigurationProfileRow[];
    settings: ConfigurationProfileSettingRow[];
  }> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM configuration_profiles WHERE is_archived = 0 ORDER BY category, name',
    ) as any;
    const [sRows] = await pool.execute<RowData>(
      'SELECT * FROM configuration_profile_settings',
    ) as any;
    return { profiles: rows, settings: sRows };
  },

  async insertProfile(
    name: string,
    description: string | null,
    category: string,
    scope: string,
    userId: number,
  ): Promise<number> {
    const [result] = await getPool().execute(
      'INSERT INTO configuration_profiles (name, description, category, scope, created_by) VALUES (?, ?, ?, ?, ?)',
      [name, description, category, scope, userId],
    ) as any;
    return result.insertId;
  },

  async insertProfileSetting(profileId: number, key: string, value: string): Promise<void> {
    assertNotPlatformContactKey(key);
    await getPool().execute(
      'INSERT INTO configuration_profile_settings (profile_id, setting_key, setting_value) VALUES (?, ?, ?)',
      [profileId, key, value],
    );
  },

  async findProfileSettings(profileId: number): Promise<ConfigurationProfileSettingRow[]> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT setting_key, setting_value FROM configuration_profile_settings WHERE profile_id = ?',
      [profileId],
    ) as any;
    return rows;
  },

  async deleteProfile(profileId: number): Promise<void> {
    await getPool().execute('DELETE FROM configuration_profiles WHERE id = ?', [profileId]);
  },

  async archiveProfile(profileId: number): Promise<void> {
    await getPool().execute('UPDATE configuration_profiles SET is_archived = 1 WHERE id = ?', [profileId]);
  },

  async countHistory(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT COUNT(*) as total FROM application_settings_history',
    ) as any;
    return rows;
  },

  async listHistory(limit: number, offset: number): Promise<RowData> {
    const [rows] = await getPool().query<RowData>(
      `SELECT h.*, u.full_name AS changed_by_name FROM application_settings_history h LEFT JOIN users u ON u.id = h.changed_by ORDER BY h.created_at DESC LIMIT ? OFFSET ?`,
      [String(limit), String(offset)],
    );
    return rows;
  },

  async listCategories(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT DISTINCT category FROM system_settings ORDER BY category',
    );
    return rows;
  },

  async getMetadataRows(): Promise<MetadataRows> {
    const pool = getPool();
    const [catRows] = await pool.execute<RowData>(
      'SELECT DISTINCT COALESCE(category, \'general\') as cat FROM system_settings ORDER BY cat',
    ) as any;
    const [scopeRows] = await pool.execute<RowData>(
      'SELECT DISTINCT COALESCE(scope, \'global\') as sc FROM system_settings ORDER BY sc',
    ) as any;
    const [typeRows] = await pool.execute<RowData>(
      'SELECT DISTINCT COALESCE(value_type, \'string\') as vt FROM system_settings ORDER BY vt',
    ) as any;
    const [allRows] = await pool.execute<RowData>(
      'SELECT * FROM system_settings ORDER BY COALESCE(sort_order, 100), `key`',
    ) as any;
    return { categories: catRows, scopes: scopeRows, types: typeRows, settings: allRows };
  },

  async findPublicSettings(): Promise<RowData> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT `key`, value, value_type FROM system_settings WHERE is_public = 1',
    );
    return rows;
  },
};
