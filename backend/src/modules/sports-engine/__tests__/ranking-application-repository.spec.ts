// ============================================================================
// P7-03 Wave B — Module 21 ranking application/repository boundary.
// SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
// financial environment is accessed. These specs pin the moved SQL, bind
// order, scope filters, empty results, error propagation and ELO maths.
// ============================================================================
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ kind: 'query' | 'execute'; sql: string; params: any[] }> = [];
  let rows: any[][] = [];
  let failAt: number | null = null;
  let failure: Error | null = null;

  const record = (kind: 'query' | 'execute', sql: string, params: any[]): void => {
    const index = calls.push({ kind, sql, params }) - 1;
    if (failAt === index && failure) throw failure;
  };

  const pool = {
    async query(sql: string, params: any[] = []) {
      record('query', sql, params);
      return [rows.shift() ?? [], []];
    },
    async execute(sql: string, params: any[] = []) {
      record('execute', sql, params);
      return [{ affectedRows: 0 }, []];
    },
  };

  return {
    pool,
    calls,
    reset() {
      calls.length = 0;
      rows = [];
      failAt = null;
      failure = null;
    },
    setRows(nextRows: any[][]) { rows = nextRows; },
    setFailure(index: number, error: Error) { failAt = index; failure = error; },
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));

import { rankingService } from '../application/ranking.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  h.reset();
});

describe('application layer boundary', () => {
  it('keeps all DB access out of ranking.service.ts', () => {
    const source = readFileSync(fileURLToPath(new URL('../application/ranking.service.ts', import.meta.url)), 'utf-8');
    expect(source).toContain('rankingRepository');
    for (const token of ['getPool(', 'pool.query', 'pool.execute', 'SELECT ', 'INSERT INTO', 'UPDATE ']) {
      expect(source).not.toContain(token);
    }
  });
});

describe('getRankings', () => {
  it('preserves leaderboard SQL, default limit and response shaping', async () => {
    h.setRows([[
      {
        user_id: 7, full_name: 'A', avatar_url: null, rating: 1400, matches_played: 10,
        wins: 999, losses: 88, win_rate: 55, rank_position: 1,
        sport_name: 'Tennis', last_match_at: '2026-11-01',
      },
      {
        user_id: 8, full_name: 'B', avatar_url: 'b.png', rating: 1300, matches_played: 0,
        wins: 777, losses: 66, win_rate: 44, rank_position: 2,
        sport_name: 'Tennis', last_match_at: null,
      },
    ]]);

    const result = await rankingService.getRankings({});

    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].kind).toBe('query');
    expect(h.calls[0].params).toEqual([100]);
    for (const fragment of [
      'COALESCE(er.matches_played, 0) AS wins, 0 AS losses, 0 AS win_rate',
      'ROW_NUMBER() OVER (ORDER BY er.rating DESC) AS rank_position',
      'JOIN users u ON u.id = er.user_id',
      'LEFT JOIN sports s ON s.id = er.sport_id',
      'WHERE 1 = 1',
      'ORDER BY er.rating DESC',
      'LIMIT ?',
    ]) {
      expect(h.calls[0].sql).toContain(fragment);
    }
    expect(result).toEqual([
      {
        user_id: 7, full_name: 'A', avatar_url: null, rating: 1400, matches_played: 10,
        wins: 10, losses: 0, win_rate: 100, rank_position: 1,
        sport_name: 'Tennis', last_match_at: '2026-11-01',
      },
      {
        user_id: 8, full_name: 'B', avatar_url: 'b.png', rating: 1300, matches_played: 0,
        wins: 0, losses: 0, win_rate: 0, rank_position: 2,
        sport_name: 'Tennis', last_match_at: null,
      },
    ]);
  });

  it('maps an empty result set to an empty ranking', async () => {
    h.setRows([[]]);
    await expect(rankingService.getRankings({})).resolves.toEqual([]);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].params).toEqual([100]);
  });

  it('keeps sport scoping and the existing ignored type/orgId parameters', async () => {
    h.setRows([[]]);
    await rankingService.getRankings({ type: 'league', sportId: 4, orgId: 9, limit: 5 });

    expect(h.calls[0].sql).toContain('WHERE 1 = 1 AND er.sport_id = ?');
    expect(h.calls[0].sql).not.toContain('org_id');
    expect(h.calls[0].params).toEqual([4, 5]);
  });

  it('keeps falsy sportId and limit fallbacks unchanged', async () => {
    h.setRows([[], []]);
    await rankingService.getRankings({ sportId: 0, limit: 0 });
    await rankingService.getRankings({ sportId: NaN });

    expect(h.calls.map((call) => call.params)).toEqual([[100], [100]]);
    expect(h.calls[0].sql).toContain('WHERE 1 = 1');
    expect(h.calls[0].sql).not.toContain('er.sport_id = ?');
  });

  it('propagates a leaderboard query failure unchanged', async () => {
    const error = new Error('rankings unavailable');
    h.setFailure(0, error);
    await expect(rankingService.getRankings({})).rejects.toBe(error);
    expect(h.calls).toHaveLength(1);
  });
});

describe('calculateElo', () => {
  it('computes both ratings from existing rows without seeding or using matchId', async () => {
    h.setRows([[{ rating: 1200 }], [{ rating: 1000 }]]);

    const result = await rankingService.calculateElo(55, 7, 8, 4);

    expect(h.calls.map((call) => call.kind)).toEqual(['query', 'query', 'execute', 'execute']);
    expect(h.calls[0].sql).toBe('SELECT rating FROM elo_ratings WHERE user_id = ? AND sport_id = ?');
    expect(h.calls[0].params).toEqual([7, 4]);
    expect(h.calls[1].params).toEqual([8, 4]);
    expect(h.calls[2].sql).toContain('UPDATE elo_ratings SET rating = ?, matches_played = matches_played + 1, last_match_at = NOW()');
    expect(h.calls[2].params).toEqual([1208, 7, 4]);
    expect(h.calls[3].params).toEqual([992, 8, 4]);
    expect(result).toEqual({ winnerNewRating: 1208, loserNewRating: 992 });
    expect(h.calls.some((call) => call.sql.includes('INSERT INTO'))).toBe(false);
    expect(h.calls.some((call) => call.params.includes(55))).toBe(false);
  });

  it('seeds missing ratings with the service defaults before updating them', async () => {
    h.setRows([[], []]);

    const result = await rankingService.calculateElo(55, 7, 8, 4);

    expect(h.calls.map((call) => call.kind)).toEqual(['query', 'execute', 'query', 'execute', 'execute', 'execute']);
    expect(h.calls[1].sql).toBe('INSERT INTO elo_ratings (user_id, sport_id, rating, matches_played, k_factor) VALUES (?, ?, ?, 0, ?)');
    expect(h.calls[1].params).toEqual([7, 4, 1200, 32]);
    expect(h.calls[3].params).toEqual([8, 4, 1200, 32]);
    expect(h.calls[4].params).toEqual([1216, 7, 4]);
    expect(h.calls[5].params).toEqual([1184, 8, 4]);
    expect(result).toEqual({ winnerNewRating: 1216, loserNewRating: 1184 });
  });

  it('propagates a rating lookup failure without seeding or updating', async () => {
    const error = new Error('elo lookup failed');
    h.setFailure(0, error);

    await expect(rankingService.calculateElo(55, 7, 8, 4)).rejects.toBe(error);
    expect(h.calls.map((call) => call.kind)).toEqual(['query']);
  });

  it('propagates a rating update failure and stops before the second player', async () => {
    const error = new Error('elo write failed');
    h.setRows([[{ rating: 1200 }], [{ rating: 1000 }]]);
    h.setFailure(2, error);

    await expect(rankingService.calculateElo(55, 7, 8, 4)).rejects.toBe(error);
    expect(h.calls.map((call) => call.kind)).toEqual(['query', 'query', 'execute']);
    expect(h.calls[2].params).toEqual([1208, 7, 4]);
  });
});
