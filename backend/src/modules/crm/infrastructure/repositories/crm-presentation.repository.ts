import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data operations for the CRM presentation layer.
 *
 * Every method owns its own SQL, parameter construction, dynamic filtering,
 * pagination and transaction lifecycle. The controller only parses requests,
 * applies business rules, audits and shapes responses.
 */
export const crmPresentationRepository = {
  async listCustomers(query: any): Promise<{ rows: RowData; page: number; limit: number; total: number }> {
    const pool = getPool();
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const offset = (page - 1) * limit;
    const search = query.search ? `%${query.search}%` : null;

    let where = 'WHERE u.deleted_at IS NULL';
    const params: any[] = [];
    if (search) {
      where += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)';
      params.push(search, search, search);
    }

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM users u ${where}`,
      params
    );
    const total = countRows[0].total;

    const [rows] = await pool.query<RowData>(
      `SELECT u.id, u.full_name, u.email, u.phone_number AS phone, (u.account_status = 'active') AS is_active, u.created_at,
              (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id) AS total_bookings,
              (SELECT COUNT(*) FROM orders o WHERE o.buyer_id = u.id) AS total_orders,
              (SELECT COUNT(*) FROM academy_enrollments ae WHERE ae.player_id = u.id) AS total_enrollments,
              (SELECT COUNT(*) FROM tournament_registrations tr WHERE tr.player_id = u.id) AS total_tournaments,
              greatest(
                COALESCE((SELECT MAX(b.created_at) FROM bookings b WHERE b.user_id = u.id), '1970-01-01'),
                COALESCE((SELECT MAX(o.created_at) FROM orders o WHERE o.buyer_id = u.id), '1970-01-01'),
                COALESCE((SELECT MAX(ae.created_at) FROM academy_enrollments ae WHERE ae.player_id = u.id), '1970-01-01')
              ) AS last_activity
       FROM users u
       ${where}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return { rows, page, limit, total };
  },

  async getCustomerUser(userId: number): Promise<RowData> {
    const pool = getPool();
    const [users] = await pool.execute<RowData>(
      `SELECT id, public_id, full_name, email, phone_number AS phone, avatar_url, country_id, gender,
              account_status, is_phone_verified, is_email_verified, has_activated_selling, last_login_at,
              created_at, updated_at
       FROM users WHERE id = ? AND deleted_at IS NULL`,
      [userId]
    );
    return users;
  },

  async getCustomerMetrics(userId: number) {
    const pool = getPool();

    const [bookings] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN booking_status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN booking_status = 'completed' THEN 1 ELSE 0 END) AS completed
       FROM bookings WHERE user_id = ?`, [userId]
    );

    const [orders] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total, COALESCE(SUM(total), 0) AS total_spent
       FROM orders WHERE buyer_id = ?`, [userId]
    );

    const [wallet] = await pool.execute<RowData>(
      `SELECT COALESCE(SUM(CASE WHEN wt.direction = 'credit' THEN wt.amount ELSE 0 END), 0) AS total_deposits,
              COALESCE(SUM(CASE WHEN wt.direction = 'debit' THEN wt.amount ELSE 0 END), 0) AS total_withdrawn,
              COALESCE(MAX(uw.balance), 0) AS wallet_balance
       FROM user_wallets uw
       LEFT JOIN wallet_transactions wt ON wt.wallet_id = uw.id
       WHERE uw.user_id = ?`, [userId]
    );

    const [enrollments] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM academy_enrollments WHERE player_id = ?`, [userId]
    );

    const [tournaments] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM tournament_registrations WHERE player_id = ?`, [userId]
    );

    const [leagueTeams] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM league_teams
       WHERE captain_id = ? OR JSON_CONTAINS(player_ids, CAST(? AS JSON), '$')`,
      [userId, JSON.stringify(userId)]
    );

    const [lastActivity] = await pool.execute<RowData>(
      `SELECT MAX(greatest(
        COALESCE((SELECT MAX(created_at) FROM bookings WHERE user_id = ?), '1970-01-01'),
        COALESCE((SELECT MAX(created_at) FROM orders WHERE buyer_id = ?), '1970-01-01'),
        COALESCE((SELECT MAX(created_at) FROM academy_enrollments WHERE player_id = ?), '1970-01-01'),
        COALESCE((SELECT MAX(registered_at) FROM tournament_registrations WHERE player_id = ?), '1970-01-01')
      )) AS last_activity`, [userId, userId, userId, userId]
    );

    return { bookings, orders, wallet, enrollments, tournaments, leagueTeams, lastActivity };
  },

  async getCustomerTimeline(userId: number, query: any): Promise<RowData> {
    const pool = getPool();
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
    const [rows] = await pool.query<RowData>(
      `SELECT created_at, 'booking' AS type, id AS ref_id, booking_status AS ref_status, NULL AS ref_amount FROM bookings WHERE user_id = ?
       UNION ALL
       SELECT created_at, 'order', id, status, total FROM orders WHERE buyer_id = ?
       UNION ALL
       SELECT created_at, 'enrollment', id, status, NULL FROM academy_enrollments WHERE player_id = ?
       UNION ALL
       SELECT registered_at, 'tournament_registration', id, status, NULL FROM tournament_registrations WHERE player_id = ?
       UNION ALL
       SELECT wt.created_at, 'wallet_transaction', wt.id, wt.transaction_type, wt.amount FROM wallet_transactions wt JOIN user_wallets uw ON uw.id = wt.wallet_id WHERE uw.user_id = ?
       UNION ALL
       SELECT created_at, 'activity_log', id, activity_type, NULL FROM activity_logs WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
      [userId, userId, userId, userId, userId, userId, limit]
    );
    return rows;
  },

  async listSegments(): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT cs.*, u.full_name AS creator_full_name
       FROM customer_segments cs
       LEFT JOIN users u ON u.id = cs.created_by
       ORDER BY cs.created_at DESC`
    );
    return rows;
  },

  async createSegment(body: any, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO customer_segments (name, description, rules_json, created_by)
       VALUES (?, ?, ?, ?)`,
      [body.name, body.description || null, body.rulesJson ? JSON.stringify(body.rulesJson) : null, userId]
    );
    return (result as any).insertId;
  },

  async getSegment(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM customer_segments WHERE id = ?`, [id]);
    return rows;
  },

  async segmentExists(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT id FROM customer_segments WHERE id = ?`, [id]);
    return rows;
  },

  async updateSegment(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE customer_segments SET name = COALESCE(?, name), description = COALESCE(?, description),
       rules_json = COALESCE(?, rules_json) WHERE id = ?`,
      [body.name ?? null, body.description ?? null, body.rulesJson ? JSON.stringify(body.rulesJson) : null, id]
    );
  },

  async refreshSegment(id: number): Promise<{ existing: RowData; memberIds: number[] }> {
    const pool = getPool();

    const [existing] = await pool.execute<RowData>(`SELECT * FROM customer_segments WHERE id = ?`, [id]);
    if (!existing.length) return { existing, memberIds: [] };

    let memberIds: number[] = [];
    const rules = existing[0].rules_json ? JSON.parse(existing[0].rules_json as string) : null;

    if (rules && rules.conditions && Array.isArray(rules.conditions)) {
      const conditions = rules.conditions;
      const wheres: string[] = [];
      const params: any[] = [];

      for (const c of conditions) {
        if (c.field === 'has_booking') { wheres.push('EXISTS (SELECT 1 FROM bookings WHERE user_id = u.id)'); }
        else if (c.field === 'has_order') { wheres.push('EXISTS (SELECT 1 FROM orders WHERE buyer_id = u.id)'); }
        else if (c.field === 'has_enrollment') { wheres.push('EXISTS (SELECT 1 FROM academy_enrollments WHERE player_id = u.id)'); }
        else if (c.field === 'created_after') { wheres.push('u.created_at >= ?'); params.push(c.value); }
        else if (c.field === 'created_before') { wheres.push('u.created_at <= ?'); params.push(c.value); }
        else if (c.field === 'is_active') { wheres.push(c.value ? "u.account_status = 'active'" : "u.account_status <> 'active'"); }
      }

      if (wheres.length) {
        const whereClause = rules.operator === 'or' ? wheres.join(' OR ') : wheres.join(' AND ');
        const [rows] = await pool.execute<RowData>(`SELECT u.id FROM users u WHERE ${whereClause}`, params);
        memberIds = rows.map((r: any) => r.id);
      }
    }

    if (!memberIds.length) {
      const [allUsers] = await pool.execute<RowData>(`SELECT id FROM users`);
      memberIds = allUsers.map((r: any) => r.id);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(`DELETE FROM segment_members WHERE segment_id = ?`, [id]);
      for (const memberId of memberIds) {
        await conn.execute(
          `INSERT IGNORE INTO segment_members (segment_id, user_id) VALUES (?, ?)`,
          [id, memberId]
        );
      }
      await conn.execute(`UPDATE customer_segments SET member_count = ? WHERE id = ?`, [memberIds.length, id]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return { existing, memberIds };
  },

  async deleteSegment(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`DELETE FROM customer_segments WHERE id = ?`, [id]);
  },

  async listLeads(query: any): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];

    if (query.status) { conditions.push('l.status = ?'); params.push(query.status); }
    if (query.source) { conditions.push('l.source = ?'); params.push(query.source); }
    if (query.assignedTo) { conditions.push('l.assigned_to = ?'); params.push(Number(query.assignedTo)); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [rows] = await pool.execute<RowData>(
      `SELECT l.*, a.full_name AS assigned_full_name, c.full_name AS creator_full_name
       FROM leads l
       LEFT JOIN users a ON a.id = l.assigned_to
       LEFT JOIN users c ON c.id = l.created_by
       ${where}
       ORDER BY l.created_at DESC
       LIMIT 500`,
      params
    );
    return rows;
  },

  async createLead(body: any, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO leads (source, full_name, email, phone, notes, assigned_to, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [body.source || 'manual', body.fullName, body.email || null, body.phone || null,
       body.notes || null, body.assignedTo || null, userId]
    );
    return (result as any).insertId;
  },

  async getLead(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM leads WHERE id = ?`, [id]);
    return rows;
  },

  async findUserIdByEmail(email: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT id FROM users WHERE email = ?`, [email]);
    return rows;
  },

  async updateLead(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE leads SET status = COALESCE(?, status), notes = COALESCE(?, notes),
       assigned_to = COALESCE(?, assigned_to), full_name = COALESCE(?, full_name),
       email = COALESCE(?, email), phone = COALESCE(?, phone)
       WHERE id = ?`,
      [body.status ?? null, body.notes ?? null, body.assignedTo ?? null,
       body.fullName ?? null, body.email ?? null, body.phone ?? null, id]
    );
  },

  async updateLeadConversion(id: number, convertedUserId: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE leads SET status = 'converted', converted_user_id = ? WHERE id = ?`,
      [convertedUserId, id]
    );
  },

  async listCampaigns(query: any): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];

    if (query.status) { conditions.push('mc.status = ?'); params.push(query.status); }
    if (query.type) { conditions.push('mc.type = ?'); params.push(query.type); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [rows] = await pool.execute<RowData>(
      `SELECT mc.*, u.full_name AS creator_full_name,
              cs.name AS segment_name
       FROM marketing_campaigns mc
       LEFT JOIN users u ON u.id = mc.created_by
       LEFT JOIN customer_segments cs ON cs.id = mc.segment_id
       ${where}
       ORDER BY mc.created_at DESC
       LIMIT 500`,
      params
    );
    return rows;
  },

  async createCampaign(body: any, userId: number): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<RowData>(
      `INSERT INTO marketing_campaigns (name, description, type, segment_id, scheduled_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [body.name, body.description || null, body.type || 'multi_channel',
       body.segmentId || null, body.scheduledAt || null, userId]
    );
    return (result as any).insertId;
  },

  async getCampaign(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(`SELECT * FROM marketing_campaigns WHERE id = ?`, [id]);
    return rows;
  },

  async updateCampaign(id: number, body: any): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE marketing_campaigns SET name = COALESCE(?, name), description = COALESCE(?, description),
       type = COALESCE(?, type), segment_id = COALESCE(?, segment_id), scheduled_at = COALESCE(?, scheduled_at)
       WHERE id = ?`,
      [body.name ?? null, body.description ?? null, body.type ?? null,
       body.segmentId ?? null, body.scheduledAt ?? null, id]
    );
  },

  async launchCampaign(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE marketing_campaigns SET status = 'active', started_at = NOW() WHERE id = ?`,
      [id]
    );
  },

  async pauseCampaign(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(`UPDATE marketing_campaigns SET status = 'paused' WHERE id = ?`, [id]);
  },

  async completeCampaign(id: number): Promise<void> {
    const pool = getPool();
    await pool.execute<RowData>(
      `UPDATE marketing_campaigns SET status = 'completed', completed_at = NOW() WHERE id = ?`,
      [id]
    );
  },

  async listCommunications(query: any): Promise<RowData> {
    const pool = getPool();
    const params: any[] = [];
    const conditions: string[] = [];

    if (query.userId) { conditions.push('cl.user_id = ?'); params.push(Number(query.userId)); }
    if (query.channel) { conditions.push('cl.channel = ?'); params.push(query.channel); }
    if (query.status) { conditions.push('cl.status = ?'); params.push(query.status); }
    if (query.referenceType) { conditions.push('cl.reference_type = ?'); params.push(query.referenceType); }
    if (query.referenceId) { conditions.push('cl.reference_id = ?'); params.push(Number(query.referenceId)); }
    if (query.from) { conditions.push('cl.created_at >= ?'); params.push(query.from); }
    if (query.to) { conditions.push('cl.created_at <= ?'); params.push(query.to); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const [rows] = await pool.execute<RowData>(
      `SELECT cl.*, u.full_name AS user_name, u.email AS user_email
       FROM communication_log cl
       LEFT JOIN users u ON u.id = cl.user_id
       ${where}
       ORDER BY cl.created_at DESC
       LIMIT 500`,
      params
    );
    return rows;
  },

  async getDashboard() {
    const pool = getPool();
    const [customerCount] = await pool.execute<RowData>(`SELECT COUNT(*) AS total FROM users`);
    const [leadStats] = await pool.execute<RowData>(
      `SELECT status, COUNT(*) AS count FROM leads GROUP BY status`
    );
    const [activeCampaigns] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM marketing_campaigns WHERE status = 'active'`
    );
    const [segmentCount] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS total FROM customer_segments WHERE is_active = 1`
    );
    const [recentLeads] = await pool.execute<RowData>(
      `SELECT l.*, a.full_name AS assigned_full_name
       FROM leads l LEFT JOIN users a ON a.id = l.assigned_to
       ORDER BY l.created_at DESC LIMIT 10`
    );

    return { customerCount, leadStats, activeCampaigns, segmentCount, recentLeads };
  },
};
