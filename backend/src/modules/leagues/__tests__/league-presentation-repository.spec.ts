import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Leagues P7-03 Wave A batch 6 — presentation/repository parity.
 *
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 * Application services are mocked so recalculation order can be asserted.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getStandings: vi.fn(),
  recalculate: vi.fn(),
  recalculatePlayerStats: vi.fn(),
  recalculateTeamStats: vi.fn(),
  recordAudit: vi.fn(),
  findByLeague: vi.fn(),
  findTeamsByLeague: vi.fn(),
  findMatchesByLeague: vi.fn(),
  findLeagueById: vi.fn(),
  getPlayerStats: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/season.service.js', () => ({ seasonService: {} }));
vi.mock('../application/league.service.js', () => ({ leagueService: {} }));
vi.mock('../application/division.service.js', () => ({ divisionService: {} }));
vi.mock('../application/fixture.service.js', () => ({ fixtureService: {} }));
vi.mock('../application/standing.service.js', () => ({
  standingService: { getStandings: mocks.getStandings, recalculate: mocks.recalculate },
}));
vi.mock('../application/statistics.service.js', () => ({
  statisticsService: {
    getPlayerStats: mocks.getPlayerStats,
    recalculatePlayerStats: mocks.recalculatePlayerStats,
    recalculateTeamStats: mocks.recalculateTeamStats,
  },
}));
vi.mock('../infrastructure/repositories/division.repository.js', () => ({
  divisionRepository: { findByLeague: mocks.findByLeague, findTeamsByLeague: mocks.findTeamsByLeague },
}));
vi.mock('../infrastructure/repositories/fixture.repository.js', () => ({
  fixtureRepository: { findMatchesByLeague: mocks.findMatchesByLeague },
}));
vi.mock('../infrastructure/repositories/league.repository.js', () => ({
  leagueRepository: { findById: mocks.findLeagueById },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import {
  getStandingsHandler,
  recalculateStandingsHandler,
  recalculateStatsHandler,
  getMyLeaguesHandler,
} from '../presentation/league.controller.js';

function req(params: Record<string, unknown> = {}, query: Record<string, unknown> = {}): any {
  return { params, query, body: {}, userId: 9, ip: '127.0.0.1', headers: {} };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.execute.mockResolvedValue([[]]);
  mocks.query.mockResolvedValue([[]]);
  mocks.getStandings.mockResolvedValue([]);
  mocks.recalculate.mockResolvedValue(undefined);
  mocks.recalculatePlayerStats.mockResolvedValue(undefined);
  mocks.recalculateTeamStats.mockResolvedValue(undefined);
});

describe('league presentation has zero direct database access', () => {
  it('league.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/league.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('leaguePresentationRepository');
  });

  it('the repository owns the three presentation queries with distinct division-id semantics', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/league-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    expect(source).toContain('SELECT id FROM league_divisions WHERE league_id = ? ORDER BY tier');
    expect(source).toContain("'SELECT id FROM league_divisions WHERE league_id = ?'");
    expect(source).toContain('findMyLeagues');
  });
});

describe('standings reads', () => {
  it('an explicit division_id skips the division lookup entirely', async () => {
    const rows = [{ team_id: 4, points: 9 }];
    mocks.getStandings.mockResolvedValueOnce(rows);
    const reply = res();

    await getStandingsHandler(req({ id: '77' }, { division_id: '3' }), reply);

    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.getStandings).toHaveBeenCalledWith(3);
    expect(reply.out.sent).toEqual({ data: rows });
  });

  it('builds the ordered division map with the tier-sorted query and coerces the league id', async () => {
    mocks.query.mockResolvedValueOnce([[{ id: 1 }, { id: 2 }]]);
    mocks.getStandings
      .mockResolvedValueOnce([{ team_id: 10 }])
      .mockResolvedValueOnce([]);
    const reply = res();

    await getStandingsHandler(req({ id: '77' }), reply);

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(sql).toBe('SELECT id FROM league_divisions WHERE league_id = ? ORDER BY tier');
    expect(params).toEqual([77]);
    expect(mocks.getStandings.mock.calls).toEqual([[1], [2]]);
    expect(reply.out.sent).toEqual({ data: { 1: [{ team_id: 10 }], 2: [] } });
  });
});

describe('recalculation', () => {
  it('standings recalculation uses the unordered query and audits once after every division', async () => {
    mocks.query.mockResolvedValueOnce([[{ id: 3 }, { id: 4 }]]);
    const reply = res();

    await recalculateStandingsHandler(req({ id: '77' }), reply);

    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(sql).toBe('SELECT id FROM league_divisions WHERE league_id = ?');
    expect(params).toEqual([77]);
    expect(mocks.recalculate.mock.calls).toEqual([[3], [4]]);
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'LEAGUE.RECALCULATE_STANDINGS', entityId: 77, actorId: 9,
    }));
    expect(reply.out.sent).toEqual({ message: 'Standings recalculated' });
  });

  it('statistics recalculation refreshes player then team stats per division', async () => {
    mocks.query.mockResolvedValueOnce([[{ id: 3 }, { id: 4 }]]);
    const reply = res();

    await recalculateStatsHandler(req({ id: '77' }), reply);

    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(sql).toBe('SELECT id FROM league_divisions WHERE league_id = ?');
    expect(params).toEqual([77]);
    expect(mocks.recalculatePlayerStats.mock.calls).toEqual([[3], [4]]);
    expect(mocks.recalculateTeamStats.mock.calls).toEqual([[3], [4]]);
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'LEAGUE.RECALCULATE_STATS', entityId: 77,
    }));
    expect(reply.out.sent).toEqual({ message: 'Statistics recalculated' });
  });

  it('propagates a division-read error before any recalculation or audit', async () => {
    const error = new Error('division read failed');
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();

    await expect(recalculateStandingsHandler(req({ id: '77' }), reply)).rejects.toBe(error);
    expect(mocks.recalculate).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
    expect(reply.out.sent).toBeUndefined();
  });

  it('handles zero divisions without recalculating', async () => {
    const reply = res();
    await recalculateStatsHandler(req({ id: '77' }), reply);
    expect(mocks.recalculatePlayerStats).not.toHaveBeenCalled();
    expect(mocks.recalculateTeamStats).not.toHaveBeenCalled();
    expect(reply.out.sent).toEqual({ message: 'Statistics recalculated' });
  });
});

describe('my leagues', () => {
  it('binds the captain id as both a plain value and JSON and returns rows unchanged', async () => {
    const rows = [{ id: 6, league_name: 'Cup' }];
    mocks.query.mockResolvedValueOnce([rows]);
    const reply = res();

    await getMyLeaguesHandler(req(), reply);

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(params).toEqual([9, '9']);
    expect(sql).toContain("lt.captain_id = ? OR JSON_CONTAINS(lt.player_ids, CAST(? AS JSON), '$')");
    expect(reply.out.sent).toBe(rows);
  });

  it('returns an empty array when the player has no league teams', async () => {
    const reply = res();
    await getMyLeaguesHandler(req(), reply);
    expect(reply.out.sent).toEqual([]);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
