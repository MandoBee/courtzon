import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data operations for the organisation portal presentation layer.
 *
 * Every method owns its SQL, parameter construction, dynamic WHERE building,
 * nested reads and transaction lifecycle. The controller keeps request
 * parsing, authorisation, business rules, audit and response shaping.
 */
export const orgPortalPresentationRepository = {
  // ── Announcements ─────────────────────────────────────────────────────────

  async listAnnouncements(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT * FROM org_announcements WHERE organisation_id = ? ORDER BY created_at DESC', [orgId],
    );
    return rows;
  },

  async createAnnouncement(orgId: number, body: any, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<mysql.ResultSetHeader>(
      'INSERT INTO org_announcements (organisation_id, title, content, priority, status, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [orgId, body.title, body.content, body.priority || 'normal', body.status || 'draft', userId],
    );
    return (result as any).insertId;
  },

  async updateAnnouncement(announcementId: number, body: any): Promise<void> {
    const pool = getPool();
    const fields: string[] = []; const params: any[] = [];
    if (body.title !== undefined) { fields.push('title = ?'); params.push(body.title); }
    if (body.content !== undefined) { fields.push('content = ?'); params.push(body.content); }
    if (body.priority !== undefined) { fields.push('priority = ?'); params.push(body.priority); }
    if (body.status !== undefined) { fields.push('status = ?'); params.push(body.status); }
    if (fields.length) {
      params.push(announcementId);
      await pool.execute(`UPDATE org_announcements SET ${fields.join(', ')}, updated_at = NOW() WHERE id = ?`, params);
    }
  },

  async deleteAnnouncement(announcementId: number): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM org_announcements WHERE id = ?', [announcementId]);
  },

  async publishAnnouncement(announcementId: number): Promise<void> {
    const pool = getPool();
    await pool.execute(
      "UPDATE org_announcements SET status = 'published', published_at = NOW() WHERE id = ?", [announcementId],
    );
  },

  // ── Documents & Gallery ───────────────────────────────────────────────────

  async listOrgDocuments(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT * FROM uploads WHERE entity_type = 'organisation' AND entity_id = ? AND file_category = 'document' ORDER BY created_at DESC`,
      [orgId],
    );
    return rows;
  },

  async deleteOrgDocument(documentId: number): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM uploads WHERE id = ? AND entity_type = \'organisation\' AND file_category = \'document\'', [documentId]);
  },

  async listOrgGallery(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT * FROM uploads WHERE entity_type = 'organisation' AND entity_id = ? AND file_category = 'image' ORDER BY created_at DESC`,
      [orgId],
    );
    return rows;
  },

  async deleteOrgGallery(imageId: number): Promise<void> {
    const pool = getPool();
    await pool.execute('DELETE FROM uploads WHERE id = ? AND entity_type = \'organisation\' AND file_category = \'image\'', [imageId]);
  },

  // ── Reports ───────────────────────────────────────────────────────────────

  async getBookingReport(orgId: number, from: string, to: string) {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT b.*, r.name AS resource_name, br.name AS branch_name, u.full_name AS player_name
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN branches br ON br.id = r.branch_id
       LEFT JOIN users u ON u.id = b.user_id
       WHERE br.organisation_id = ? AND b.booking_date BETWEEN ? AND ?
       ORDER BY b.booking_date DESC, b.start_time ASC`,
      [orgId, from, to],
    );

    const [[summary]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS total, COALESCE(SUM(b.total_amount), 0) AS total_revenue,
              COALESCE(SUM(CASE WHEN b.booking_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
              COALESCE(SUM(CASE WHEN b.booking_status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN branches br ON br.id = r.branch_id
       WHERE br.organisation_id = ? AND b.booking_date BETWEEN ? AND ?`,
      [orgId, from, to],
    );

    return { rows, summary };
  },

  async getRevenueReport(orgId: number, from: string, to: string) {
    const pool = getPool();
    const [dailyRevenue] = await pool.query<RowData>(
      `SELECT b.booking_date AS date, COALESCE(SUM(b.total_amount), 0) AS revenue
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN branches br ON br.id = r.branch_id
       WHERE br.organisation_id = ? AND b.booking_date BETWEEN ? AND ? AND b.booking_status = 'completed'
       GROUP BY b.booking_date ORDER BY b.booking_date`,
      [orgId, from, to],
    );

    const [[totals]] = await pool.query<RowData>(
      `SELECT COALESCE(SUM(b.total_amount), 0) AS total_revenue,
              COUNT(*) AS total_transactions,
              COALESCE(AVG(b.total_amount), 0) AS avg_transaction
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN branches br ON br.id = r.branch_id
       WHERE br.organisation_id = ? AND b.booking_date BETWEEN ? AND ? AND b.booking_status = 'completed'`,
      [orgId, from, to],
    );

    return { dailyRevenue, totals };
  },

  async getMemberReport(orgId: number) {
    const pool = getPool();
    const [byStatus] = await pool.query<RowData>(
      `SELECT bpa.status, COUNT(*) AS count
       FROM branch_player_access bpa
       JOIN branches br ON br.id = bpa.branch_id
       WHERE br.organisation_id = ?
       GROUP BY bpa.status`,
      [orgId],
    );

    const [byBranch] = await pool.query<RowData>(
      `SELECT br.id, br.name, COUNT(DISTINCT bpa.player_id) AS member_count
       FROM branches br
       LEFT JOIN branch_player_access bpa ON bpa.branch_id = br.id AND bpa.status = 'approved'
       WHERE br.organisation_id = ? AND br.deleted_at IS NULL
       GROUP BY br.id, br.name
       ORDER BY member_count DESC`,
      [orgId],
    );

    const [[total]] = await pool.query<RowData>(
      `SELECT COUNT(DISTINCT bpa.player_id) AS total
       FROM branch_player_access bpa
       JOIN branches br ON br.id = bpa.branch_id
       WHERE br.organisation_id = ? AND bpa.status = 'approved'`,
      [orgId],
    );

    return { byStatus, byBranch, total };
  },

  // ── Club Profile ──────────────────────────────────────────────────────────

  async getClubProfile(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT o.*, ot.name AS org_type_name, c.name AS country_name
       FROM organisations o
       LEFT JOIN organisation_types ot ON ot.id = o.organisation_type_id
       LEFT JOIN countries c ON c.id = o.country_id
       WHERE o.id = ?`,
      [orgId],
    );
    return rows;
  },

  async updateClubProfile(orgId: number, body: any): Promise<void> {
    const pool = getPool();
    const fields: string[] = []; const params: any[] = [];
    if (body.name !== undefined) { fields.push('name = ?'); params.push(body.name); }
    if (body.description !== undefined) { fields.push('description = ?'); params.push(body.description); }
    if (body.email !== undefined) { fields.push('email = ?'); params.push(body.email); }
    if (body.phone !== undefined) { fields.push('phone = ?'); params.push(body.phone); }
    if (body.website !== undefined) { fields.push('website = ?'); params.push(body.website); }
    if (fields.length) {
      params.push(orgId);
      await pool.execute(`UPDATE organisations SET ${fields.join(', ')} WHERE id = ?`, params);
    }
  },

  // ── Branch Management ─────────────────────────────────────────────────────

  async listBranchesManage(orgId: number): Promise<any[]> {
    const pool = getPool();
    const [branches] = await pool.query<RowData>(
      `SELECT b.*,
        (SELECT COUNT(*) FROM resources r WHERE r.branch_id = b.id AND r.deleted_at IS NULL) AS courts_count,
        (SELECT GROUP_CONCAT(DISTINCT s.name SEPARATOR ', ') FROM resources r JOIN sports s ON s.id = r.sport_id WHERE r.branch_id = b.id AND r.deleted_at IS NULL) AS assigned_sports,
        b.opening_time, b.closing_time
       FROM branches b WHERE b.organisation_id = ? AND b.deleted_at IS NULL ORDER BY b.name`,
      [orgId],
    );
    for (const branch of branches) {
      const [managers] = await pool.query<RowData>(
        `SELECT u.id, u.full_name, u.email FROM branch_staff bs JOIN users u ON u.id = bs.user_id WHERE bs.branch_id = ? AND bs.role = 'branch-mgr'`,
        [branch.id],
      );
      branch.managers = managers;
      const [amenities] = await pool.query<RowData>(
        `SELECT a.name FROM branch_amenities ba JOIN amenities a ON a.id = ba.amenity_id WHERE ba.branch_id = ?`,
        [branch.id],
      );
      branch.amenities = amenities.map((a: any) => a.name);
    }
    return branches;
  },

  async getBranchDetailBase(branchId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT b.*, (SELECT COUNT(*) FROM resources r WHERE r.branch_id = b.id AND r.deleted_at IS NULL) AS courts_count
       FROM branches b WHERE b.id = ? AND b.deleted_at IS NULL`,
      [branchId],
    );
    return rows;
  },

  async getBranchDetailExtras(branchId: number) {
    const pool = getPool();
    const [sports] = await pool.query<RowData>(
      `SELECT DISTINCT s.id, s.name FROM resources r JOIN sports s ON s.id = r.sport_id WHERE r.branch_id = ? AND r.deleted_at IS NULL`,
      [branchId],
    );
    const [amenities] = await pool.query<RowData>(
      `SELECT a.name FROM branch_amenities ba JOIN amenities a ON a.id = ba.amenity_id WHERE ba.branch_id = ?`,
      [branchId],
    );
    return { sports, amenities };
  },

  // ── Working Hours ─────────────────────────────────────────────────────────

  async getWorkingHours(orgId: number): Promise<any[]> {
    const pool = getPool();
    const [branches] = await pool.query<RowData>(
      `SELECT id, name, opening_time, closing_time, timezone FROM branches WHERE organisation_id = ? AND deleted_at IS NULL ORDER BY name`,
      [orgId],
    );
    for (const branch of branches) {
      const [holidays] = await pool.query<RowData>(
        `SELECT * FROM branch_holidays WHERE branch_id = ? ORDER BY holiday_date`,
        [branch.id],
      );
      branch.holidays = holidays;
      const [resources] = await pool.query<RowData>(
        `SELECT r.id, r.name, r.opening_time, r.closing_time, r.sport_id, s.name AS sport_name
         FROM resources r LEFT JOIN sports s ON s.id = r.sport_id WHERE r.branch_id = ? AND r.deleted_at IS NULL ORDER BY r.name`,
        [branch.id],
      );
      branch.resources = resources;
    }
    return branches;
  },

  async updateBranchHours(branchId: number, body: any): Promise<void> {
    const pool = getPool();
    if (body.opening_time !== undefined || body.closing_time !== undefined) {
      const fields: string[] = []; const params: any[] = [];
      if (body.opening_time !== undefined) { fields.push('opening_time = ?'); params.push(body.opening_time); }
      if (body.closing_time !== undefined) { fields.push('closing_time = ?'); params.push(body.closing_time); }
      params.push(branchId);
      await pool.execute(`UPDATE branches SET ${fields.join(', ')} WHERE id = ?`, params);
    }
    if (body.resourceHours && Array.isArray(body.resourceHours)) {
      for (const rh of body.resourceHours) {
        await pool.execute(
          'UPDATE resources SET opening_time = ?, closing_time = ? WHERE id = ?',
          [rh.opening_time, rh.closing_time, Number(rh.resourceId)],
        );
      }
    }
  },

  // ── Payment Settings ──────────────────────────────────────────────────────

  async listPaymentMethods(): Promise<RowData> {
    const pool = getPool();
    const [paymentMethods] = await pool.query<RowData>(
      `SELECT pm.* FROM payment_methods pm WHERE pm.is_active = 1 ORDER BY pm.sort_order`,
    );
    return paymentMethods;
  },

  // ── Reviews ───────────────────────────────────────────────────────────────

  async getOrgReviews(orgId: number) {
    const pool = getPool();
    const [reviews] = await pool.query<RowData>(
      `SELECT r.*, u.full_name AS user_name, u.avatar_url AS user_avatar
       FROM organisation_reviews r
       JOIN users u ON u.id = r.user_id
       WHERE r.organisation_id = ?
       ORDER BY r.created_at DESC`,
      [orgId],
    );
    const [[avg]] = await pool.query<RowData>(
      `SELECT COUNT(*) AS review_count, COALESCE(ROUND(AVG(rating), 1), 0) AS average_rating
       FROM organisation_reviews WHERE organisation_id = ?`,
      [orgId],
    );
    return { reviews, avg };
  },

  // ── Referees ──────────────────────────────────────────────────────────────

  async listOrgReferees(): Promise<RowData> {
    const pool = getPool();
    const [referees] = await pool.query<RowData>(
      `SELECT r.id AS referee_id, u.id, u.full_name, u.email, u.phone, u.avatar_url,
              r.status AS referee_status
       FROM referees r
       JOIN users u ON u.id = r.user_id
       ORDER BY u.full_name`,
      [],
    );
    return referees;
  },

  // ── Academies ─────────────────────────────────────────────────────────────

  async listOrgAcademies(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [programs] = await pool.query<RowData>(
      `SELECT ap.*, ap.category AS category_name,
         (SELECT COUNT(*) FROM academy_enrollments ae WHERE ae.program_id = ap.id AND ae.status = 'confirmed') AS enrolled_count,
         (SELECT COUNT(*) FROM academy_enrollments ae WHERE ae.program_id = ap.id AND ae.status = 'waiting') AS waiting_count
       FROM academy_programs ap
       WHERE ap.organisation_id = ?
       ORDER BY ap.created_at DESC`,
      [orgId],
    );
    return programs;
  },

  // ── Leagues ───────────────────────────────────────────────────────────────

  async listOrgLeagues(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [leagues] = await pool.query<RowData>(
      `SELECT l.*, s.name AS season_name, s.start_date AS season_start, s.end_date AS season_end,
         (SELECT COUNT(*) FROM league_teams lt WHERE lt.league_id = l.id) AS team_count
       FROM leagues l
       JOIN seasons s ON s.id = l.season_id
       WHERE l.organisation_id = ?
       ORDER BY s.start_date DESC, l.name`,
      [orgId],
    );
    return leagues;
  },

  // ── Club Verification ─────────────────────────────────────────────────────

  async getVerificationOrg(orgId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, name, is_verified, is_active, updated_at FROM organisations WHERE id = ?`,
      [orgId],
    );
    return rows;
  },

  async getVerificationDetails(orgId: number) {
    const pool = getPool();
    const [documents] = await pool.query<RowData>(
      `SELECT * FROM uploads WHERE entity_type = 'organisation' AND entity_id = ? AND file_category = 'document' ORDER BY created_at DESC`,
      [orgId],
    );
    const [history] = await pool.query<RowData>(
      `SELECT * FROM organisation_verification_log WHERE organisation_id = ? ORDER BY created_at DESC`,
      [orgId],
    );
    return { documents, history };
  },
};
