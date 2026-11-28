import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface ContactSettingValueRow {
  value: unknown;
}

export interface ContactSportNameRow {
  name: string;
}

export interface ContactActiveCountryRow {
  id: number;
  name: string;
}

/**
 * Data access for the public contact form. All SQL and bind order live here;
 * the application layer keeps validation, subject/referral resolution,
 * notification, audit and error semantics.
 */
export const contactFormDataRepository = {
  async findAppSettingRow(settingKey: string): Promise<ContactSettingValueRow | null> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT value FROM app_settings WHERE setting_key = ? LIMIT 1',
      [settingKey],
    );
    return (rows[0] as ContactSettingValueRow | undefined) ?? null;
  },

  async findSystemSettingRow(settingKey: string): Promise<ContactSettingValueRow | null> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT value FROM system_settings WHERE setting_key = ? LIMIT 1',
      [settingKey],
    );
    return (rows[0] as ContactSettingValueRow | undefined) ?? null;
  },

  async findSportBySlug(slug: string): Promise<ContactSportNameRow | null> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT name FROM sports WHERE slug = ? LIMIT 1',
      [slug],
    );
    return (rows[0] as ContactSportNameRow | undefined) ?? null;
  },

  async findActiveCountryById(countryId: number): Promise<ContactActiveCountryRow | null> {
    const [rows] = await getPool().execute<RowData>(
      'SELECT id, name FROM countries WHERE id = ? AND is_active = 1 LIMIT 1',
      [countryId],
    );
    return (rows[0] as ContactActiveCountryRow | undefined) ?? null;
  },
};
