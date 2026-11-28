import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 6 — league registration/approval SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live
 * environment is accessed. These specs pin the exact SQL/bind contracts that
 * the application service delegates to named business-data repositories while
 * keeping the registration state machine in the service.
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
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3006';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));

import { leagueService } from '../application/league.service.js';

const norm = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();
const calls = () => mocks.query.mock.calls.map((c: any[]) => ({ sql: norm(c[0]), params: c[1] }));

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

describe('Wave B — league.service registration keeps SQL in repositories', () => {
  it('no longer contains direct pool/database access or SQL literals', () => {
    const source = readFileSync(
      new URL('../application/league.service.ts', import.meta.url), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'RowDataPacket',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', "../../../database/mysql.js",
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('leagueTeamRepository');
    expect(source).toContain('divisionRepository');
  });

  it('registers a pending team with the exact division-scoped SQL and bind order', async () => {
    const created = { id: 55, division_id: 3, team_name: 'Falcons', status: 'pending', seed: 3 };
    poolQueue = [
      () => [{ id: 7, status: 'registration_open', max_teams: 10 }], // league lookup
      () => [{ id: 3, capacity: 4 }], // default division
      () => [], // duplicate-name check
      () => [{ c: 1 }], // confirmed count
      () => [{ c: 2 }], // seed count
      () => ({ insertId: 55 }), // insert
      () => [created], // row mapping
    ];

    const result = await leagueService.registerTeam(7, 'Falcons', 42, [10, 11]);

    expect(result).toBe(created);
    expect(calls()).toEqual([
      { sql: 'SELECT * FROM leagues WHERE id = ?', params: [7] },
      { sql: 'SELECT * FROM league_divisions WHERE league_id = ? ORDER BY tier ASC LIMIT 1', params: [7] },
      { sql: 'SELECT * FROM league_teams WHERE division_id = ? AND team_name = ?', params: [3, 'Falcons'] },
      { sql: "SELECT COUNT(*) AS c FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [3] },
      { sql: 'SELECT COUNT(*) AS c FROM league_teams WHERE division_id = ?', params: [3] },
      {
        sql: 'INSERT INTO league_teams (division_id, team_name, captain_id, player_ids, status, waiting_order, seed) VALUES (?, ?, ?, ?, ?, ?, ?)',
        params: [3, 'Falcons', 42, '[10,11]', 'pending', null, 3],
      },
      { sql: 'SELECT * FROM league_teams WHERE id = ?', params: [55] },
    ]);
  });

  it('puts a team in the waiting list with the next waiting order when the division is full', async () => {
    const created = { id: 56, division_id: 3, status: 'waiting', waiting_order: 7, seed: 6 };
    poolQueue = [
      () => [{ id: 7, status: 'registration_closed', max_teams: 10 }],
      () => [{ id: 3, capacity: 1 }], // capacity overrides max_teams
      () => [],
      () => [{ c: 1 }], // full
      () => [{ next_order: 7 }],
      () => [{ c: 5 }],
      () => ({ insertId: 56 }),
      () => [created],
    ];

    const result = await leagueService.registerTeam(7, 'Owls');

    expect(result).toBe(created);
    expect(calls()[4]).toEqual({
      sql: "SELECT COALESCE(MAX(waiting_order), 0) + 1 AS next_order FROM league_teams WHERE division_id = ? AND status = 'waiting'",
      params: [3],
    });
    expect(calls()[5].params).toEqual([3]);
    expect(calls()[6].params).toEqual([3, 'Owls', null, null, 'waiting', 7, 6]);
  });

  it('rejects a duplicate name before any insert', async () => {
    poolQueue = [
      () => [{ id: 7, status: 'registration_open', max_teams: 10 }],
      () => [{ id: 3, capacity: 4 }],
      () => [{ id: 99, team_name: 'Falcons' }],
    ];

    await expect(leagueService.registerTeam(7, 'Falcons')).rejects.toMatchObject({
      message: 'Team name already registered in this division',
    });
    expect(calls()).toHaveLength(3);
    expect(calls().some((c) => c.sql.startsWith('INSERT'))).toBe(false);
  });

  it('rejects registration when the league has no division or is not open', async () => {
    poolQueue = [
      () => [{ id: 7, status: 'registration_open', max_teams: 10 }],
      () => [],
    ];
    await expect(leagueService.registerTeam(7, 'Falcons')).rejects.toMatchObject({
      message: 'No divisions found for this league not found',
    });
    expect(calls()).toHaveLength(2);

    poolQueue = [() => [{ id: 8, status: 'running', max_teams: 10 }]];
    await expect(leagueService.registerTeam(8, 'Falcons')).rejects.toMatchObject({
      message: 'Registration is not open for this league',
    });
    expect(calls()).toHaveLength(3);
    expect(calls()[2].sql).toBe('SELECT * FROM leagues WHERE id = ?');
  });

  it('keeps tenant scope: two leagues never share a division id or bind value', async () => {
    poolQueue = [
      () => [{ id: 7, status: 'registration_open', max_teams: 10 }],
      () => [{ id: 3, capacity: 4 }], () => [], () => [{ c: 0 }], () => [{ c: 0 }],
      () => ({ insertId: 1 }), () => [{ id: 1 }],
      () => [{ id: 8, status: 'registration_open', max_teams: 10 }],
      () => [{ id: 9, capacity: 4 }], () => [], () => [{ c: 0 }], () => [{ c: 0 }],
      () => ({ insertId: 2 }), () => [{ id: 2 }],
    ];

    await leagueService.registerTeam(7, 'A');
    await leagueService.registerTeam(8, 'B');

    const sql = calls();
    expect(sql[1].params).toEqual([7]);
    expect(sql[8].params).toEqual([8]);
    expect(sql.filter((c) => c.sql.startsWith('INSERT')).map((c) => c.params[0])).toEqual([3, 9]);
    expect(sql.filter((c) => c.sql.startsWith('INSERT')).map((c) => c.params[1])).toEqual(['A', 'B']);
  });

  it('cancels a pending registration with an exact status update', async () => {
    poolQueue = [
      () => [{ id: 12, division_id: 3, status: 'pending' }],
      () => ({ affectedRows: 1 }),
    ];

    await leagueService.cancelRegistration(12);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_teams WHERE id = ?', params: [12] },
      { sql: "UPDATE league_teams SET status = 'cancelled' WHERE id = ?", params: [12] },
    ]);
  });

  it('does not update an invalid team transition', async () => {
    poolQueue = [() => [{ id: 12, division_id: 3, status: 'withdrawn' }]];

    await expect(leagueService.cancelRegistration(12)).rejects.toMatchObject({
      message: "Cannot transition team registration from 'withdrawn' to 'cancelled'",
    });
    expect(calls().some((c) => c.sql.startsWith('UPDATE'))).toBe(false);
  });

  it('confirms a team and promotes the first waiting team when capacity allows', async () => {
    poolQueue = [
      () => [{ id: 12, division_id: 3, status: 'pending' }], // team
      () => ({ affectedRows: 1 }), // confirm
      () => [{ id: 21, division_id: 3, status: 'waiting', waiting_order: 1 }], // first waiting
      () => [{ capacity: 2 }], // division capacity
      () => [{ c: 1 }], // confirmed count
      () => ({ affectedRows: 1 }), // promote waiting
    ];

    await leagueService.confirmRegistration(12);

    expect(calls()).toEqual([
      { sql: 'SELECT * FROM league_teams WHERE id = ?', params: [12] },
      { sql: "UPDATE league_teams SET status = 'confirmed' WHERE id = ?", params: [12] },
      { sql: "SELECT * FROM league_teams WHERE division_id = ? AND status = 'waiting' ORDER BY waiting_order ASC LIMIT 1", params: [3] },
      { sql: 'SELECT capacity FROM league_divisions WHERE id = ?', params: [3] },
      { sql: "SELECT COUNT(*) AS c FROM league_teams WHERE division_id = ? AND status = 'confirmed'", params: [3] },
      { sql: "UPDATE league_teams SET status = 'confirmed' WHERE id = ?", params: [21] },
    ]);
  });

  it('promotes a waiting team with zero capacity and leaves empty waiting lists untouched', async () => {
    poolQueue = [
      () => [{ id: 12, division_id: 3, status: 'waiting' }],
      () => ({ affectedRows: 1 }),
      () => [{ id: 22, waiting_order: 2 }],
      () => [{ capacity: 0 }],
      () => [{ c: 9 }],
      () => ({ affectedRows: 1 }),
    ];
    await leagueService.confirmRegistration(12);
    expect(calls()[5].params).toEqual([22]);

    poolQueue = [
      () => [{ id: 13, division_id: 4, status: 'pending' }],
      () => ({ affectedRows: 1 }),
      () => [],
    ];
    await leagueService.confirmRegistration(13);
    expect(calls()).toHaveLength(9);
    expect(calls().filter((c) => c.sql.startsWith('UPDATE'))).toHaveLength(3);
  });

  it('propagates a repository query error without issuing a mutation', async () => {
    const error = new Error('division read failed');
    mocks.query.mockImplementationOnce(async () => { throw error; });

    await expect(leagueService.registerTeam(7, 'Falcons')).rejects.toBe(error);
    expect(calls()).toHaveLength(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
