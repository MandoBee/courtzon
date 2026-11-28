import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

export interface PlayerNavCounterRows {
  bookingsRow: any;
  matchesRow: any;
  tournamentsRow: any;
  academiesRow: any;
  chatRow: any;
  ordersRow: any;
}

/**
 * Business-data source for the player shell's authoritative navigation badges.
 * The service owns the numeric coercion and the decision of which counters are
 * surfaced; this repository only executes the six fixed, user-scoped counters.
 */
export const playerNavRepository = {
  async loadNavCounters(userId: number): Promise<PlayerNavCounterRows> {
    const pool = getPool();

    // bookings: upcoming, active bookings only (excludes past/cancelled/expired)
    const [[bookingsRow]] = await pool.execute<RowData>(
      "SELECT COUNT(*) AS cnt FROM bookings WHERE user_id = ? AND start_at_utc > NOW() AND booking_status IN ('confirmed','pending')",
      [userId],
    );

    // matches: invitations awaiting an action. Only count invitations for
    // matches that are still joinable (open/full) and where the user is not
    // already on the roster — a started/ended match or an already-resolved
    // (joined) invitation must not keep the badge visible.
    const [[matchesRow]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt
       FROM invitations i
       JOIN matches m ON m.id = i.match_id
       WHERE i.user_id = ? AND i.status = 'sent'
         AND (i.expires_at IS NULL OR i.expires_at > NOW())
         AND m.status IN ('open', 'full')
         AND NOT EXISTS (
           SELECT 1 FROM match_participants mp
           WHERE mp.match_id = i.match_id AND mp.user_id = i.user_id
         )`,
      [userId],
    );

    // tournaments: public, active/ongoing, not yet ended
    const [[tournamentsRow]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM tournaments
       WHERE is_public = 1 AND deleted_at IS NULL AND archived_at IS NULL
         AND status IN ('open','in_progress','published','registration_open','registration_closed','running')
         AND (end_date IS NULL OR end_date >= CURDATE())`,
      [userId],
    );

    // academies: joinable (published/open) programs the user has not enrolled in
    const [[academiesRow]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM academy_programs
       WHERE is_public = 1 AND status IN ('published','open')
         AND id NOT IN (
           SELECT program_id FROM academy_enrollments
           WHERE player_id = ? AND status IN ('pending','confirmed','waiting')
         )`,
      [userId],
    );

    // chat: messages never read (after last_read_at, excluding own messages)
    const [[chatRow]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt
       FROM messages m
       JOIN conversation_participants cp
         ON cp.conversation_id = m.conversation_id AND cp.user_id = ?
       WHERE m.sender_id <> ? AND m.deleted_at IS NULL
         AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)`,
      [userId, userId],
    );

    // marketplace: active order lifecycle only (delivered/cancelled resolve the
    // badge; pending/confirmed/processing/shipped need attention)
    const [[ordersRow]] = await pool.execute<RowData>(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE buyer_id = ? AND deleted_at IS NULL
         AND status IN ('pending','confirmed','processing','shipped')`,
      [userId],
    );

    return { bookingsRow, matchesRow, tournamentsRow, academiesRow, chatRow, ordersRow };
  },
};
