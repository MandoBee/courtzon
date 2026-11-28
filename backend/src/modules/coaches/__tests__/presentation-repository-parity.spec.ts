import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Coaches P7-03 Wave A batch 7 — presentation/repository parity.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import {
  getCoachRevenueHandler,
  getCoachRevenueSummaryHandler,
  getCoachAttendanceHandler,
  getCoachStatisticsHandler,
} from '../presentation/referee.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 9, ip: '127.0.0.1', headers: {}, ...overrides };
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
});

describe('coach presentation has zero direct database access', () => {
  it('referee.controller.ts contains no pool/connection calls or row types', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/referee.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'RowDataPacket', 'mysql2', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('coachPresentationRepository');
  });
});

describe('coach revenue', () => {
  it('resolves the coach id with execute, then returns raw session rows via query', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 11 }]]);
    mocks.query.mockResolvedValueOnce([[{ id: 5, player_id: 3, price: '250', player_name: 'Player' }]]);
    const reply = res();

    await getCoachRevenueHandler(req(), reply);

    expect(mocks.execute.mock.calls[0][0]).toBe('SELECT cp.id FROM coach_profiles cp WHERE cp.user_id = ? AND cp.deleted_at IS NULL');
    expect(mocks.execute.mock.calls[0][1]).toEqual([9]);
    expect(String(mocks.query.mock.calls[0][0])).toContain('LEFT JOIN users u ON u.id = cs.player_id');
    expect(String(mocks.query.mock.calls[0][0])).toContain('ORDER BY cs.start_time DESC');
    expect(mocks.query.mock.calls[0][1]).toEqual([11]);
    expect(reply.out.sent).toEqual({ data: [{ id: 5, player_id: 3, price: '250', player_name: 'Player' }] });
  });

  it('throws COACH_NOT_FOUND when the profile lookup is empty', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    const reply = res();
    await expect(getCoachRevenueHandler(req(), reply)).rejects.toMatchObject({
      name: 'NotFoundError', statusCode: 404, errorCode: 'NOT_FOUND',
      message: 'COACH_NOT_FOUND not found',
    });
    expect(mocks.query).not.toHaveBeenCalled();
    expect(reply.out.sent).toBeUndefined();
  });

  it('propagates query errors unchanged', async () => {
    const error = new Error('query failed');
    mocks.execute.mockResolvedValueOnce([[{ id: 11 }]]);
    mocks.query.mockRejectedValueOnce(error);
    await expect(getCoachRevenueHandler(req(), res())).rejects.toBe(error);
  });
});

describe('coach revenue summary, attendance and statistics', () => {
  it('preserves the raw totals/byMonth response shape', async () => {
    const totals = { total_sessions: 3, total_revenue: '750', pending_revenue: '100' };
    const byMonth = [{ month: '2026-11', session_count: 3, earnings: '600' }];
    mocks.execute.mockResolvedValueOnce([[{ id: 12 }]]);
    mocks.query
      .mockResolvedValueOnce([[totals]])
      .mockResolvedValueOnce([byMonth]);
    const reply = res();

    await getCoachRevenueSummaryHandler(req(), reply);

    expect(mocks.execute.mock.calls[0][1]).toEqual([9]);
    expect(String(mocks.query.mock.calls[0][0])).toContain("cs.status IN ('scheduled','confirmed','in_progress')");
    expect(String(mocks.query.mock.calls[1][0])).toContain('GROUP BY DATE_FORMAT(cs.start_time,');
    expect(mocks.query.mock.calls.map((c) => c[1])).toEqual([[12], [12]]);
    expect(reply.out.sent).toEqual({ summary: totals, byMonth });
  });

  it('returns the raw attendance stats row with empty-result coercion preserved', async () => {
    const stats = { total: 0, completed: 0, cancelled: 0, no_show: 0 };
    mocks.execute.mockResolvedValueOnce([[{ id: 12 }]]);
    mocks.query.mockResolvedValueOnce([[stats]]);
    const reply = res();
    await getCoachAttendanceHandler(req(), reply);
    expect(String(mocks.query.mock.calls[0][0])).toContain("cs.status = 'no_show'");
    expect(reply.out.sent).toEqual(stats);
  });

  it('computes statistics with the original Number/Math.round semantics', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 13, rating_avg: '4.5' }]]);
    mocks.query.mockResolvedValueOnce([[{ total_sessions: '8', total_players: '4', total_hours: '12', completed_sessions: '6' }]]);
    const reply = res();
    await getCoachStatisticsHandler(req(), reply);
    expect(mocks.execute.mock.calls[0][1]).toEqual([9]);
    expect(mocks.query.mock.calls[0][1]).toEqual([13]);
    expect(reply.out.sent).toEqual({
      totalSessions: 8, totalPlayers: 4, totalHours: 12, averageRating: 4.5, completionRate: 75,
    });
  });

  it('uses a zero completion rate when no sessions exist', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 13, rating_avg: null }]]);
    mocks.query.mockResolvedValueOnce([[{ total_sessions: '0', total_players: '0', total_hours: null, completed_sessions: '0' }]]);
    const reply = res();
    await getCoachStatisticsHandler(req(), reply);
    expect(reply.out.sent).toEqual({
      totalSessions: 0, totalPlayers: 0, totalHours: 0, averageRating: 0, completionRate: 0,
    });
  });
});
