import type mysql from 'mysql2/promise';
import { getPool } from '../../../../database/mysql.js';
import type { LeagueTeamAttributes } from '../../domain/league.types.js';

type RowData = mysql.RowDataPacket[];
type ResultSet = mysql.ResultSetHeader;
type Executor = mysql.Pool | mysql.PoolConnection;

export interface ConfirmedTeamRow {
  id: number;
  player_ids?: number[] | string | null;
}

export interface TeamIdRow {
  id: number;
}

export interface LeagueTeamInsert {
  division_id: number;
  team_name: string;
  captain_id?: number | null;
  player_ids?: number[] | null;
  status: LeagueTeamAttributes['status'];
  waiting_order?: number | null;
  seed: number;
}

/**
 * Business-data operations for league team registrations.
 *
 * The repository owns every SQL statement and bind. The application service
 * keeps the registration state machine, capacity/waiting-list decisions,
 * seed calculation, transition validation and event publication.
 */
export class LeagueTeamRepository {
  private resolve(executor?: Executor): Executor {
    return executor ?? getPool();
  }

  async findByDivisionAndName(divisionId: number, teamName: string, executor?: Executor): Promise<LeagueTeamAttributes | null> {
    const [rows] = await this.resolve(executor).query<RowData>(
      'SELECT * FROM league_teams WHERE division_id = ? AND team_name = ?',
      [divisionId, teamName],
    );
    return rows.length ? (rows[0] as LeagueTeamAttributes) : null;
  }

  async countConfirmedByDivision(divisionId: number, executor?: Executor): Promise<number> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT COUNT(*) AS c FROM league_teams WHERE division_id = ? AND status = 'confirmed'",
      [divisionId],
    );
    return (rows[0] as any)?.c ?? 0;
  }

  async findNextWaitingOrder(divisionId: number, executor?: Executor): Promise<number> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT COALESCE(MAX(waiting_order), 0) + 1 AS next_order FROM league_teams WHERE division_id = ? AND status = 'waiting'",
      [divisionId],
    );
    return (rows[0] as any)?.next_order ?? 1;
  }

  async countByDivision(divisionId: number, executor?: Executor): Promise<number> {
    const [rows] = await this.resolve(executor).query<RowData>(
      'SELECT COUNT(*) AS c FROM league_teams WHERE division_id = ?',
      [divisionId],
    );
    return (rows[0] as any)?.c ?? 0;
  }

  async insert(data: LeagueTeamInsert, executor?: Executor): Promise<number> {
    const [result] = await this.resolve(executor).query<ResultSet>(
      `INSERT INTO league_teams (division_id, team_name, captain_id, player_ids, status, waiting_order, seed)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.division_id,
        data.team_name,
        data.captain_id ?? null,
        data.player_ids ? JSON.stringify(data.player_ids) : null,
        data.status,
        data.waiting_order ?? null,
        data.seed,
      ],
    );
    return (result as any).insertId;
  }

  async findById(id: number, executor?: Executor): Promise<LeagueTeamAttributes> {
    const [rows] = await this.resolve(executor).query<RowData>(
      'SELECT * FROM league_teams WHERE id = ?',
      [id],
    );
    return rows[0] as LeagueTeamAttributes;
  }

  async markCancelled(teamId: number, executor?: Executor): Promise<void> {
    await this.resolve(executor).query(
      "UPDATE league_teams SET status = 'cancelled' WHERE id = ?",
      [teamId],
    );
  }

  async markConfirmed(teamId: number, executor?: Executor): Promise<void> {
    await this.resolve(executor).query(
      "UPDATE league_teams SET status = 'confirmed' WHERE id = ?",
      [teamId],
    );
  }

  async findFirstWaitingByDivision(divisionId: number, executor?: Executor): Promise<LeagueTeamAttributes | null> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT * FROM league_teams WHERE division_id = ? AND status = 'waiting' ORDER BY waiting_order ASC LIMIT 1",
      [divisionId],
    );
    return rows.length ? (rows[0] as LeagueTeamAttributes) : null;
  }

  async findConfirmedWithPlayerIds(divisionId: number, executor?: Executor): Promise<ConfirmedTeamRow[]> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT id, player_ids FROM league_teams WHERE division_id = ? AND status = 'confirmed'",
      [divisionId],
    );
    return rows as ConfirmedTeamRow[];
  }

  async findConfirmedIds(divisionId: number, executor?: Executor): Promise<TeamIdRow[]> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed'",
      [divisionId],
    );
    return rows as TeamIdRow[];
  }

  async findConfirmedIdsBySeed(divisionId: number, executor?: Executor): Promise<TeamIdRow[]> {
    const [rows] = await this.resolve(executor).query<RowData>(
      "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed' ORDER BY seed",
      [divisionId],
    );
    return rows as TeamIdRow[];
  }

  async moveToDivision(teamId: number, divisionId: number, executor?: Executor): Promise<void> {
    await this.resolve(executor).query(
      'UPDATE league_teams SET division_id = ? WHERE id = ?',
      [divisionId, teamId],
    );
  }
}

export const leagueTeamRepository = new LeagueTeamRepository();
