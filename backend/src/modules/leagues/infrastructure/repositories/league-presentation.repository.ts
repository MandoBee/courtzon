import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

/**
 * Business-data operations for the league presentation layer.
 *
 * Each method owns its SQL and parameter construction. The controller keeps
 * numeric coercion, service orchestration, audit logging and response shapes.
 */
export const leaguePresentationRepository = {
  /** Ordered division ids used to build the public standings map. */
  async findDivisionIdsForStandings(leagueId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id FROM league_divisions WHERE league_id = ? ORDER BY tier',
      [leagueId],
    );
    return rows;
  },

  /** Unordered division ids used by the two recalculation endpoints. */
  async findDivisionIdsForRecalculation(leagueId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      'SELECT id FROM league_divisions WHERE league_id = ?',
      [leagueId],
    );
    return rows;
  },

  async findMyLeagues(userId: number): Promise<RowData> {
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT lt.*, ld.name AS division_name, l.name AS league_name, l.code AS league_code
       FROM league_teams lt
       JOIN league_divisions ld ON ld.id = lt.division_id
       JOIN leagues l ON l.id = ld.league_id
       WHERE lt.captain_id = ? OR JSON_CONTAINS(lt.player_ids, CAST(? AS JSON), '$')
       ORDER BY l.created_at DESC`,
      [userId, JSON.stringify(userId)],
    );
    return rows;
  },
};
