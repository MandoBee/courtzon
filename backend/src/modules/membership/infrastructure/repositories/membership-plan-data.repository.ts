import { getPool } from '../../../../database/mysql.js';
import { buildPagination, paginationClause } from '../../../../shared/utils/pagination.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';

type Row = RowDataPacket & Record<string, any>;

export interface MembershipPlanListFilters {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  status?: string;
}

export interface MembershipPlanInsert {
  code: string;
  name: string;
  description?: string;
  category: string;
  duration_type: string;
  duration_value: number;
  plan_type: string;
  duration_days: number;
  price: number;
  currency?: string;
  status?: string;
  is_default?: boolean;
  is_public?: boolean;
  sort_order?: number;
}

export interface MembershipPlanUpdate {
  code?: string;
  name?: string;
  description?: string;
  category?: string;
  duration_type?: string;
  duration_value?: number;
  plan_type?: string;
  duration_days?: number;
  price?: number;
  currency?: string;
  status?: string;
  is_default?: boolean;
  is_public?: boolean;
  sort_order?: number;
}

export interface MembershipBenefitInput {
  benefit_key: string;
  benefit_value: string;
  display_order?: number;
}

/**
 * Application-facing data access for the legacy membership plan catalogue
 * (membership_plans + membership_benefits). SQL, bind order and defaults live
 * here; lifecycle decisions remain in membershipPlanService.
 */
class MembershipPlanDataRepository {
  async list(filters: MembershipPlanListFilters): Promise<{
    rows: Row[];
    total: number;
    page: number;
    limit: number;
  }> {
    const pool = getPool();
    const where: string[] = [];
    const params: any[] = [];

    if (filters.search) {
      where.push('(mp.name LIKE ? OR mp.code LIKE ?)');
      params.push(`%${filters.search}%`, `%${filters.search}%`);
    }
    if (filters.category) {
      where.push('mp.category = ?');
      params.push(filters.category);
    }
    if (filters.status) {
      where.push('mp.status = ?');
      params.push(filters.status);
    }
    if (where.length === 0) where.push('1 = 1');

    const pag = buildPagination(filters.page, filters.limit);

    const [countRows] = await pool.execute<Row[]>(
      `SELECT COUNT(*) AS total FROM membership_plans mp WHERE ${where.join(' AND ')}`,
      params,
    );
    const total = countRows[0]?.total ?? 0;

    const [rows] = await pool.execute<Row[]>(
      `SELECT mp.* FROM membership_plans mp
       WHERE ${where.join(' AND ')}
       ORDER BY mp.sort_order ASC, mp.created_at DESC${paginationClause(pag)}`,
      params,
    );

    return { rows, total, page: pag.page, limit: pag.limit };
  }

  async findById(id: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT * FROM membership_plans WHERE id = ?`,
      [id],
    );
    return rows;
  }

  async listBenefits(planId: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT * FROM membership_benefits WHERE membership_plan_id = ? ORDER BY display_order ASC`,
      [planId],
    );
    return rows;
  }

  async findCode(code: string): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT id FROM membership_plans WHERE code = ? LIMIT 1`,
      [code],
    );
    return rows;
  }

  async insert(data: MembershipPlanInsert, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO membership_plans (code, name, description, category, duration_type, duration_value, plan_type, duration_days, price, currency, status, is_default, is_public, sort_order, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.code, data.name, data.description ?? null, data.category,
        data.duration_type, data.duration_value, data.plan_type, data.duration_days,
        data.price,
        data.currency ?? 'EGP', data.status ?? 'active',
        data.is_default ?? false, data.is_public ?? true,
        data.sort_order ?? 0, userId, userId,
      ],
    );
    return result.insertId;
  }

  async insertBenefits(planId: number, benefits: MembershipBenefitInput[]): Promise<void> {
    if (!benefits.length) return;
    const pool = getPool();
    const rows = benefits.map((b, i) => [planId, b.benefit_key, b.benefit_value, b.display_order ?? i + 1]);
    const placeholders = rows.map(() => '(?, ?, ?, ?)').join(', ');
    await pool.execute(
      `INSERT INTO membership_benefits (membership_plan_id, benefit_key, benefit_value, display_order) VALUES ${placeholders}`,
      rows.flat(),
    );
  }

  async findDuplicateCode(code: string, excludeId: number): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT id FROM membership_plans WHERE code = ? AND id != ? LIMIT 1`,
      [code, excludeId],
    );
    return rows;
  }

  async update(id: number, data: MembershipPlanUpdate, userId: number): Promise<void> {
    const pool = getPool();
    const fields: string[] = [];
    const params: any[] = [];
    const updatable: (keyof MembershipPlanUpdate)[] = [
      'code', 'name', 'description', 'category', 'duration_type',
      'duration_value', 'plan_type', 'duration_days', 'price', 'currency',
      'status', 'is_default', 'is_public', 'sort_order',
    ];
    for (const field of updatable) {
      if (data[field] !== undefined) {
        fields.push(`${field} = ?`);
        params.push(data[field]);
      }
    }
    if (!fields.length) return;

    fields.push('updated_at = NOW()');
    params.push(userId, id);
    await pool.execute(
      `UPDATE membership_plans SET ${fields.join(', ')}, updated_by = ? WHERE id = ?`,
      params,
    );
  }

  async deleteBenefits(planId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(`DELETE FROM membership_benefits WHERE membership_plan_id = ?`, [planId]);
  }

  async countActiveMemberships(planId: number): Promise<number> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT COUNT(*) AS cnt FROM user_memberships WHERE membership_plan_id = ? AND status = 'active'`,
      [planId],
    );
    return Number(rows[0]?.cnt ?? 0);
  }

  async deletePlan(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute(`DELETE FROM membership_plans WHERE id = ?`, [id]);
  }

  async listCategories(): Promise<Row[]> {
    const pool = getPool();
    const [rows] = await pool.execute<Row[]>(
      `SELECT DISTINCT category FROM membership_plans WHERE status != 'archived' ORDER BY category`,
    );
    return rows;
  }
}

export const membershipPlanDataRepository = new MembershipPlanDataRepository();
