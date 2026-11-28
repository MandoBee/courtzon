import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export type CancellationPolicyScope = 'branch_id' | 'organisation_id';

export const entitlementBookingRepository = {
  async findCancellationPolicyLevel(organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT cancellation_policy_level FROM organisations WHERE id = ?`,
      [organisationId],
    );
    return rows;
  },

  async findMaxCancellationWindow(scope: CancellationPolicyScope, policyId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT MAX(cancellation_window_minutes) as max_window
       FROM cancellation_policies
       WHERE ${scope} = ? AND is_active = 1`,
      [policyId],
    );
    return rows;
  },
};
