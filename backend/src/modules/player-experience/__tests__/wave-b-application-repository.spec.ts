import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 5 — player-experience application SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live
 * environment is accessed. These specs pin the SQL/bind contracts of the
 * named business-data repositories and the business rules retained by the
 * application service.
 */
vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'courtzon2026';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
  process.env.SESSION_SECRET = 'test-session-secret-at-least-32-chars';
});

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import { playerService } from '../application/player.service.js';
import { playerPresentationRepository } from '../infrastructure/repositories/player-presentation.repository.js';

function rows(row: any): any {
  return [[row], []];
}
function empty(): any {
  return [[], []];
}
function calls(mock: ReturnType<typeof vi.fn>): Array<{ sql: string; params: any[] }> {
  return mock.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] ?? [] }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.execute.mockResolvedValue(empty());
  mocks.query.mockResolvedValue(empty());
});

describe('Wave B — application service owns no data access', () => {
  it('player.service.ts contains no pool calls, SQL literals or getPool import', () => {
    const source = readFileSync(
      new URL('../application/player.service.ts', import.meta.url), 'utf8',
    );
    expect(source).not.toContain('getPool(');
    expect(source).not.toMatch(/\bpool\s*\.\s*(?:execute|query)\s*(?:<[^<>()]*>)?\s*\(/);
    for (const sql of ['SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ']) {
      expect(source).not.toContain(sql);
    }
  });

  it('named repositories own the extracted SQL', () => {
    const repo = (name: string) => readFileSync(
      new URL(`../infrastructure/repositories/${name}`, import.meta.url), 'utf8',
    );
    expect(repo('player-nav.repository.ts')).toContain('loadNavCounters');
    expect(repo('player-dashboard.repository.ts')).toContain('loadDashboardRows');
    expect(repo('player-statistics.repository.ts')).toContain('loadStatisticsCounters');
    expect(repo('player-profile-data.repository.ts')).toContain('findActivePlayerRow');
    expect(repo('player-search.repository.ts')).toContain('findActivePlayers');
    expect(repo('player-favorites.repository.ts')).toContain('followClub');
    expect(repo('player-devices.repository.ts')).toContain('deleteOwnedDevice');
    expect(repo('player-achievements.repository.ts')).toContain('findVisibleAchievements');
  });
});

describe('Wave B — dashboard, nav summary and statistics business rules', () => {
  it('composes the dashboard from eight fixed counters and maps activity rows', async () => {
    const timestamp = '2026-11-26T10:00:00.000Z';
    mocks.execute
      .mockResolvedValueOnce(rows({ balance: '12.5' }))
      .mockResolvedValueOnce(rows({ cnt: 3 }))
      .mockResolvedValueOnce(rows({ cnt: 2 }))
      .mockResolvedValueOnce(rows({ cnt: 1 }))
      .mockResolvedValueOnce(rows({ cnt: 4 }))
      .mockResolvedValueOnce(rows({ cnt: 5 }))
      .mockResolvedValueOnce(rows({ cnt: 6 }))
      .mockResolvedValueOnce(rows({
        type: 'booking', title: 'Upcoming Booking', description: null,
        timestamp, status: 'confirmed', reference_id: '7', reference_type: 'booking',
      }));

    const result = await playerService.getDashboard(42);

    expect(mocks.execute).toHaveBeenCalledTimes(8);
    const c = calls(mocks.execute);
    expect(c[0]).toEqual({ sql: expect.stringContaining('FROM user_wallets'), params: [42] });
    expect(c[1].params).toEqual([42]);
    expect(c[2].params).toEqual([42]);
    expect(c[3].params).toEqual([42, 42]);
    expect(c[4].params).toEqual([42]);
    expect(c[5].params).toEqual([42]);
    expect(c[6].params).toEqual([42]);
    expect(c[7].params).toEqual([42, 42, 42]);
    expect(c[7].sql).toContain('ORDER BY timestamp ASC LIMIT 10');
    expect(result).toEqual({
      wallet_balance: 12.5,
      unread_notifications: 3,
      upcoming_bookings: 2,
      upcoming_matches: 1,
      active_academy_enrollments: 4,
      active_tournament_registrations: 5,
      active_league_teams: 6,
      recent_activity: [{
        type: 'booking', title: 'Upcoming Booking', description: undefined,
        timestamp, status: 'confirmed', reference_id: 7, reference_type: 'booking',
      }],
    });
  });

  it('returns zeroed dashboard counters and an empty activity list for empty rows', async () => {
    const result = await playerService.getDashboard(42);
    expect(result).toEqual({
      wallet_balance: 0,
      unread_notifications: 0,
      upcoming_bookings: 0,
      upcoming_matches: 0,
      active_academy_enrollments: 0,
      active_tournament_registrations: 0,
      active_league_teams: 0,
      recent_activity: [],
    });
  });

  it('runs exactly six scoped nav counters and coerces numeric counts', async () => {
    mocks.execute
      .mockResolvedValueOnce(rows({ cnt: 3 }))
      .mockResolvedValueOnce(rows({ cnt: 1 }))
      .mockResolvedValueOnce(rows({ cnt: '0' }))
      .mockResolvedValueOnce(rows({ cnt: 2 }))
      .mockResolvedValueOnce(rows({ cnt: 5 }))
      .mockResolvedValueOnce(rows({ cnt: '1' }));

    const summary = await playerService.getNavSummary(42);

    expect(mocks.execute).toHaveBeenCalledTimes(6);
    expect(summary).toEqual({
      bookings: 3, matches: 1, tournaments: 0, academies: 2, chat: 5, marketplace: 1,
    });
    expect(calls(mocks.execute).every(({ params }) => params.includes(42))).toBe(true);
    const invitations = calls(mocks.execute).find(({ sql }) => sql.includes('FROM invitations'))!;
    expect(invitations.params).toEqual([42]);
    expect(invitations.sql).toContain("m.status IN ('open', 'full')");
    expect(invitations.sql).toContain('NOT EXISTS');
  });

  it('keeps the live-match invitation filter and passes the acting user id only', async () => {
    await playerService.getNavSummary(7);
    const invitations = calls(mocks.execute).find(({ sql }) => sql.includes('FROM invitations'))!;
    expect(invitations.sql).toContain('JOIN matches');
    expect(invitations.sql).toContain('match_participants');
    expect(invitations.params).toEqual([7]);
  });

  it('aggregates statistics in the original order with the fixed zero achievement count', async () => {
    mocks.execute
      .mockResolvedValueOnce(rows({ cnt: 9 }))
      .mockResolvedValueOnce(rows({ cnt: 8 }))
      .mockResolvedValueOnce(rows({ cnt: 7 }))
      .mockResolvedValueOnce(rows({ cnt: 6 }))
      .mockResolvedValueOnce(rows({ cnt: 5 }))
      .mockResolvedValueOnce(rows({ cnt: 4 }))
      .mockResolvedValueOnce(rows({ balance: 25 }));

    const result = await playerService.getStatistics(42);

    expect(mocks.execute).toHaveBeenCalledTimes(7);
    expect(calls(mocks.execute).map(({ params }) => params)).toEqual([
      [42], [42, 42], [42], [42], [42], [42], [42],
    ]);
    expect(result).toEqual({
      total_bookings: 9,
      total_matches_played: 8,
      total_academy_sessions: 7,
      total_tournaments_joined: 6,
      total_achievements: 0,
      total_followers: 5,
      total_following: 4,
      wallet_balance: 25,
    });
  });

  it('propagates a repository read failure unchanged', async () => {
    const error = new Error('dashboard read failed');
    mocks.execute.mockRejectedValueOnce(error);
    await expect(playerService.getDashboard(42)).rejects.toBe(error);
  });
});

describe('Wave B — profile rules, search scoping and fallbacks', () => {
  it('builds the QR profile from the user row and three counters', async () => {
    mocks.execute
      .mockResolvedValueOnce(rows({
        id: 42, full_name: 'Player', avatar_url: null, created_at: '2026-01-01', is_public: 1,
      }))
      .mockResolvedValueOnce(rows({ cnt: 10 }))
      .mockResolvedValueOnce(rows({ cnt: 2 }))
      .mockResolvedValueOnce(rows({ cnt: 3 }));

    const result = await playerService.getQRProfile(42);

    expect(mocks.execute).toHaveBeenCalledTimes(4);
    expect(result).toEqual({
      id: 42,
      full_name: 'Player',
      avatar_url: undefined,
      player_since: '2026-01-01',
      stats: [
        { label: 'Bookings', value: 10 },
        { label: 'Matches Played', value: 2 },
        { label: 'Followers', value: 3 },
      ],
    });
  });

  it('throws the original not-found error for an absent QR user before the counters run', async () => {
    await expect(playerService.getQRProfile(999)).rejects.toThrow('User not found');
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(calls(mocks.execute)[0]).toEqual({
      sql: expect.stringContaining('FROM users WHERE id = ?'), params: [999],
    });
  });

  it('reads a public active player with viewer-first bind order and boolean coercion', async () => {
    mocks.execute.mockResolvedValueOnce(rows({
      id: 9, full_name: 'Other', email: 'o@example.com', avatar_url: null,
      gender: 'female', is_public: 1, is_following: 1, created_at: '2025-05-01',
    }));

    const result = await playerService.getPlayerProfile(9, 42);

    expect(calls(mocks.execute)[0].params).toEqual([42, 9]);
    expect(result).toEqual({
      id: 9, full_name: 'Other', email: 'o@example.com', avatar_url: undefined,
      gender: 'female', is_public: true, is_following: true, member_since: '2025-05-01',
    });
  });

  it('defaults an anonymous viewer to 0 and throws Player not found for an absent row', async () => {
    await expect(playerService.getPlayerProfile(9)).rejects.toThrow('Player not found');
    expect(calls(mocks.execute)[0].params).toEqual([0, 9]);
  });

  it('keeps search pagination computation, viewer scope and row mapping', async () => {
    mocks.execute.mockResolvedValueOnce(rows({ total: '1' }));
    mocks.query.mockResolvedValueOnce(rows({
      id: 9, full_name: 'Ali', email: null, avatar_url: null, is_public: 1, is_following: null,
    }));

    const result = await playerService.searchPlayers('Ali', 3, 10, 42);

    expect(calls(mocks.execute)[0]).toEqual({
      sql: expect.stringContaining("account_status = 'active'"), params: ['%Ali%'],
    });
    expect(calls(mocks.query)[0].params).toEqual([42, '%Ali%', 10, 20]);
    expect(calls(mocks.query)[0].sql).toContain('ORDER BY u.full_name ASC');
    expect(result).toEqual({
      total: '1',
      data: [{
        id: 9, full_name: 'Ali', email: undefined, avatar_url: undefined,
        is_public: true, is_following: false,
      }],
    });
  });

  it('falls back to the fixed achievement catalogue only when no unlocked rows exist', async () => {
    const fallback = await playerService.getAchievements(42);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(calls(mocks.execute)[0].params).toEqual([42]);
    expect(fallback.map((a) => a.key)).toEqual([
      'first_booking', 'five_bookings', 'first_match', 'tournament_participant', 'academy_graduate',
    ]);

    mocks.execute.mockReset();
    mocks.execute.mockResolvedValueOnce(rows({
      id: 11, key: 'first_booking', title: 'First Booking', description: null,
      icon_url: null, unlocked_at: '2026-01-02', progress: '3', max_progress: '5',
    }));
    const mapped = await playerService.getAchievements(42);
    expect(mapped).toEqual([{
      id: 11, key: 'first_booking', title: 'First Booking', description: undefined,
      icon_url: undefined, unlocked_at: '2026-01-02', progress: 3, max_progress: 5,
    }]);
  });
});

describe('Wave B — favorites and device ownership', () => {
  it('keeps followed-club mapping and follow/unfollow bind order', async () => {
    mocks.execute
      .mockResolvedValueOnce(rows({
        id: 5, name: 'Club', image_url: null, description: null, created_at: '2026-01-01',
      }))
      .mockResolvedValueOnce(empty())
      .mockResolvedValueOnce(empty());

    const clubs = await playerService.getFavoriteClubs(42);
    await playerService.addFavoriteClub(42, 5);
    await playerService.removeFavoriteClub(42, 5);

    expect(clubs).toEqual([{
      id: 5, type: 'club', name: 'Club', image_url: undefined,
      description: undefined, created_at: '2026-01-01',
    }]);
    const c = calls(mocks.execute);
    expect(c[0].params).toEqual([42]);
    expect(c[1].sql).toContain('INSERT IGNORE INTO user_follows');
    expect(c[1].params).toEqual([42, 5]);
    expect(c[2].sql).toContain('DELETE FROM user_follows');
    expect(c[2].params).toEqual([42, 5]);
  });

  it('keeps followed-coach mapping and coach unfollow scoped to the acting user', async () => {
    mocks.execute
      .mockResolvedValueOnce(rows({
        id: 8, name: 'Coach', image_url: null, created_at: '2026-02-01',
      }))
      .mockResolvedValueOnce(empty());

    const coaches = await playerService.getFavoriteCoaches(42);
    await playerService.removeFavoriteCoach(42, 8);

    expect(coaches).toEqual([{
      id: 8, type: 'coach', name: 'Coach', image_url: undefined, created_at: '2026-02-01',
    }]);
    expect(calls(mocks.execute)[1].params).toEqual([42, 8]);
  });

  it('maps devices and retains the ownership error when no row was deleted', async () => {
    mocks.execute.mockResolvedValueOnce(rows({
      id: 3, device_name: null, device_type: 'mobile', os: null, browser: 'Chrome',
      last_active_at: '2026-03-01', created_at: '2026-02-01',
    }));
    const devices = await playerService.getDevices(42);
    expect(devices).toEqual([{
      id: 3, device_name: undefined, device_type: 'mobile', os: undefined,
      browser: 'Chrome', last_active_at: '2026-03-01', created_at: '2026-02-01',
    }]);

    mocks.execute.mockResolvedValueOnce([{ affectedRows: 0 }, []]);
    await expect(playerService.removeDevice(42, 3)).rejects.toThrow(
      'Device not found or does not belong to you',
    );
    expect(calls(mocks.execute)[1].params).toEqual([3, 42]);

    mocks.execute.mockResolvedValueOnce([{ affectedRows: 1 }, []]);
    await expect(playerService.removeDevice(42, 3)).resolves.toBeUndefined();
  });
});

describe('Wave B — rank history and tournament visibility (presentation repo)', () => {
  it('runs both rank-history reads with the original JSON binding and returns rows', async () => {
    const tournamentRows = [{ id: 5, rank_position: 2 }];
    const leagueRows = [{ id: 8, division_name: 'A' }];
    mocks.query
      .mockResolvedValueOnce([tournamentRows, []])
      .mockResolvedValueOnce([leagueRows, []]);

    const result = await playerPresentationRepository.findRankHistory(42);

    expect(mocks.query).toHaveBeenCalledTimes(2);
    const c = calls(mocks.query);
    expect(c[0].params).toEqual([42]);
    expect(c[1].params).toEqual([42, '42']);
    expect(c[0].sql).toContain('ts.rank_position IS NOT NULL');
    expect(c[0].sql).toContain('ORDER BY t.start_date DESC');
    expect(c[1].sql).toContain("JSON_CONTAINS(lt.player_ids, CAST(? AS JSON), '$')");
    expect(result).toEqual({ tournamentRows, leagueRows });
  });

  it('returns empty standings arrays and propagates rank-history query errors', async () => {
    await expect(playerPresentationRepository.findRankHistory(42)).resolves.toEqual({
      tournamentRows: [], leagueRows: [],
    });

    const error = new Error('rank history failed');
    mocks.query.mockReset();
    mocks.query.mockRejectedValueOnce(error);
    await expect(playerPresentationRepository.findRankHistory(42)).rejects.toBe(error);
  });

  it('loads only the acting player\'s tournament registrations with the derived draw lock', async () => {
    const tournamentRows = [{ id: 3, drawLocked: 1 }];
    mocks.query.mockResolvedValueOnce([tournamentRows, []]);

    const result = await playerPresentationRepository.findMyTournaments(42);

    const c = calls(mocks.query);
    expect(c).toHaveLength(1);
    expect(c[0].params).toEqual([42]);
    expect(c[0].sql).toContain("(td.status = 'locked') AS drawLocked");
    expect(c[0].sql).toContain('WHERE tr.player_id = ?');
    expect(c[0].sql).toContain('ORDER BY tr.registered_at DESC');
    expect(result).toEqual(tournamentRows);
  });
});
