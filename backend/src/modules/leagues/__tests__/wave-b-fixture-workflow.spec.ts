import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — fixture workflow SQL extraction.
 * SAFETY: getPool is mocked; no database/Docker/Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  emit: vi.fn(),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3008';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));

import { fixtureService } from '../application/fixture.service.js';

const norm = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();
const calls = () => mocks.query.mock.calls.map((c: any[]) => ({ sql: norm(c[0]), params: c[1] }));
const executed = () => mocks.execute.mock.calls.map((c: any[]) => ({ sql: norm(c[0]), params: c[1] }));

let poolQueue: Array<() => unknown> = [];

function respond() {
  return async () => {
    const next = poolQueue.shift();
    return [next ? next() : []];
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  mocks.query.mockImplementation(respond());
  mocks.execute.mockResolvedValue([[]]);
});

const MATCH_INSERT = 'INSERT INTO league_matches (division_id, home_team_id, away_team_id, round, match_date, start_time, end_time, court_id, referee_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
const RESULT_INSERT = 'INSERT INTO league_results (match_id, home_score, away_score, winner_team_id, result_status, entered_by) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE home_score = VALUES(home_score), away_score = VALUES(away_score), winner_team_id = VALUES(winner_team_id), result_status = VALUES(result_status), entered_by = VALUES(entered_by)';

describe('Wave B — fixture.service keeps SQL in repositories', () => {
  it('contains no SQL, pool calls or transaction calls', () => {
    const source = readFileSync(
      new URL('../application/fixture.service.ts', import.meta.url), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.query', 'pool.execute', 'getConnection(', 'beginTransaction(', 'commit(', 'rollback(',
      'RowDataPacket', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', '../../../database/mysql.js',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('findRefereeUserId');
    expect(source).toContain(`emit('referee:assigned'`);
  });

  it('generates round-robin fixtures with exact division/team/fixture SQL', async () => {
    poolQueue = [
      () => [{ id: 7, format: 'round_robin' }],
      () => [{ id: 3 }, { id: 4 }],
      () => [{ id: 11 }, { id: 12 }, { id: 13 }],
      () => ({ insertId: 1 }),
      () => ({ insertId: 2 }),
      () => ({ insertId: 3 }),
      () => [], // second division has no teams
    ];

    await fixtureService.generateFixtures(7);

    expect(calls().slice(0, 3)).toEqual([
      { sql: 'SELECT * FROM leagues WHERE id = ?', params: [7] },
      { sql: "SELECT * FROM league_divisions WHERE league_id = ? AND status = 'active' ORDER BY tier", params: [7] },
      { sql: "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed' ORDER BY seed", params: [3] },
    ]);
    expect(calls().slice(3, 6).map((c) => ({ sql: c.sql, params: c.params }))).toEqual([
      { sql: MATCH_INSERT, params: [3, 12, 13, 1, null, null, null, null, null, 'scheduled'] },
      { sql: MATCH_INSERT, params: [3, 13, 11, 2, null, null, null, null, null, 'scheduled'] },
      { sql: MATCH_INSERT, params: [3, 11, 12, 3, null, null, null, null, null, 'scheduled'] },
    ]);
    expect(mocks.emit).toHaveBeenCalledWith('fixtures.generated', { leagueId: 7 }, {
      aggregateType: 'league', aggregateId: '7', aggregateVersion: 1,
    });
  });

  it('reverses fixtures for double round-robin without changing SQL binds', async () => {
    poolQueue = [
      () => [{ id: 7, format: 'double_round_robin' }],
      () => [{ id: 3 }],
      () => [{ id: 11 }, { id: 12 }],
      ...Array.from({ length: 2 }, () => () => ({ insertId: 1 })),
    ];

    await fixtureService.generateFixtures(7);

    expect(calls().filter((c) => c.sql === MATCH_INSERT).map((c) => c.params)).toEqual([
      [3, 11, 12, 1, null, null, null, null, null, 'scheduled'],
      [3, 12, 11, 2, null, null, null, null, null, 'scheduled'],
    ]);
  });

  it('rejects a league with no active divisions and emits nothing', async () => {
    poolQueue = [() => [{ id: 7, format: 'round_robin' }], () => []];

    await expect(fixtureService.generateFixtures(7)).rejects.toMatchObject({
      message: 'No active divisions found',
    });
    expect(calls()).toHaveLength(2);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('keeps tenant isolation across two leagues', async () => {
    poolQueue = [
      () => [{ id: 7, format: 'round_robin' }],
      () => [{ id: 3 }],
      () => [{ id: 11 }, { id: 12 }],
      () => ({ insertId: 1 }),
      () => [{ id: 8, format: 'round_robin' }],
      () => [{ id: 9 }],
      () => [{ id: 21 }, { id: 22 }],
      () => ({ insertId: 2 }),
    ];

    await fixtureService.generateFixtures(7);
    await fixtureService.generateFixtures(8);

    expect(calls()[0].params).toEqual([7]);
    expect(calls()[4].params).toEqual([8]);
    expect(calls().filter((c) => c.sql === MATCH_INSERT).map((c) => c.params[0])).toEqual([3, 9]);
    expect(calls().filter((c) => c.sql === MATCH_INSERT).map((c) => c.params[1])).toEqual([11, 21]);
  });

  it('assigns a court with the exact repository SQL', async () => {
    poolQueue = [
      () => [{ id: 44, division_id: 3 }],
      () => ({ affectedRows: 1 }),
    ];

    await fixtureService.assignCourt(44, 88);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_matches WHERE id = ?', params: [44] },
      { sql: 'UPDATE league_matches SET court_id = ?, updated_at = NOW() WHERE id = ?', params: [88, 44] },
    ]);
  });

  it('assigns a referee then resolves the user with execute and emits the event', async () => {
    poolQueue = [
      () => [{ id: 44, division_id: 3 }],
      () => ({ affectedRows: 1 }),
    ];
    mocks.execute.mockResolvedValue([[{ user_id: 501 }]]);

    await fixtureService.assignReferee(44, 77);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_matches WHERE id = ?', params: [44] },
      { sql: 'UPDATE league_matches SET referee_id = ?, updated_at = NOW() WHERE id = ?', params: [77, 44] },
    ]);
    expect(executed()).toEqual([
      { sql: 'SELECT user_id FROM referees WHERE id = ? AND deleted_at IS NULL LIMIT 1', params: [77] },
    ]);
    expect(mocks.emit).toHaveBeenCalledWith('referee:assigned', {
      matchId: 44, refereeId: 77, userId: 501, matchType: 'league',
    });
  });

  it('does not emit referee:assigned when no referee user exists', async () => {
    poolQueue = [
      () => [{ id: 44, division_id: 3 }],
      () => ({ affectedRows: 1 }),
    ];
    mocks.execute.mockResolvedValue([[]]);

    await fixtureService.assignReferee(44, 77);

    expect(executed()).toHaveLength(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('records a result, recalculates standings and emits once', async () => {
    const completed = [
      { home_team_id: 11, away_team_id: 12, home_score: 2, away_score: 1, winner_team_id: 11 },
    ];
    poolQueue = [
      () => [{ id: 44, division_id: 3, home_team_id: 11, away_team_id: 12 }],
      () => ({ insertId: 9 }),
      () => ({ affectedRows: 1 }),
      () => [{ league_id: 7 }],
      () => [{ id: 7, points_per_win: 3, points_per_draw: 1 }],
      () => completed,
      () => [{ id: 11 }, { id: 12 }],
      () => ({ affectedRows: 1 }), // standings delete
      () => ({ insertId: 1 }),
      () => ({ insertId: 2 }),
    ];

    await fixtureService.recordResult(44, 2, 1, 99);

    expect(calls().slice(0, 7)).toEqual([
      { sql: 'SELECT * FROM league_matches WHERE id = ?', params: [44] },
      { sql: RESULT_INSERT, params: [44, '2', '1', 11, 'submitted', 99] },
      { sql: 'UPDATE league_matches SET status = ?, updated_at = NOW() WHERE id = ?', params: ['completed', 44] },
      { sql: 'SELECT league_id FROM league_divisions WHERE id = ?', params: [3] },
      { sql: 'SELECT * FROM leagues WHERE id = ?', params: [7] },
      {
        sql: 'SELECT lm.home_team_id, lm.away_team_id, lr.home_score, lr.away_score, lr.winner_team_id FROM league_matches lm JOIN league_results lr ON lr.match_id = lm.id WHERE lm.division_id = ? AND lm.status = \'completed\'',
        params: [3],
      },
      { sql: "SELECT id FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [3] },
    ]);
    expect(calls()[7].sql).toBe('DELETE FROM league_standings WHERE division_id = ?');
    expect(calls()[8].params).toEqual([3, 11, 1, 1, 0, 0, 2, 1, 1, 3, 1, '["W"]']);
    expect(calls()[9].params).toEqual([3, 12, 1, 0, 0, 1, 1, 2, -1, 0, 2, '["L"]']);
    expect(mocks.emit).toHaveBeenCalledWith('match.result.recorded', { matchId: 44, winnerTeamId: 11 }, {
      aggregateType: 'league', aggregateId: '3', aggregateVersion: 1,
    });
  });

  it('records a draw with a null winner and skips recalculation for an unscoped division', async () => {
    poolQueue = [
      () => [{ id: 44, division_id: 3, home_team_id: 11, away_team_id: 12 }],
      () => ({ insertId: 9 }),
      () => ({ affectedRows: 1 }),
      () => [],
    ];

    await fixtureService.recordResult(44, 1, 1, 99);

    expect(calls()[1].params).toEqual([44, '1', '1', null, 'submitted', 99]);
    expect(calls()).toHaveLength(4);
    expect(mocks.emit).toHaveBeenCalledWith('match.result.recorded', { matchId: 44, winnerTeamId: null }, {
      aggregateType: 'league', aggregateId: '3', aggregateVersion: 1,
    });
  });

  it('rejects an unknown match before any write', async () => {
    poolQueue = [() => []];

    await expect(fixtureService.recordResult(44, 2, 1, 99)).rejects.toMatchObject({
      message: 'Match not found',
    });
    expect(calls()).toHaveLength(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a repository error and leaves event emission untouched', async () => {
    const error = new Error('match lookup failed');
    mocks.query.mockImplementationOnce(async () => { throw error; });

    await expect(fixtureService.assignCourt(44, 88)).rejects.toBe(error);
    expect(calls()).toHaveLength(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
