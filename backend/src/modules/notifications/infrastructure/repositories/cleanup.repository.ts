import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export interface CleanupPolicyUpdate {
  retention_days?: number;
  is_enabled?: boolean;
}

export class CleanupRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async listEnabledPolicies(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_cleanup_policies
       WHERE is_enabled = TRUE`,
    );
    return rows;
  }

  async deleteExpiredRows(entityTable: string, cutoff: Date): Promise<number> {
    const [result] = await this.pool.execute<ResultSetHeader>(
      `DELETE FROM ${entityTable} WHERE created_at < ?`,
      [cutoff],
    );
    return result.affectedRows || 0;
  }

  async recordPolicyRun(policyId: number, deleted: number): Promise<void> {
    await this.pool.execute(
      'UPDATE notification_cleanup_policies SET last_run_at = NOW(), deleted_count = deleted_count + ? WHERE id = ?',
      [deleted, policyId],
    );
  }

  async listAllPolicies(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT * FROM notification_cleanup_policies ORDER BY retention_days ASC`,
    );
    return rows;
  }

  async updatePolicy(policyKey: string, updates: CleanupPolicyUpdate): Promise<void> {
    const setParts: string[] = [];
    const params: any[] = [];

    if (updates.retention_days !== undefined) {
      setParts.push('retention_days = ?');
      params.push(updates.retention_days);
    }
    if (updates.is_enabled !== undefined) {
      setParts.push('is_enabled = ?');
      params.push(updates.is_enabled ? 1 : 0);
    }

    if (!setParts.length) return;

    params.push(policyKey);
    await this.pool.execute(
      `UPDATE notification_cleanup_policies SET ${setParts.join(', ')} WHERE policy_key = ?`,
      params,
    );
  }
}

export const cleanupRepository = new CleanupRepository();
