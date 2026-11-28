import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';
import type { Pagination } from '../../../../shared/utils/pagination.js';
import { paginationClause } from '../../../../shared/utils/pagination.js';

type RowData = mysql.RowDataPacket[];

export interface FeatureFlagRow {
  id: number;
  flag_key: string;
  label: string;
  description: string | null;
  module: string;
  is_enabled: number;
  is_system: number;
  created_at: string;
  updated_at: string;
  [column: string]: unknown;
}

export interface FlagAssignment {
  column: 'flag_key' | 'label' | 'description' | 'module' | 'is_enabled';
  value: unknown;
}

export const featureFlagRepository = {
  async count(): Promise<number> {
    const [rows] = await getPool().execute<RowData>('SELECT COUNT(*) as total FROM feature_flags');
    return rows[0]?.total || 0;
  },

  async list(pag: Pagination): Promise<FeatureFlagRow[]> {
    const [rows] = await getPool().execute<RowData>(
      `SELECT * FROM feature_flags ORDER BY module, flag_key${paginationClause(pag)}`,
    );
    return rows as unknown as FeatureFlagRow[];
  },

  async findById(id: number): Promise<FeatureFlagRow[]> {
    const [rows] = await getPool().execute<RowData>('SELECT * FROM feature_flags WHERE id = ?', [id]);
    return rows as unknown as FeatureFlagRow[];
  },

  async setEnabled(id: number, enabled: boolean): Promise<void> {
    await getPool().execute(
      'UPDATE feature_flags SET is_enabled = ? WHERE id = ?',
      [enabled ? 1 : 0, id],
    );
  },

  async insert(
    flagKey: string,
    label: string,
    description: string | null,
    module: string,
    isEnabled: boolean,
  ): Promise<number> {
    const [result] = await getPool().execute<mysql.ResultSetHeader & RowData>(
      `INSERT INTO feature_flags (flag_key, label, description, module, is_enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [flagKey, label, description, module, isEnabled ? 1 : 0],
    );
    return result.insertId;
  },

  async updateFields(id: number, assignments: FlagAssignment[]): Promise<void> {
    const fields = assignments.map((assignment) => `${assignment.column} = ?`);
    const values: any[] = assignments.map((assignment) => assignment.value);
    values.push(id);
    await getPool().execute(
      `UPDATE feature_flags SET ${fields.join(', ')} WHERE id = ?`,
      values,
    );
  },

  async remove(id: number): Promise<void> {
    await getPool().execute('DELETE FROM feature_flags WHERE id = ?', [id]);
  },
};
