import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wave A batch 8 — sports-engine presentation/repository parity.
 * Mocked getPool only; no real DB or containers are used.
 */
const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(), query: queryMock, getConnection: vi.fn() }),
}));
vi.mock('../application/ranking.service.js', () => ({
  rankingService: { getRankings: vi.fn(), calculateElo: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));

import { sportsEnginePresentationRepository } from '../infrastructure/repositories/sports-engine-presentation.repository.js';
import {
  getOptimizedScheduleHandler, getPlayerAnalyticsHandler, getMatchQualityHandler,
  getSportsTrendsHandler, getPartnerRecommendationsHandler, getCoachRecommendationsHandler,
} from '../presentation/sports-engine.controller.js';

const presentationFiles = [
  '../../rbac/presentation/rbac.controller.ts',
  '../../settlement/presentation/booking-settlement.controller.ts',
  '../../settlement/presentation/settlement.controller.ts',
  '../../sports-engine/presentation/sports-engine.controller.ts',
  '../../support/presentation/support.controller.ts',
  '../../upload/presentation/upload.routes.ts',
];

function makeReply() {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) { this.statusCode = code; return this; },
    send(body: any) { this.payload = body; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  queryMock.mockReset();
});

describe('zero direct database access in the six presentation files', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
  ];

  it.each(presentationFiles)('%s contains no DB primitives and no raw SQL', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('optimized schedule — SQL parity and response shape', () => {
  it('keeps the resource query and availability mapping', async () => {
    queryMock.mockResolvedValueOnce([[
      { id: 3, name: 'Court A', branch_name: 'Main', sport_id: 1, hourly_price: 100,
        opening_time: '08:00', closing_time: '22:00', booking_count: 2 },
    ], []]);

    const reply = makeReply();
    await getOptimizedScheduleHandler({ query: { limit: '7' } } as any, reply as any);

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain('COALESCE((SELECT COUNT(*) FROM bookings bk');
    expect(sql).toContain('ORDER BY booking_count ASC');
    expect(sql).toContain('LIMIT ?');
    expect(params).toEqual([7]);
    expect(reply.payload).toEqual([{
      resource_id: 3, resource_name: 'Court A', branch_name: 'Main', sport_id: 1,
      hourly_price: 100, opening_time: '08:00', closing_time: '22:00',
      availability_score: 80, reasons: ['Low booking volume', 'Available this week'],
    }]);
  });

  it('returns an empty array when no resources match', async () => {
    queryMock.mockResolvedValueOnce([[], []]);
    const reply = makeReply();
    await getOptimizedScheduleHandler({ query: {} } as any, reply as any);
    expect(queryMock.mock.calls[0][1]).toEqual([10]);
    expect(reply.payload).toEqual([]);
  });
});

describe('player analytics — SQL parity, 404, win-rate', () => {
  it('performs the three original queries in order and shapes the response', async () => {
    queryMock
      .mockResolvedValueOnce([[{ id: 7, full_name: 'Player', avatar_url: null }], []])
      .mockResolvedValueOnce([[{ total: 10, wins: 6, losses: 4 }], []])
      .mockResolvedValueOnce([[{ sport_name: 'Tennis', matches: 10, wins: 6 }], []]);

    const reply = makeReply();
    await getPlayerAnalyticsHandler({ params: { id: '7' } } as any, reply as any);

    expect(queryMock.mock.calls[0][0]).toBe('SELECT id, full_name, avatar_url FROM users WHERE id = ?');
    expect(queryMock.mock.calls[0][1]).toEqual([7]);
    expect(queryMock.mock.calls[1][1]).toEqual([7, 7, 7, 7]);
    expect(queryMock.mock.calls[2][1]).toEqual([7, 7, 7]);
    expect(reply.payload).toEqual({
      user_id: 7, full_name: 'Player', total_matches: 10, wins: 6, losses: 4,
      win_rate: 60, sport_breakdown: [{ sport_name: 'Tennis', matches: 10, wins: 6 }],
    });
  });

  it('404s a missing player without running stats queries', async () => {
    queryMock.mockResolvedValueOnce([[], []]);
    const reply = makeReply();
    await getPlayerAnalyticsHandler({ params: { id: '404' } } as any, reply as any);
    expect(reply.statusCode).toBe(404);
    expect(reply.payload).toEqual({ error: 'Player not found' });
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('propagates a repository failure', async () => {
    queryMock.mockRejectedValueOnce(new Error('analytics down'));
    await expect(getPlayerAnalyticsHandler({ params: { id: '7' } } as any, makeReply() as any))
      .rejects.toThrow('analytics down');
  });
});

describe('match quality — SQL parity and mapping', () => {
  it('keeps the 50-row completed-match query and quality thresholds', async () => {
    queryMock.mockResolvedValueOnce([[
      { match_id: 1, status: 'completed', has_winner: 1, rating_gap: 50 },
      { match_id: 2, status: 'completed', has_winner: 0, rating_gap: 150 },
      { match_id: 3, status: 'completed', has_winner: 1, rating_gap: 300 },
      { match_id: 4, status: 'completed', has_winner: 1, rating_gap: 500 },
    ], []]);

    const reply = makeReply();
    await getMatchQualityHandler({} as any, reply as any);

    expect(queryMock.mock.calls[0][0]).toContain('ORDER BY pm.created_at DESC LIMIT 50');
    expect(queryMock.mock.calls[0][1]).toBeUndefined();
    expect(reply.payload).toEqual([
      { match_id: 1, has_winner: true, quality_score: 95, skill_balance: 95 },
      { match_id: 2, has_winner: false, quality_score: 80, skill_balance: 85 },
      { match_id: 3, has_winner: true, quality_score: 60, skill_balance: 70 },
      { match_id: 4, has_winner: true, quality_score: 40, skill_balance: 50 },
    ]);
  });

  it('maps empty rows to an empty array', async () => {
    queryMock.mockResolvedValueOnce([[], []]);
    const reply = makeReply();
    await getMatchQualityHandler({} as any, reply as any);
    expect(reply.payload).toEqual([]);
  });
});

describe('sports trends — three grouped series', () => {
  it('passes the same 6-month parameter to all three queries and preserves keys', async () => {
    queryMock
      .mockResolvedValueOnce([[{ month: '2026-11', count: 4, revenue: 400 }], []])
      .mockResolvedValueOnce([[{ month: '2026-11', count: 2 }], []])
      .mockResolvedValueOnce([[{ month: '2026-11', count: 3 }], []]);

    const reply = makeReply();
    await getSportsTrendsHandler({} as any, reply as any);

    expect(queryMock).toHaveBeenCalledTimes(3);
    for (const [sql, params] of queryMock.mock.calls) {
      expect(sql).toContain('INTERVAL ? MONTH');
      expect(params).toEqual([6]);
    }
    expect(reply.payload).toEqual({
      bookings: [{ month: '2026-11', count: 4, revenue: 400 }],
      tournaments: [{ month: '2026-11', count: 2 }],
      academy_enrollments: [{ month: '2026-11', count: 3 }],
    });
  });

  it('preserves empty series', async () => {
    queryMock.mockResolvedValue([[], []]);
    const reply = makeReply();
    await getSportsTrendsHandler({} as any, reply as any);
    expect(reply.payload).toEqual({ bookings: [], tournaments: [], academy_enrollments: [] });
  });
});

describe('recommendations — partner and coach', () => {
  it('uses the first ELO row for defaults and keeps candidate ordering params', async () => {
    queryMock
      .mockResolvedValueOnce([[{ sport_id: 4, rating: 1500 }], []])
      .mockResolvedValueOnce([[
        { user_id: 8, full_name: 'Partner', avatar_url: null, rating: 1460, matches_played: 9, sport_id: 4 },
      ], []]);

    const reply = makeReply();
    await getPartnerRecommendationsHandler({ userId: 7, query: { limit: '5' } } as any, reply as any);

    expect(queryMock.mock.calls[0][1]).toEqual([7]);
    const [sql, params] = queryMock.mock.calls[1];
    expect(sql).toContain('ORDER BY ABS(er.rating - ?) ASC, er.matches_played DESC');
    expect(params).toEqual([7, 4, 1500, 5]);
    expect(reply.payload).toEqual([{
      user_id: 8, full_name: 'Partner', avatar_url: null,
      compatibility_score: 96, skill_gap: 40, common_sports: [], mutual_friends: 0,
    }]);
  });

  it('falls back to sport 1 / rating 1200 with no ELO rows', async () => {
    queryMock
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[], []]);

    await getPartnerRecommendationsHandler({ userId: 7, query: {} } as any, makeReply() as any);

    expect(queryMock.mock.calls[1][1]).toEqual([7, 1, 1200, 10]);
  });

  it('keeps the approved-coach query and fixed compatibility score', async () => {
    queryMock.mockResolvedValueOnce([[
      { user_id: 12, full_name: 'Coach', avatar_url: null, hourly_rate: 200, rating_avg: 4.5, experience_years: 6 },
    ], []]);

    const reply = makeReply();
    await getCoachRecommendationsHandler({ userId: 7, query: { limit: '3' } } as any, reply as any);

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain("ps.service_key = 'coach_default'");
    expect(sql).toContain("cp.status = 'approved' AND pp.is_available = 1");
    expect(params).toEqual([3]);
    expect(reply.payload).toEqual([{
      user_id: 12, full_name: 'Coach', avatar_url: null, hourly_rate: 200,
      rating_avg: 4.5, experience_years: 6, compatibility_score: 80,
    }]);
  });

  it('propagates repository errors from recommendations', async () => {
    queryMock.mockRejectedValueOnce(new Error('elo db failed'));
    await expect(getPartnerRecommendationsHandler({ userId: 7, query: {} } as any, makeReply() as any))
      .rejects.toThrow('elo db failed');
  });
});
