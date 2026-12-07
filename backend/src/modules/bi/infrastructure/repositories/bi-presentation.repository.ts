import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

export interface BiFilters {
  dateFrom?: string;
  dateTo?: string;
  kpiKey?: string;
  organisationId?: number;
  branchId?: number;
  groupBy?: string;
  limit?: number;
  offset?: number;
}

export interface ExecutiveDashboardRows {
  revenue30d: RowData;
  revenue7d: RowData;
  revenueToday: RowData;
  bookings30d: RowData;
  bookings7d: RowData;
  bookingsToday: RowData;
  activeUsers: RowData;
  activeOrgs: RowData;
  revenueTrend: RowData;
  bookingTrend: RowData;
  topOrgs: RowData;
  userGrowth: RowData;
}

export interface OrganisationDashboardRows {
  revenue30d: RowData;
  revenue7d: RowData;
  revenueToday: RowData;
  bookings30d: RowData;
  bookings7d: RowData;
  bookingsToday: RowData;
  revenueTrend: RowData;
  bookingTrend: RowData;
  userGrowth: RowData;
  branches: RowData;
  coachUtilization: RowData;
  courtUtilization: RowData;
}

export interface ReportData {
  rows: RowData;
  headers: string[];
}

/**
 * Business-data operations backing the BI presentation layer.
 * Each method owns its SQL, parameter construction, filtering, sorting and
 * pagination; the controller keeps parsing, validation and response shaping.
 */
export const biPresentationRepository = {
  async getExecutiveDashboard(): Promise<ExecutiveDashboardRows> {
    const pool = getPool();

    // payment_transactions exposes payment_status ('paid'), not status ('completed').
    const [revenue30d] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions
       WHERE payment_status = 'paid' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    );
    const [revenue7d] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions
       WHERE payment_status = 'paid' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
    );
    const [revenueToday] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM payment_transactions
       WHERE payment_status = 'paid' AND DATE(created_at) = CURDATE()`,
    );

    const [bookings30d] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    );
    const [bookings7d] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
    );
    const [bookingsToday] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE DATE(created_at) = CURDATE()`,
    );

    const [activeUsers] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM users
       WHERE last_login_at IS NOT NULL AND last_login_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    );

    const [activeOrgs] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM organisations WHERE is_active = 1`,
    );

    const [revenueTrend] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COALESCE(SUM(amount), 0) AS total
       FROM payment_transactions
       WHERE payment_status = 'paid' AND created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
       GROUP BY DATE_FORMAT(created_at, '%Y-%m')
       ORDER BY month ASC`,
    );

    const [bookingTrend] = await pool.query<RowData>(
      `SELECT DATE(created_at) AS date, COUNT(*) AS total
       FROM bookings
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
    );

    const [topOrgs] = await pool.query<RowData>(
      `SELECT o.id, o.name AS organisation_name, COALESCE(SUM(pt.amount), 0) AS revenue
       FROM organisations o
       LEFT JOIN bookings b ON b.organisation_id = o.id
       LEFT JOIN payment_transactions pt ON pt.booking_id = b.id AND pt.payment_status = 'paid'
       GROUP BY o.id, o.name
       ORDER BY revenue DESC
       LIMIT 10`,
    );

    const [userGrowth] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS total
       FROM users
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
       GROUP BY DATE_FORMAT(created_at, '%Y-%m')
       ORDER BY month ASC`,
    );

    return {
      revenue30d, revenue7d, revenueToday,
      bookings30d, bookings7d, bookingsToday,
      activeUsers, activeOrgs, revenueTrend, bookingTrend, topOrgs, userGrowth,
    };
  },

  async getOrganisationDashboard(orgId: string | number): Promise<OrganisationDashboardRows> {
    const pool = getPool();

    const [revenue30d] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(pt.amount), 0) AS total
       FROM payment_transactions pt
       JOIN bookings b ON b.id = pt.booking_id
       WHERE pt.payment_status = 'paid' AND b.organisation_id = ? AND pt.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
      [orgId],
    );
    const [revenue7d] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(pt.amount), 0) AS total
       FROM payment_transactions pt
       JOIN bookings b ON b.id = pt.booking_id
       WHERE pt.payment_status = 'paid' AND b.organisation_id = ? AND pt.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
      [orgId],
    );
    const [revenueToday] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(pt.amount), 0) AS total
       FROM payment_transactions pt
       JOIN bookings b ON b.id = pt.booking_id
       WHERE pt.payment_status = 'paid' AND b.organisation_id = ? AND DATE(pt.created_at) = CURDATE()`,
      [orgId],
    );

    const [bookings30d] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE organisation_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
      [orgId],
    );
    const [bookings7d] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE organisation_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
      [orgId],
    );
    const [bookingsToday] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM bookings
       WHERE organisation_id = ? AND DATE(created_at) = CURDATE()`,
      [orgId],
    );

    const [revenueTrend] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(pt.created_at, '%Y-%m') AS month, COALESCE(SUM(pt.amount), 0) AS total
       FROM payment_transactions pt
       JOIN bookings b ON b.id = pt.booking_id
       WHERE pt.payment_status = 'paid' AND b.organisation_id = ? AND pt.created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
       GROUP BY DATE_FORMAT(pt.created_at, '%Y-%m')
       ORDER BY month ASC`,
      [orgId],
    );

    const [bookingTrend] = await pool.query<RowData>(
      `SELECT DATE(created_at) AS date, COUNT(*) AS total
       FROM bookings
       WHERE organisation_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [orgId],
    );

    const [userGrowth] = await pool.query<RowData>(
      `SELECT DATE_FORMAT(u.created_at, '%Y-%m') AS month, COUNT(*) AS total
       FROM users u
       JOIN organisations o ON o.owner_id = u.id
       WHERE o.id = ? AND u.created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH)
       GROUP BY DATE_FORMAT(u.created_at, '%Y-%m')
       ORDER BY month ASC`,
      [orgId],
    );

    const [branches] = await pool.query<RowData>(
      `SELECT b.id, b.name,
         (SELECT COUNT(*) FROM bookings WHERE branch_id = b.id) AS total_bookings,
         (SELECT COALESCE(SUM(pt.amount), 0)
            FROM payment_transactions pt
            JOIN bookings bk ON bk.id = pt.booking_id
           WHERE bk.branch_id = b.id AND pt.payment_status = 'paid') AS revenue
       FROM branches b
       WHERE b.organisation_id = ?
       ORDER BY b.name`,
      [orgId],
    );

    const [coachUtilization] = await pool.query<RowData>(
      `SELECT c.id, u.full_name AS coach_name,
         (SELECT COUNT(*) FROM coach_sessions cs WHERE cs.coach_id = c.id AND cs.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS total_sessions,
         30 AS available_days
       FROM coaches c
       JOIN users u ON u.id = c.user_id
       WHERE c.organisation_id = ?
       ORDER BY total_sessions DESC`,
      [orgId],
    );

    const [courtUtilization] = await pool.query<RowData>(
      `SELECT r.id, r.name,
         (SELECT COUNT(*) FROM bookings WHERE resource_id = r.id AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS total_bookings,
         (SELECT COUNT(*) FROM resource_time_slots rts WHERE rts.resource_id = r.id AND rts.date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)) AS available_slots
       FROM resources r
       JOIN branches b ON b.id = r.branch_id
       WHERE b.organisation_id = ?
       ORDER BY r.name`,
      [orgId],
    );

    return {
      revenue30d, revenue7d, revenueToday,
      bookings30d, bookings7d, bookingsToday,
      revenueTrend, bookingTrend, userGrowth, branches, coachUtilization, courtUtilization,
    };
  },

  async listKpiSnapshots(filters: BiFilters): Promise<{ rows: RowData; total: number }> {
    const pool = getPool();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.kpiKey) { conditions.push('kpi_key = ?'); params.push(filters.kpiKey); }
    if (filters.dateFrom) { conditions.push('period_start >= ?'); params.push(filters.dateFrom); }
    if (filters.dateTo) { conditions.push('period_end <= ?'); params.push(filters.dateTo); }
    if (filters.organisationId) { conditions.push('organisation_id = ?'); params.push(filters.organisationId); }
    if (filters.branchId) { conditions.push('branch_id = ?'); params.push(filters.branchId); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitClause = filters.limit ? `LIMIT ${filters.limit}` : '';
    const offsetClause = filters.offset ? `OFFSET ${filters.offset}` : '';

    const [rows] = await pool.query<RowData>(
      `SELECT * FROM kpi_snapshots ${where} ORDER BY recorded_at DESC ${limitClause} ${offsetClause}`,
      params,
    );

    const [countResult] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total FROM kpi_snapshots ${where}`,
      params,
    );

    return { rows, total: Number(countResult[0]?.total ?? 0) };
  },

  async getReport(reportType: string, filters: BiFilters): Promise<ReportData | null> {
    const pool = getPool();

    const reportMappings: Record<string, { sql: string; params: any[]; headers: string[] }> = {
      revenue: {
        sql: `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COALESCE(SUM(amount), 0) AS revenue
              FROM payment_transactions
              WHERE payment_status = 'paid' ${filters.dateFrom ? 'AND created_at >= ?' : ''} ${filters.dateTo ? 'AND created_at <= ?' : ''}
              GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
              ORDER BY date ASC`,
        params: [filters.dateFrom, filters.dateTo].filter(Boolean),
        headers: ['Date', 'Revenue'],
      },
      bookings: {
        sql: `SELECT DATE(created_at) AS date, COUNT(*) AS bookings
              FROM bookings
              WHERE 1=1 ${filters.dateFrom ? 'AND created_at >= ?' : ''} ${filters.dateTo ? 'AND created_at <= ?' : ''}
              GROUP BY DATE(created_at)
              ORDER BY date ASC`,
        params: [filters.dateFrom, filters.dateTo].filter(Boolean),
        headers: ['Date', 'Bookings'],
      },
      users: {
        sql: `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS registrations
              FROM users
              WHERE 1=1 ${filters.dateFrom ? 'AND created_at >= ?' : ''} ${filters.dateTo ? 'AND created_at <= ?' : ''}
              GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
              ORDER BY date ASC`,
        params: [filters.dateFrom, filters.dateTo].filter(Boolean),
        headers: ['Date', 'Registrations'],
      },
      organisations: {
        sql: `SELECT o.name, o.created_at, o.is_active, ot.slug AS org_type
              FROM organisations o
              JOIN organisation_types ot ON ot.id = o.org_type_id
              WHERE 1=1 ${filters.dateFrom ? 'AND o.created_at >= ?' : ''} ${filters.dateTo ? 'AND o.created_at <= ?' : ''}
              ORDER BY o.created_at DESC`,
        params: [filters.dateFrom, filters.dateTo].filter(Boolean),
        headers: ['Name', 'Created At', 'Active', 'Type'],
      },
    };

    const mapping = reportMappings[reportType];
    if (!mapping) return null;

    const [rows] = await pool.query<RowData>(mapping.sql, mapping.params);
    return { rows, headers: mapping.headers };
  },

  async getWebVitals(filters: BiFilters): Promise<RowData> {
    const pool = getPool();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.dateFrom) { conditions.push('created_at >= ?'); params.push(filters.dateFrom); }
    if (filters.dateTo) { conditions.push('created_at <= ?'); params.push(filters.dateTo); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitClause = filters.limit ? `LIMIT ${filters.limit}` : '';

    const [vitals] = await pool.query<RowData>(
      `SELECT DATE(created_at) AS date,
         AVG(CASE WHEN metric_name = 'lcp' THEN metric_value END) AS avg_lcp,
         AVG(CASE WHEN metric_name = 'cls' THEN metric_value END) AS avg_cls,
         AVG(CASE WHEN metric_name = 'fcp' THEN metric_value END) AS avg_fcp,
         COUNT(*) AS sample_count
       FROM web_vitals_metrics ${where}
       GROUP BY DATE(created_at)
       ORDER BY date DESC
       ${limitClause}`,
      params,
    );
    return vitals;
  },

  async getClientErrors(filters: BiFilters): Promise<RowData> {
    const pool = getPool();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters.dateFrom) { conditions.push('created_at >= ?'); params.push(filters.dateFrom); }
    if (filters.dateTo) { conditions.push('created_at <= ?'); params.push(filters.dateTo); }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitClause = filters.limit ? `LIMIT ${filters.limit}` : '';

    const [errors] = await pool.query<RowData>(
      `SELECT error_message, stack_trace, error_type, COUNT(*) AS frequency,
         MIN(created_at) AS first_seen, MAX(created_at) AS last_seen
       FROM client_error_reports ${where}
       GROUP BY error_message, stack_trace, error_type
       ORDER BY frequency DESC
       ${limitClause}`,
      params,
    );
    return errors;
  },
};
