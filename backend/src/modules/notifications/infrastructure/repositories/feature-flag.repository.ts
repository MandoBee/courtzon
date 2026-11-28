import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class FeatureFlagRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async listFlags(): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT flag_key, is_enabled FROM notification_feature_flags',
    );
    return rows;
  }

  async upsertFlag(flagKey: string, enabled: boolean): Promise<void> {
    await this.pool.execute(
      `INSERT INTO notification_feature_flags (flag_key, label, is_enabled)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled)`,
      [flagKey, flagKey, enabled ? 1 : 0],
    );
  }
}

export const featureFlagRepository = new FeatureFlagRepository();
