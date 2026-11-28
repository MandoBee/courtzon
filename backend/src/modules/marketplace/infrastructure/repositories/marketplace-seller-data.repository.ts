import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/** Seller profile, activation and upgrade-request data access. */
export const marketplaceSellerDataRepository = {
  async findPublicUserProfile(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT full_name, avatar_url FROM users WHERE id = ?',
      [userId],
    );
    return rows;
  },

  async activateSelling(userId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      'UPDATE users SET has_activated_selling = 1 WHERE id = ?',
      [userId],
    );
  },

  async findSellingActivation(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT has_activated_selling FROM users WHERE id = ?',
      [userId],
    );
    return rows;
  },

  async insertUpgradeRequest(
    organisationId: number,
    requestedBy: number,
    requestedPlanId: number | null,
    notes: string | null,
  ): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO organisation_upgrade_requests (organisation_id, requested_by, requested_plan_id, status, notes)
       VALUES (?, ?, ?, 'pending', ?)`,
      [organisationId, requestedBy, requestedPlanId, notes],
    );
    return (result as any).insertId;
  },

  async findPendingUpgradeRequest(organisationId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM organisation_upgrade_requests
       WHERE organisation_id = ? AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
      [organisationId],
    );
    return rows;
  },

  async approveUpgradeRequest(requestId: number, adminUserId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE organisation_upgrade_requests SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?`,
      [adminUserId, requestId],
    );
  },
};
