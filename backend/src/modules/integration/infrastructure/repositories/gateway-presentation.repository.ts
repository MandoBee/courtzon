import { getPool } from '../../../../database/mysql.js';
import type mysql from 'mysql2/promise';

type RowData = mysql.RowDataPacket[];

/**
 * Business-data operations for the versioned public API gateway.
 * Each method owns its SQL, guarded column list, parameter construction,
 * sorting and pagination; the controller parses request options and shapes
 * the v1 envelope. No caller-supplied SQL is accepted.
 */
export const gatewayPresentationRepository = {
  async listBookings(userId: number, limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id, booking_date, start_time, end_time, total_amount, booking_status FROM bookings WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [userId, limit, offset],
    );
    return rows;
  },

  async getBooking(id: number, userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT * FROM bookings WHERE id = ? AND user_id = ?',
      [id, userId],
    );
    return rows;
  },

  async listOrganisations(limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id, name, slug, description, is_verified, is_active FROM organisations WHERE deleted_at IS NULL ORDER BY name LIMIT ? OFFSET ?',
      [limit, offset],
    );
    return rows;
  },

  async listTournaments(limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, name, format, status, start_date, end_date, max_participants, registration_fee,
              entry_fee, currency_code, price_type, is_public
       FROM tournaments WHERE deleted_at IS NULL ORDER BY start_date DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows;
  },

  async getTournament(id: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, name, format, status, start_date, end_date, max_participants, max_teams,
              registration_fee, entry_fee, currency_code, price_type, sport_id,
              description, is_public, image_url
       FROM tournaments WHERE id = ? AND deleted_at IS NULL`,
      [id],
    );
    return rows;
  },

  async listAcademyPrograms(limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, code, name, category, level, season, capacity, price, price_type, status
       FROM academy_programs WHERE is_public = 1 AND status IN ('published','open','running') ORDER BY name LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows;
  },

  async listProducts(limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, name, price, discounted_price, currency_code, images, rating_avg
       FROM products WHERE status = 'active' ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows;
  },

  async listLeagues(limit: number, offset: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT l.id, l.code, l.name, l.format, l.status, l.max_teams, s.name AS season_name
       FROM leagues l LEFT JOIN seasons s ON s.id = l.season_id
       WHERE l.status IN ('registration_open','running') ORDER BY l.created_at DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    return rows;
  },
};
