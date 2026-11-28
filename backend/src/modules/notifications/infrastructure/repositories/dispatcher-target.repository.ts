import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket } from 'mysql2';

type RowData = RowDataPacket[];

export class DispatcherTargetRepository {
  private pool: mysql.Pool;

  constructor() {
    this.pool = getPool();
  }

  async findUserIdsByRole(roleSlug: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_roles ur ON u.id = ur.user_id
       JOIN roles r ON ur.role_id = r.id
       WHERE r.slug = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [roleSlug],
    );
    return rows;
  }

  async findUserIdsByPermission(permissionKey: string): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_roles ur ON u.id = ur.user_id AND ur.is_active = TRUE
       JOIN role_permissions rp ON ur.role_id = rp.role_id
       JOIN permissions p ON rp.permission_id = p.id
       WHERE p.permission_key = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [permissionKey],
    );
    return rows;
  }

  async findUserIdsByOrganisation(organisationId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_organisations uo ON u.id = uo.user_id
       WHERE uo.organisation_id = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [organisationId],
    );
    return rows;
  }

  async findUserIdsByBranch(branchId: number): Promise<RowData> {
    const [rows] = await this.pool.execute<RowData>(
      `SELECT DISTINCT u.id FROM users u
       JOIN user_branches ub ON u.id = ub.user_id
       WHERE ub.branch_id = ? AND u.account_status = 'active' AND u.deleted_at IS NULL`,
      [branchId],
    );
    return rows;
  }

  async listActiveUserIdsPage(limit: number, offset: number): Promise<RowData> {
    const [rows] = await this.pool.query<RowData>(
      'SELECT id FROM users WHERE account_status = \'active\' AND deleted_at IS NULL LIMIT ? OFFSET ?',
      [limit, offset],
    );
    return rows;
  }
}

export const dispatcherTargetRepository = new DispatcherTargetRepository();
