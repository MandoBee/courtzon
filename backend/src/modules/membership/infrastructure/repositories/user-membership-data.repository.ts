import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';

type Row = RowDataPacket & Record<string, any>;

export interface UserMembershipListFilters {
  status?: string;
  page?: number;
  limit?: number;
}

/**
 * Application-facing data access for user_memberships and membership_history.
 * State-machine decisions and date calculation stay in userMembershipService.
 */
class UserMembershipDataRepository {
  async findActivePlan(planId: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT * FROM membership_plans WHERE id = ? AND status = 'active'`,
      [planId],
    );
    return rows;
  }

  async findActiveOrFrozenForUser(userId: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT id FROM user_memberships WHERE user_id = ? AND status IN ('active', 'frozen') LIMIT 1`,
      [userId],
    );
    return rows;
  }

  async insert(userId: number, planId: number, startDate: string, endDate: string | null, renewalType: string): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO user_memberships (user_id, membership_plan_id, status, start_date, end_date, renewal_type)
       VALUES (?, ?, 'active', ?, ?, ?)`,
      [userId, planId, startDate, endDate, renewalType],
    );
    return result.insertId;
  }

  async insertAssignmentHistory(membershipId: number, userId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT INTO membership_history (user_membership_id, action, old_status, new_status, created_by)
       VALUES (?, 'assigned', NULL, 'active', ?)`,
      [membershipId, userId],
    );
  }

  async listByUser(userId: number, filters?: UserMembershipListFilters): Promise<Row[]> {
    const pool = getPool();
    const where: string[] = ['um.user_id = ?'];
    const params: any[] = [userId];

    if (filters?.status) {
      where.push('um.status = ?');
      params.push(filters.status);
    }

    const [rows] = await pool.execute<Row[]>(
      `SELECT um.*, mp.code AS plan_code, mp.name AS plan_name, mp.category AS plan_category
       FROM user_memberships um
       LEFT JOIN membership_plans mp ON mp.id = um.membership_plan_id
       WHERE ${where.join(' AND ')}
       ORDER BY um.created_at DESC`,
      params,
    );
    return rows;
  }

  async findById(id: number): Promise<Row | null> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(`SELECT * FROM user_memberships WHERE id = ?`, [id]);
    return rows.length ? rows[0] : null;
  }

  async freeze(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_memberships SET status = 'frozen', frozen_at = NOW() WHERE id = ?`,
      [id],
    );
  }

  async resume(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_memberships SET status = 'active', frozen_at = NULL WHERE id = ?`,
      [id],
    );
  }

  async cancel(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_memberships SET status = 'cancelled', cancelled_at = NOW() WHERE id = ?`,
      [id],
    );
  }

  async expire(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_memberships SET status = 'expired', expired_at = NOW() WHERE id = ?`,
      [id],
    );
  }

  async renew(userMembershipId: number, planId: number, startDate: string, endDate: string | null): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `UPDATE user_memberships
       SET status = 'active', membership_plan_id = ?, start_date = ?, end_date = ?,
           renewal_type = 'auto', cancelled_at = NULL, expired_at = NULL, frozen_at = NULL
       WHERE id = ?`,
      [planId, startDate, endDate, userMembershipId],
    );
  }

  async listHistory(userMembershipId: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT * FROM membership_history WHERE user_membership_id = ? ORDER BY created_at DESC`,
      [userMembershipId],
    );
    return rows;
  }

  async insertHistory(
    userMembershipId: number,
    action: string,
    oldStatus: string | null,
    newStatus: string,
    createdBy: number,
    notes?: string,
  ): Promise<void> {
    const pool = getPool();
    await pool.execute(
      `INSERT INTO membership_history (user_membership_id, action, old_status, new_status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userMembershipId, action, oldStatus, newStatus, notes ?? null, createdBy],
    );
  }
}

export const userMembershipDataRepository = new UserMembershipDataRepository();
