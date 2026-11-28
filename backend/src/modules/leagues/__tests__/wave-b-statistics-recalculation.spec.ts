import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — statistics SQL extraction.
 * SAFETY: getPool is mocked; no database/Docker/Live access.
 */
const mocks = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn() }));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3010';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { statisticsService } from '../application/statistics.service.js';

const norm = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();
const calls = () => mocks.query.mock.calls.map((c: any[]) => ({ sql: norm(c[0]), params: c[1] }));

let poolQueue: Array<() => unknown> = [];

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  mocks.query.mockImplementation(async () => {
    const next = poolQueue.shift();
    return [next ? next() : []];
  });
  mocks.execute.mockResolvedValue([[]]);
});

const DIVISION_LOOKUP = 'SELECT league_id FROM league_divisions WHERE id = ?';
const SEASON_LOOKUP = 'SELECT l.season_id FROM league_divisions ld JOIN leagues l ON l.id = ld.league_id WHERE ld.id = ?';
const PLAYER_INSERT = 'INSERT INTO player_statistics (season_id, player_id, team_id, division_id, appearances, goals, assists, clean_sheets, yellow_cards, red_cards, minutes_played, rating, stats_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE appearances = VALUES(appearances), goals = VALUES(goals), assists = VALUES(assists), clean_sheets = VALUES(clean_sheets), yellow_cards = VALUES(yellow_cards), red_cards = VALUES(red_cards), minutes_played = VALUES(minutes_played), rating = VALUES(rating), stats_json = VALUES(stats_json)';
const TEAM_INSERT = 'INSERT INTO team_statistics (season_id, team_id, division_id, played, wins, draws, losses, goals_for, goals_against, clean_sheets, home_record, away_record, stats_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE played = VALUES(played), wins = VALUES(wins), draws = VALUES(draws), losses = VALUES(losses), goals_for = VALUES(goals_for), goals_against = VALUES(goals_against), clean_sheets = VALUES(clean_sheets), home_record = VALUES(home_record), away_record = VALUES(away_record), stats_json = VALUES(stats_json)';
const MATCH_SCORES = 'SELECT lm.home_team_id, lm.away_team_id, lr.home_score, lr.away_score FROM league_matches lm JOIN league_results lr ON lr.match_id = lm.id WHERE lm.division_id = ? AND lm.status = \'completed\'';

describe('Wave B — statistics.service keeps SQL in repositories', () => {
  it('contains no SQL, pool calls or transaction calls', () => {
    const source = readFileSync(
      new URL('../application/statistics.service.ts', import.meta.url), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.query', 'pool.execute', 'getConnection(', 'beginTransaction(', 'commit(', 'rollback(',
      'RowDataPacket', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', '../../../database/mysql.js',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('findSeasonIdByDivision');
    expect(source).toContain('findConfirmedWithPlayerIds');
    expect(source).toContain('findCompletedMatchScoresByDivision');
  });

  it('preserves dynamic filters and bind order for player/team statistics reads', async () => {
    poolQueue = [() => [{ id: 101 }], () => [{ id: 11 }]];

    await statisticsService.getPlayerStats({ season_id: 9, player_id: 101, team_id: 11, division_id: 5 });
    await statisticsService.getTeamStats({ season_id: 9, team_id: 11, division_id: 5 });

    expect(calls()).toEqual([
      {
        sql: 'SELECT ps.* FROM player_statistics ps WHERE 1 = 1 AND ps.season_id = ? AND ps.player_id = ? AND ps.team_id = ? AND ps.division_id = ? ORDER BY ps.appearances DESC',
        params: [9, 101, 11, 5],
      },
      {
        sql: 'SELECT ts.* FROM team_statistics ts WHERE 1 = 1 AND ts.season_id = ? AND ts.team_id = ? AND ts.division_id = ? ORDER BY ts.played DESC',
        params: [9, 11, 5],
      },
    ]);
  });

  it('recalculates player stats with exact scoped SQL and aggregated upsert binds', async () => {
    poolQueue = [
      () => [{ league_id: 7 }],
      () => [{ season_id: 9 }],
      () => ({ affectedRows: 1 }),
      () => [{ id: 11, player_ids: '[101,102]' }],
      () => [
        { home_team_id: 11, away_team_id: 12, home_score: 2, away_score: 0 },
        { home_team_id: 13, away_team_id: 11, home_score: 1, away_score: 1 },
      ],
      () => ({ insertId: 1 }),
      () => ({ insertId: 2 }),
    ];

    await statisticsService.recalculatePlayerStats(5);

    expect(calls().slice(0, 5)).toEqual([
      { sql: DIVISION_LOOKUP, params: [5] },
      { sql: SEASON_LOOKUP, params: [5] },
      { sql: 'DELETE FROM player_statistics WHERE division_id = ?', params: [5] },
      { sql: "SELECT id, player_ids FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [5] },
      { sql: MATCH_SCORES, params: [5] },
    ]);
    expect(calls()[5]).toEqual({ sql: PLAYER_INSERT, params: [9, 101, 11, 5, 2, 3, 0, 1, 0, 0, 0, null, null] });
    expect(calls()[6]).toEqual({ sql: PLAYER_INSERT, params: [9, 102, 11, 5, 2, 3, 0, 1, 0, 0, 0, null, null] });
  });

  it('handles an empty player dataset without upserts', async () => {
    poolQueue = [
      () => [{ league_id: 7 }],
      () => [{ season_id: 9 }],
      () => ({ affectedRows: 0 }),
      () => [],
      () => [],
    ];

    await expect(statisticsService.recalculatePlayerStats(5)).resolves.toBeUndefined();
    expect(calls()).toHaveLength(5);
    expect(calls().some((c) => c.sql.startsWith('INSERT'))).toBe(false);
  });

  it('recalculates team stats with exact scoped SQL and home/away record binds', async () => {
    poolQueue = [
      () => [{ league_id: 7 }],
      () => [{ season_id: 9 }],
      () => ({ affectedRows: 1 }),
      () => [{ id: 11 }],
      () => [
        { home_team_id: 11, away_team_id: 12, home_score: 2, away_score: 0 },
        { home_team_id: 13, away_team_id: 11, home_score: 1, away_score: 1 },
      ],
      () => ({ insertId: 1 }),
    ];

    await statisticsService.recalculateTeamStats(5);

    expect(calls().slice(0, 5)).toEqual([
      { sql: DIVISION_LOOKUP, params: [5] },
      { sql: SEASON_LOOKUP, params: [5] },
      { sql: 'DELETE FROM team_statistics WHERE division_id = ?', params: [5] },
      { sql: "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [5] },
      { sql: MATCH_SCORES, params: [5] },
    ]);
    expect(calls()[5]).toEqual({
      sql: TEAM_INSERT,
      params: [
        9, 11, 5, 2, 1, 1, 0, 3, 1, 1,
        '{"wins":1,"draws":0,"losses":0,"gf":2,"ga":0}',
        '{"wins":0,"draws":1,"losses":0,"gf":1,"ga":1}',
        null,
      ],
    });
  });

  it('keeps tenant isolation across divisions and their seasons', async () => {
    poolQueue = [
      () => [{ league_id: 7 }], () => [{ season_id: 9 }], () => ({ affectedRows: 1 }), () => [], () => [],
      () => [{ league_id: 8 }], () => [{ season_id: 10 }], () => ({ affectedRows: 1 }), () => [], () => [],
    ];

    await statisticsService.recalculatePlayerStats(5);
    await statisticsService.recalculatePlayerStats(6);

    expect(calls().filter((c) => c.sql === DIVISION_LOOKUP).map((c) => c.params)).toEqual([[5], [6]]);
    expect(calls().filter((c) => c.sql === SEASON_LOOKUP).map((c) => c.params)).toEqual([[5], [6]]);
    expect(calls().filter((c) => c.sql === 'DELETE FROM player_statistics WHERE division_id = ?').map((c) => c.params)).toEqual([[5], [6]]);
  });

  it('rejects an unknown division or season before deleting statistics', async () => {
    poolQueue = [() => []];
    await expect(statisticsService.recalculatePlayerStats(5)).rejects.toMatchObject({
      message: 'Division not found',
    });
    expect(calls()).toHaveLength(1);

    poolQueue = [() => [{ league_id: 7 }], () => []];
    await expect(statisticsService.recalculateTeamStats(5)).rejects.toMatchObject({
      message: 'Season not found',
    });
    expect(calls()).toHaveLength(3);
    expect(calls().some((c) => c.sql.startsWith('DELETE'))).toBe(false);
  });

  it('propagates a repository error before the statistics delete', async () => {
    const error = new Error('season lookup failed');
    poolQueue = [() => [{ league_id: 7 }]];
    mocks.query.mockImplementationOnce(async () => {
      const next = poolQueue.shift();
      return [next ? next() : []];
    }).mockImplementationOnce(async () => { throw error; });

    await expect(statisticsService.recalculatePlayerStats(5)).rejects.toBe(error);
    expect(calls()).toHaveLength(2);
    expect(calls().some((c) => c.sql.startsWith('DELETE'))).toBe(false);
  });
});
