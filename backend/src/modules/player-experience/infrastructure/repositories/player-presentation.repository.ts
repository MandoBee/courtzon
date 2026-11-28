import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data operations for the player-experience presentation layer.
 *
 * Both methods own their SQL and parameter construction; the controller keeps
 * only the acting-user resolution and the exact response envelopes.
 */
export const playerPresentationRepository = {
  async findRankHistory(userId: number): Promise<{ tournamentRows: RowData; leagueRows: RowData }> {
    const pool = getPool();
    const [tournamentRows] = await pool.query<RowData>(
      `SELECT ts.*, t.name AS tournament_name, t.start_date
       FROM tournament_standings ts
       JOIN tournament_registrations tr ON tr.id = ts.registration_id
       JOIN tournaments t ON t.id = ts.tournament_id
       WHERE tr.player_id = ? AND ts.rank_position IS NOT NULL
       ORDER BY t.start_date DESC
       LIMIT 50`, [userId],
    );
    const [leagueRows] = await pool.query<RowData>(
      `SELECT ls.*, ld.name AS division_name, l.name AS league_name, l.code AS league_code
       FROM league_standings ls
       JOIN league_teams lt ON lt.id = ls.team_id
       JOIN league_divisions ld ON ld.id = ls.division_id
       JOIN leagues l ON l.id = ld.league_id
       WHERE lt.captain_id = ? OR JSON_CONTAINS(lt.player_ids, CAST(? AS JSON), '$')
       ORDER BY l.created_at DESC
       LIMIT 50`, [userId, JSON.stringify(userId)],
    );
    return { tournamentRows, leagueRows };
  },

  async findMyTournaments(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT tr.*, t.name AS tournament_name, t.code AS tournament_code, t.status AS tournament_status,
              t.format, t.start_date, t.end_date,
              -- G11.8 — drawLocked: derived read-only from the CURRENT draw row
              -- (tournament_draws.is_current=1 / status='locked'). No new column.
              (td.status = 'locked') AS drawLocked
       FROM tournament_registrations tr
       JOIN tournaments t ON t.id = tr.tournament_id
       LEFT JOIN tournament_draws td ON td.tournament_id = t.id AND td.is_current = 1
       WHERE tr.player_id = ?
       ORDER BY tr.registered_at DESC`, [userId],
    );
    return rows;
  },
};
