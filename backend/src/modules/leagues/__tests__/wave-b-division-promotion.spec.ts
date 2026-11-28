import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — division promotion/relegation SQL extraction.
 * SAFETY: getPool is mocked; no database/Docker/Live access.
 */
const mocks = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn() }));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3009';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { divisionService } from '../application/division.service.js';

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

const TEAMS_WITH_STANDINGS = 'SELECT t.id AS team_id, t.team_name, s.position, s.points, s.played, s.wins, s.draws, s.losses, s.goals_for, s.goals_against, s.goal_difference FROM league_teams t LEFT JOIN league_standings s ON s.team_id = t.id AND s.division_id = ? WHERE t.division_id = ? AND t.status = \'confirmed\' ORDER BY s.position ASC';
const MOVE_TEAM = 'UPDATE league_teams SET division_id = ? WHERE id = ?';

describe('Wave B — division.service keeps SQL in repositories', () => {
  it('contains no SQL, pool calls or transaction calls', () => {
    const source = readFileSync(
      new URL('../application/division.service.ts', import.meta.url), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.query', 'pool.execute', 'getConnection(', 'beginTransaction(', 'commit(', 'rollback(',
      'RowDataPacket', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', '../../../database/mysql.js',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('findHigherTierByLeagueAndTier');
    expect(source).toContain('findLowerTierByLeagueAndTier');
    expect(source).toContain('moveToDivision');
  });

  it('promotes the top ranked teams using the exact tier-scoped SQL and bind order', async () => {
    poolQueue = [
      () => [{ id: 3, tier: 2 }],
      () => [
        { team_id: 31, position: 2 },
        { team_id: 32, position: 1 },
        { team_id: 33, position: 3 },
      ],
      () => [{ id: 2 }],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
    ];

    await divisionService.promote(3, 2);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_divisions WHERE id = ?', params: [3] },
      { sql: TEAMS_WITH_STANDINGS, params: [3, 3] },
      {
        sql: 'SELECT * FROM league_divisions WHERE league_id = (SELECT league_id FROM league_divisions WHERE id = ?) AND tier < ? ORDER BY tier DESC LIMIT 1',
        params: [3, 2],
      },
      { sql: MOVE_TEAM, params: [2, 32] },
      { sql: MOVE_TEAM, params: [2, 31] },
    ]);
  });

  it('relegates the lowest ranked teams using the exact tier-scoped SQL and bind order', async () => {
    poolQueue = [
      () => [{ id: 3, tier: 2 }],
      () => [
        { team_id: 31, position: 1 },
        { team_id: 32, position: 3 },
        { team_id: 33, position: 2 },
      ],
      () => [{ id: 4 }],
      () => ({ affectedRows: 1 }),
    ];

    await divisionService.relegate(3, 1);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_divisions WHERE id = ?', params: [3] },
      { sql: TEAMS_WITH_STANDINGS, params: [3, 3] },
      {
        sql: 'SELECT * FROM league_divisions WHERE league_id = (SELECT league_id FROM league_divisions WHERE id = ?) AND tier > ? ORDER BY tier ASC LIMIT 1',
        params: [3, 2],
      },
      { sql: MOVE_TEAM, params: [4, 32] },
    ]);
  });

  it('rejects promotion/relegation with no ranked teams before a tier lookup', async () => {
    poolQueue = [() => [{ id: 3, tier: 2 }], () => [{ team_id: 31, position: null }]];

    await expect(divisionService.promote(3, 1)).rejects.toMatchObject({
      message: 'No ranked teams to promote',
    });
    expect(calls()).toHaveLength(2);
    expect(calls().some((c) => c.sql.startsWith('UPDATE'))).toBe(false);

    poolQueue = [() => [{ id: 3, tier: 2 }], () => [{ team_id: 31, position: null }]];
    await expect(divisionService.relegate(3, 1)).rejects.toMatchObject({
      message: 'No ranked teams to relegate',
    });
    expect(calls()).toHaveLength(4);
  });

  it('rejects a missing target tier without moving any team', async () => {
    poolQueue = [
      () => [{ id: 3, tier: 2 }],
      () => [{ team_id: 31, position: 1 }],
      () => [],
    ];
    await expect(divisionService.promote(3, 1)).rejects.toMatchObject({
      message: 'No higher tier division to promote to',
    });
    expect(calls()).toHaveLength(3);
    expect(calls().some((c) => c.sql.startsWith('UPDATE'))).toBe(false);

    poolQueue = [
      () => [{ id: 3, tier: 2 }],
      () => [{ team_id: 31, position: 1 }],
      () => [],
    ];
    await expect(divisionService.relegate(3, 1)).rejects.toMatchObject({
      message: 'No lower tier division to relegate to',
    });
    expect(calls()).toHaveLength(6);
  });

  it('rejects an unknown division with a single lookup', async () => {
    poolQueue = [() => []];

    await expect(divisionService.promote(3, 1)).rejects.toMatchObject({
      message: 'Division not found',
    });
    expect(calls()).toHaveLength(1);
  });

  it('keeps tenant isolation: division ids and target tiers are never shared', async () => {
    poolQueue = [
      () => [{ id: 3, tier: 2 }],
      () => [{ team_id: 31, position: 1 }],
      () => [{ id: 2 }],
      () => ({ affectedRows: 1 }),
      () => [{ id: 9, tier: 3 }],
      () => [{ team_id: 91, position: 1 }],
      () => [{ id: 8 }],
      () => ({ affectedRows: 1 }),
    ];

    await divisionService.promote(3, 1);
    await divisionService.promote(9, 1);

    const tierLookups = calls().filter((c) => c.sql.includes('tier < ?'));
    expect(tierLookups.map((c) => c.params)).toEqual([[3, 2], [9, 3]]);
    expect(calls().filter((c) => c.sql === MOVE_TEAM).map((c) => c.params)).toEqual([[2, 31], [8, 91]]);
  });

  it('propagates a repository error before any team mutation', async () => {
    const error = new Error('standings read failed');
    poolQueue = [() => [{ id: 3, tier: 2 }]];
    mocks.query.mockImplementationOnce(async () => {
      const next = poolQueue.shift();
      return [next ? next() : []];
    }).mockImplementationOnce(async () => { throw error; });

    await expect(divisionService.promote(3, 1)).rejects.toBe(error);
    expect(calls()).toHaveLength(2);
    expect(calls().some((c) => c.sql.startsWith('UPDATE'))).toBe(false);
  });
});
