import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

/**
 * P7-03 Wave B — Module 23 (realtime) room-resolution data access.
 *
 * Owns the four SQL reads previously embedded in socket-room-manager.ts.
 * Room naming, slug handling, ordering and error swallowing remain in the
 * application service. The pool is acquired in the constructor so that a
 * getPool() failure keeps its original propagation behaviour (outside the
 * service's try/catch) while no DB alias is exposed to the application layer.
 */
export class SocketRoomRepository {
  private readonly pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findOrganisationIds(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      'SELECT organisation_id FROM user_organisations WHERE user_id = ?',
      [userId],
    );
    return rows;
  }

  async findBranchIds(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT ub.branch_id FROM user_branches ub WHERE ub.user_id = ?`,
      [userId],
    );
    return rows;
  }

  async findSellerOrganisationIds(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT organisation_id FROM seller_profiles WHERE user_id = ? AND organisation_id IS NOT NULL AND deleted_at IS NULL`,
      [userId],
    );
    return rows;
  }

  async findActiveRoleSlugs(userId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT r.slug FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND ur.is_active = TRUE`,
      [userId],
    );
    return rows;
  }
}
