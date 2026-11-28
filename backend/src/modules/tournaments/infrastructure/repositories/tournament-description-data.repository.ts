// ============================================================================
// P7-03 Wave B — Module 25 (tournaments) description reference data.
//
// Exact SQL moved out of TournamentService.buildDescriptionInput. The service
// still owns description composition and business rules; this repository only
// resolves authoritative display labels, preserving first-row-or-null and the
// exact GROUP_CONCAT bind shape.
// ============================================================================
import { getPool } from '../../../../database/mysql.js';

type RowData = import('mysql2').RowDataPacket[];

type NameRow = { name?: string | null };
type MatchFormatRow = { name?: string | null; format_type?: 'singles' | 'doubles' | 'team' | null };

export const tournamentDescriptionDataRepository = {
  /** `id` is passed through unchanged so driver bind coercion stays identical. */
  async findSport(id: unknown): Promise<NameRow | null> {
    const [rows] = await getPool().query<RowData>('SELECT name FROM sports WHERE id = ?', [id]);
    return (rows[0] as NameRow | undefined) ?? null;
  },

  async findBracketType(id: unknown): Promise<NameRow | null> {
    const [rows] = await getPool().query<RowData>('SELECT name FROM tournament_bracket_types WHERE id = ?', [id]);
    return (rows[0] as NameRow | undefined) ?? null;
  },

  async findMatchFormat(id: unknown): Promise<MatchFormatRow | null> {
    const [rows] = await getPool().query<RowData>('SELECT name, format_type FROM sport_formats WHERE id = ?', [id]);
    return (rows[0] as MatchFormatRow | undefined) ?? null;
  },

  async findBranch(id: unknown): Promise<NameRow | null> {
    const [rows] = await getPool().query<RowData>('SELECT name FROM branches WHERE id = ?', [id]);
    return (rows[0] as NameRow | undefined) ?? null;
  },

  /** Exact `GROUP_CONCAT` shape; returns '' for a null/empty aggregate. */
  async findPlayerLevelLabel(levelIds: number[]): Promise<string> {
    const placeholders = levelIds.map(() => '?').join(',');
    const [rows] = await getPool().query<RowData>(
      `SELECT GROUP_CONCAT(name SEPARATOR ', ') AS v FROM player_levels WHERE id IN (${placeholders})`,
      levelIds,
    );
    return String((rows[0] as { v?: unknown } | undefined)?.v ?? '');
  },
};
