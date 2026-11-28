import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Player-experience P7-03 Wave A batch 6 — presentation/repository parity.
 *
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 * The application service stays out of scope (separate debt wave).
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/player.service.js', () => ({ playerService: {} }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import { getRankHistoryHandler, getMyTournamentsHandler } from '../presentation/player.controller.js';

function req(userId = 42): any {
  return { userId, query: {}, params: {}, body: {}, ip: '127.0.0.1', headers: {} };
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
});

describe('player presentation has zero direct database access', () => {
  it('player.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/player.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('playerPresentationRepository');
  });

  it('the repository owns both rank-history queries and the tournament query', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/player-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    expect(source).toContain('findRankHistory');
    expect(source).toContain('findMyTournaments');
    expect(source).toContain('JSON_CONTAINS(lt.player_ids');
  });
});

describe('rank history', () => {
  it('runs both scoped queries in order with exact params and preserves the envelope', async () => {
    const tournamentRows = [{ id: 5, rank_position: 2 }];
    const leagueRows = [{ id: 8, division_name: 'A' }];
    mocks.query
      .mockResolvedValueOnce([tournamentRows])
      .mockResolvedValueOnce([leagueRows]);
    const reply = res();

    await getRankHistoryHandler(req(42), reply);

    expect(mocks.query).toHaveBeenCalledTimes(2);
    const tournamentSql = mocks.query.mock.calls[0][0] as string;
    const leagueSql = mocks.query.mock.calls[1][0] as string;
    expect(mocks.query.mock.calls[0][1]).toEqual([42]);
    expect(mocks.query.mock.calls[1][1]).toEqual([42, '42']);
    expect(tournamentSql).toContain('ts.rank_position IS NOT NULL');
    expect(tournamentSql).toContain('ORDER BY t.start_date DESC');
    expect(leagueSql).toContain("JSON_CONTAINS(lt.player_ids, CAST(? AS JSON), '$')");
    expect(reply.out.sent).toEqual({
      tournament_standings: tournamentRows,
      league_standings: leagueRows,
    });
  });

  it('returns empty arrays for a player without standings', async () => {
    const reply = res();
    await getRankHistoryHandler(req(9), reply);
    expect(reply.out.sent).toEqual({ tournament_standings: [], league_standings: [] });
  });

  it('propagates a query error without sending a response', async () => {
    const error = new Error('read failed');
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();

    await expect(getRankHistoryHandler(req(9), reply)).rejects.toBe(error);
    expect(mocks.query).toHaveBeenCalledTimes(1);
    expect(reply.out.sent).toBeUndefined();
  });
});

describe('my tournaments', () => {
  it('binds only the acting user and returns rows unchanged', async () => {
    const rows = [{ id: 3, tournament_name: 'Cup', drawLocked: 1 }];
    mocks.query.mockResolvedValueOnce([rows]);
    const reply = res();

    await getMyTournamentsHandler(req(42), reply);

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(params).toEqual([42]);
    expect(sql).toContain("td.status = 'locked'");
    expect(sql).toContain('td.is_current = 1');
    expect(sql).toContain('ORDER BY tr.registered_at DESC');
    expect(reply.out.sent).toBe(rows);
  });

  it('returns an empty array and does not touch the write pool', async () => {
    const reply = res();
    await getMyTournamentsHandler(req(42), reply);
    expect(reply.out.sent).toEqual([]);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
