import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';

type RowData = mysql.RowDataPacket[];

export interface OrgDashboardDataRows {
  todayStats: any;
  weeklyTrend: RowData;
  monthlyTrend: RowData;
  topResources: RowData;
  occupiedSlots: any;
  totalSlots: any;
  pendingAccess: any;
  pendingCoaches: any;
  branchCount: any;
  resourceCount: any;
  memberCount: any;
}

/**
 * Business-data repository for organisation-portal reads/writes that previously
 * lived directly in OrgPortalService. Uses the shared pool; the service keeps
 * all validation, event emission and response mapping.
 */
export const orgPortalDataRepository = {
  async findActiveSubscriptionSnapshot(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT os.plan_id, sp.plan_name, sp.price_monthly, sp.price_yearly, os.billing_cycle, os.end_date
       FROM organisation_subscriptions os
       LEFT JOIN subscription_plans sp ON sp.id = os.plan_id
       WHERE os.organisation_id = ? AND os.subscription_status = 'active'
         AND (os.end_date IS NULL OR os.end_date >= CURDATE())
       ORDER BY os.created_at DESC LIMIT 1`,
      [orgId],
    );
    return rows;
  },

  async findRequestedPlan(planId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT plan_name, price_monthly, price_yearly, is_active, is_unlimited FROM subscription_plans WHERE id = ?`,
      [planId],
    );
    return rows;
  },

  async findUserForGatewayIntention(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT full_name, email, full_phone FROM users WHERE id = ?',
      [userId],
    );
    return rows;
  },

  async findDashboardOrg(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id, name, logo_url, is_verified, is_active, created_at FROM organisations WHERE id = ?',
      [orgId],
    );
    return rows;
  },

  async loadDashboardRows(orgId: number, today: string): Promise<OrgDashboardDataRows> {
    const pool = getPool();

    const [[todayStats]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS booking_count, COALESCE(SUM(total_amount), 0) AS revenue
       FROM bookings b
       JOIN branches br ON br.id = b.branch_id
       WHERE br.organisation_id = ? AND b.booking_date = ? AND b.booking_status NOT IN ('cancelled','no_show')`,
      [orgId, today],
    );
    const [weeklyTrend] = await pool.query<RowData>(
      `SELECT b.booking_date AS date, COUNT(*) AS count, COALESCE(SUM(b.total_amount), 0) AS revenue
       FROM bookings b
       JOIN branches br ON br.id = b.branch_id
       WHERE br.organisation_id = ? AND b.booking_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
         AND b.booking_status NOT IN ('cancelled','no_show')
       GROUP BY b.booking_date
       ORDER BY b.booking_date ASC`,
      [orgId],
    );
    const [monthlyTrend] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(b.booking_date, '%Y-%m') AS month, COALESCE(SUM(b.total_amount), 0) AS revenue
       FROM bookings b
       JOIN branches br ON br.id = b.branch_id
       WHERE br.organisation_id = ? AND b.booking_date >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
         AND b.booking_status NOT IN ('cancelled','no_show')
       GROUP BY DATE_FORMAT(b.booking_date, '%Y-%m')
       ORDER BY month ASC`,
      [orgId],
    );
    const [topResources] = await pool.query<RowData>(
      `SELECT r.id, r.name, COUNT(*) AS booking_count
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN branches br ON br.id = r.branch_id
       WHERE br.organisation_id = ? AND b.booking_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
         AND b.booking_status NOT IN ('cancelled','no_show')
       GROUP BY r.id, r.name
       ORDER BY booking_count DESC
       LIMIT 5`,
      [orgId],
    );
    const [[occupiedSlots]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS cnt FROM bookings b
       JOIN branches br ON br.id = b.branch_id
       WHERE br.organisation_id = ? AND b.booking_date = ? AND b.booking_status NOT IN ('cancelled','no_show')`,
      [orgId, today],
    );
    const [[totalSlots]] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(r.capacity), 0) AS cnt FROM resources r
       JOIN branches br ON br.id = r.branch_id
       WHERE br.organisation_id = ? AND r.is_active = 1`,
      [orgId],
    );
    const [[pendingAccess]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS cnt FROM branch_player_access bpa
       JOIN branches br ON br.id = bpa.branch_id
       WHERE br.organisation_id = ? AND bpa.status = 'pending'`,
      [orgId],
    );
    const [[pendingCoaches]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS cnt FROM coach_org_agreements WHERE organisation_id = ? AND status = 'pending'`,
      [orgId],
    );
    const [[branchCount]] = await pool.query<RowData>(
      'SELECT COUNT(*) AS cnt FROM branches WHERE organisation_id = ? AND deleted_at IS NULL',
      [orgId],
    );
    const [[resourceCount]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS cnt FROM resources r JOIN branches br ON br.id = r.branch_id WHERE br.organisation_id = ? AND r.deleted_at IS NULL`,
      [orgId],
    );
    const [[memberCount]] = await pool.query<RowData>(
      `SELECT COUNT(DISTINCT bpa.player_id) AS cnt FROM branch_player_access bpa
       JOIN branches br ON br.id = bpa.branch_id WHERE br.organisation_id = ? AND bpa.status = 'approved'`,
      [orgId],
    );

    return {
      todayStats,
      weeklyTrend,
      monthlyTrend,
      topResources,
      occupiedSlots,
      totalSlots,
      pendingAccess,
      pendingCoaches,
      branchCount,
      resourceCount,
      memberCount,
    };
  },
};
