import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface TranslationLocaleRow {
  code: string;
}

const GRID_LOCALES_SQL = `SELECT code FROM languages WHERE is_active = TRUE AND code != 'en' ORDER BY sort_order, code`;
const ACTIVE_LOCALES_SQL = `SELECT code FROM languages WHERE is_active = TRUE ORDER BY sort_order, code`;

export const translationLocaleRepository = {
  async listGridLocaleRows(): Promise<TranslationLocaleRow[]> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(GRID_LOCALES_SQL);
    return rows as TranslationLocaleRow[];
  },

  async listActiveLocaleRows(): Promise<TranslationLocaleRow[]> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(ACTIVE_LOCALES_SQL);
    return rows as TranslationLocaleRow[];
  },
};
