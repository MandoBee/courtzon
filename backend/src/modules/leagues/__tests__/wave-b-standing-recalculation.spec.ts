import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — standings SQL extraction.
 * SAFETY: getPool is mocked; no database/Docker/Live access.
 */
const mocks = vi.hoisted(() => ({ query: vi.fn(), execute: vi.fn() }));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3007';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

import { standingService } from '../application/standing.service.js';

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

describe('Wave B — standing.service owns only business rules', () => {
  it('contains no SQL, pool calls, or database import', () => {
    const source = readFileSync(
      new URL('../application/standing.service.ts', import.meta.url), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.query', 'pool.execute', 'RowDataPacket', 'SELECT ', 'INSERT ', 'DELETE ',
      '../../../database/mysql.js',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('findCompletedMatchesWithWinnerByDivision');
    expect(source).toContain('findConfirmedIds');
  });

  it('recalculates with the division/league scoping, completed-match rows and point rules', async () => {
    const matches = [
      { home_team_id: 11, away_team_id: 12, home_score: 2, away_score: 0, winner_team_id: 11 },
    ];
    const teams = [{ id: 11 }, { id: 12 }];
    poolQueue = [
      () => [{ league_id: 9 }],
      () => [{ id: 9, points_per_win: 3, points_per_draw: 1 }],
      () => matches,
      () => teams,
      () => ({ affectedRows: 1 }),
      () => ({ insertId: 1 }),
      () => ({ insertId: 2 }),
    ];

    await standingService.recalculate(5);

    expect(calls().slice(0, 5)).toEqual([
      { sql: 'SELECT league_id FROM league_divisions WHERE id = ?', params: [5] },
      { sql: 'SELECT * FROM leagues WHERE id = ?', params: [9] },
      {
        sql: 'SELECT lm.home_team_id, lm.away_team_id, lr.home_score, lr.away_score, lr.winner_team_id FROM league_matches lm JOIN league_results lr ON lr.match_id = lm.id WHERE lm.division_id = ? AND lm.status = \'completed\'',
        params: [5],
      },
      { sql: "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [5] },
      { sql: 'DELETE FROM league_standings WHERE division_id = ?', params: [5] },
    ]);
    expect(calls()[5].params).toEqual([5, 11, 1, 1, 0, 0, 2, 0, 2, 3, 1, '["W"]']);
    expect(calls()[6].params).toEqual([5, 12, 1, 0, 0, 1, 0, 2, -2, 0, 2, '["L"]']);
  });

  it('handles empty matches and teams with only the division delete', async () => {
    poolQueue = [
      () => [{ league_id: 9 }],
      () => [{ id: 9, points_per_win: 2, points_per_draw: 1 }],
      () => [],
      () => [],
      () => ({ affectedRows: 0 }),
    ];

    await expect(standingService.recalculate(5)).resolves.toBeUndefined();
    expect(calls()).toHaveLength(5);
    expect(calls().filter((c) => c.sql.startsWith('INSERT'))).toHaveLength(0);
  });

  it('stops with NotFoundError for an unknown division or league', async () => {
    poolQueue = [() => []];
    await expect(standingService.recalculate(5)).rejects.toMatchObject({
      message: 'Division not found',
    });
    expect(calls()).toHaveLength(1);

    poolQueue = [() => [{ league_id: 9 }], () => []];
    await expect(standingService.recalculate(5)).rejects.toMatchObject({
      message: 'League not found',
    });
    expect(calls()).toHaveLength(3);
  });

  it('propagates a completed-match read error before deleting standings', async () => {
    const error = new Error('match read failed');
    poolQueue = [
      () => [{ league_id: 9 }],
      () => [{ id: 9, points_per_win: 3, points_per_draw: 1 }],
    ];
    mocks.query.mockImplementationOnce(async () => {
      const next = poolQueue.shift();
      return [next ? next() : []];
    }).mockImplementationOnce(async () => {
      const next = poolQueue.shift();
      return [next ? next() : []];
    }).mockImplementationOnce(async () => { throw error; });

    await expect(standingService.recalculate(5)).rejects.toBe(error);
    expect(calls()).toHaveLength(3);
    expect(calls().some((c) => c.sql.startsWith('DELETE'))).toBe(false);
  });
});
