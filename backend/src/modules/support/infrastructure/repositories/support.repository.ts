import { getPool } from '../../../../database/mysql.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
type RowData = RowDataPacket[];

export interface TicketListFilters {
  status?: string;
  category?: string;
  priority?: string;
  search?: string;
  limit: number;
  offset: number;
}

export interface TicketChanges {
  status?: string;
  priority?: string;
  category?: string;
}

export const supportRepository = {
  async findTickets(userId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC', [userId]);
    return rows;
  },

  async findTicketById(id: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>('SELECT * FROM support_tickets WHERE id = ?', [id]);
    return rows[0] || null;
  },

  /** Admin list: owns dynamic WHERE construction, count query and pagination. */
  async listTickets(filters: TicketListFilters): Promise<{ rows: any[]; total: number }> {
    const pool = getPool();
    let where = 'WHERE 1=1';
    const params: any[] = [];
    if (filters.status) { where += ' AND st.status = ?'; params.push(filters.status); }
    if (filters.category) { where += ' AND st.category = ?'; params.push(filters.category); }
    if (filters.priority) { where += ' AND st.priority = ?'; params.push(filters.priority); }
    if (filters.search) { where += ' AND st.subject LIKE ?'; params.push(`%${filters.search}%`); }

    const [countRows] = await pool.execute<RowData>(
      `SELECT COUNT(*) as total FROM support_tickets st ${where}`, params
    );
    const total = (countRows[0] as any).total;

    const [rows] = await pool.query<RowData>(
      `SELECT st.*,
       u.full_name AS user_name, u.email AS user_email,
       a.full_name AS assignee_name,
       org.name AS organisation_name
      FROM support_tickets st
      LEFT JOIN users u ON u.id = st.user_id
      LEFT JOIN users a ON a.id = st.assigned_to
      LEFT JOIN organisations org ON org.id = st.organisation_id
      ${where}
      ORDER BY st.created_at DESC
      LIMIT ? OFFSET ?`,
      [...params, filters.limit, filters.offset]
    );
    return { rows, total };
  },

  async getTicket(id: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT st.*,
       u.full_name AS user_name, u.email AS user_email,
       a.full_name AS assignee_name,
       org.name AS organisation_name
      FROM support_tickets st
      LEFT JOIN users u ON u.id = st.user_id
      LEFT JOIN users a ON a.id = st.assigned_to
      LEFT JOIN organisations org ON org.id = st.organisation_id
      WHERE st.id = ?`,
      [id]
    );
    return rows;
  },

  async createTicket(data: {
    organisationId?: number;
    userId: number;
    subject: string;
    description: string;
    category?: string;
    priority?: string;
  }): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO support_tickets (organisation_id, user_id, subject, description, category, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, 'open')`,
      [data.organisationId || null, data.userId, data.subject, data.description, data.category || 'general', data.priority || 'normal']
    );
    return result.insertId;
  },

  async updateTicket(id: string, changes: TicketChanges): Promise<void> {
    const pool = getPool();
    const sets: string[] = [];
    const params: any[] = [];
    if (changes.status) { sets.push('status = ?'); params.push(changes.status); }
    if (changes.priority) { sets.push('priority = ?'); params.push(changes.priority); }
    if (changes.category) { sets.push('category = ?'); params.push(changes.category); }
    if (!sets.length) return;
    params.push(id);
    await pool.execute(`UPDATE support_tickets SET ${sets.join(', ')} WHERE id = ?`, params);
  },

  async assignTicket(id: string, assignedTo: number): Promise<void> {
    const pool = getPool();
    await pool.execute('UPDATE support_tickets SET assigned_to = ? WHERE id = ?', [assignedTo, id]);
  },

  async getTicketMessages(id: string): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT stm.*, u.full_name AS user_name, u.email AS user_email
       FROM support_ticket_messages stm
       LEFT JOIN users u ON u.id = stm.user_id
       WHERE stm.ticket_id = ?
       ORDER BY stm.created_at ASC`,
      [id]
    );
    return rows;
  },

  async addTicketMessage(ticketId: string, userId: number, message: string, isInternal?: boolean): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO support_ticket_messages (ticket_id, user_id, message, is_internal)
       VALUES (?, ?, ?, ?)`,
      [ticketId, userId, message, isInternal ? 1 : 0]
    );
    return result.insertId;
  },

  /** Owner ticket list: owns the count query, list query and pagination. */
  async listMyTickets(userId: number, limit: number, offset: number): Promise<{ rows: any[]; total: number }> {
    const pool = getPool();
    const [countRows] = await pool.execute<RowData>(
      'SELECT COUNT(*) as total FROM support_tickets WHERE user_id = ?', [userId]
    );
    const total = (countRows[0] as any).total;
    const [rows] = await pool.query<RowData>(
      `SELECT st.*, a.full_name AS assignee_name
       FROM support_tickets st
       LEFT JOIN users a ON a.id = st.assigned_to
       WHERE st.user_id = ?
       ORDER BY st.created_at DESC
       LIMIT ? OFFSET ?`,
      [userId, limit, offset]
    );
    return { rows, total };
  },

  async isOwnTicket(id: string, userId: number): Promise<boolean> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT id FROM support_tickets WHERE id = ? AND user_id = ?', [id, userId]
    );
    return rows.length > 0;
  },

  async addOwnTicketMessage(ticketId: string, userId: number, message: string): Promise<number> {
    const pool = getPool();
    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO support_ticket_messages (ticket_id, user_id, message, is_internal)
       VALUES (?, ?, ?, 0)`,
      [ticketId, userId, message]
    );
    return result.insertId;
  },

  async getTicketStats(): Promise<{ statusCounts: any[]; categoryCounts: any[]; priorityCounts: any[] }> {
    const pool = getPool();
    const [statusCounts] = await pool.execute<RowData>(
      `SELECT status, COUNT(*) as count FROM support_tickets GROUP BY status`
    );
    const [categoryCounts] = await pool.execute<RowData>(
      `SELECT category, COUNT(*) as count FROM support_tickets GROUP BY category`
    );
    const [priorityCounts] = await pool.execute<RowData>(
      `SELECT priority, COUNT(*) as count FROM support_tickets GROUP BY priority`
    );
    return { statusCounts, categoryCounts, priorityCounts };
  },
};
