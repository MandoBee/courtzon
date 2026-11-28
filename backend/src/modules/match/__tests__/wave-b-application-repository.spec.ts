import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 4 — application SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live
 * environment is accessed. These specs pin the SQL/parameter contracts of the
 * named business-data repositories that replaced direct application SQL.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  beginTransaction: vi.fn(async () => undefined),
  commit: vi.fn(async () => undefined),
  rollback: vi.fn(async () => undefined),
  release: vi.fn(),
  connExecute: vi.fn(),
  publisher: { publish: vi.fn(async () => undefined) },
  matchRepository: { findById: vi.fn() },
  emit: vi.fn(),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3001';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: mocks.execute,
    getConnection: mocks.getConnection,
  }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../application/events/match-event-publisher.js', () => ({
  matchEventPublisher: mocks.publisher,
}));
vi.mock('../infrastructure/repositories/match.repository.js', () => ({
  matchRepository: mocks.matchRepository,
}));

import { AppError } from '../../../shared/errors/app-error.js';
import { Match } from '../domain/match.entity.js';
import { MatchCriteria } from '../domain/match-criteria.vo.js';
import { joinRequestRepository } from '../infrastructure/repositories/join-request.repository.js';
import { joinRequestService } from '../application/services/join-request.service.js';
import { waitingListRepository } from '../infrastructure/repositories/waiting-list.repository.js';
import { waitingListService } from '../application/services/waiting-list.service.js';
import { eligibilityService } from '../application/services/eligibility.service.js';
import { deadlineService } from '../application/services/deadline.service.js';
import { participantService } from '../application/services/participant.service.js';
import { invitationService } from '../application/services/invitation.service.js';
import { matchmakingService } from '../application/services/matchmaking.service.js';

const conn = {
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
  execute: mocks.connExecute,
};

let poolQueue: Array<() => unknown> = [];
let connQueue: Array<() => unknown> = [];

function respond(execute: ReturnType<typeof vi.fn>, getQueue: () => Array<() => unknown>) {
  execute.mockImplementation(async () => {
    const next = getQueue().shift();
    return [next ? next() : []];
  });
}

function openMatch(status = 'open'): Match {
  return new Match({
    id: 1, type: 'public', status: status as any, bookingId: 50, sportId: 22,
    formatId: null, formatSnapshot: null,
    version: 1, createdAt: new Date(), updatedAt: new Date(),
  });
}

function sqlCalls(execute: ReturnType<typeof vi.fn>): Array<{ sql: string; params: unknown[] | undefined }> {
  return execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] }));
}

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  connQueue = [];
  respond(mocks.execute, () => poolQueue);
  respond(mocks.connExecute, () => connQueue);
  mocks.getConnection.mockResolvedValue(conn);
  mocks.matchRepository.findById.mockResolvedValue(openMatch());
  mocks.publisher.publish.mockResolvedValue(undefined);
});

describe('Wave B — join-request repository owns approval/withdraw SQL', () => {
  it('approves with host-inclusive capacity and exact bind order', async () => {
    const match = new Match({
      id: 1, type: 'public', status: 'open', bookingId: 50, sportId: 22,
      formatId: 1,
      formatSnapshot: { formatId: 1, formatType: 'doubles', playersPerSide: 2, name: 'Padel' },
      version: 1, createdAt: new Date(), updatedAt: new Date(),
    });
    mocks.matchRepository.findById.mockResolvedValue(match);
    poolQueue = [
      () => [{ match_id: 1, user_id: 100, status: 'submitted', requested_side: 'away' }],
      () => [{ max_players: 2 }],
      () => [{ cnt: 1 }],
      () => [],
      () => [],
      () => ({ affectedRows: 1 }),
      () => [{ cnt: 2 }],
      () => [],
    ];

    await joinRequestService.approve(7, 55, 1);

    const calls = sqlCalls(mocks.execute);
    expect(calls[0].sql).toContain('SELECT match_id, user_id, status, requested_side FROM join_requests WHERE id = ?');
    expect(calls[0].params).toEqual([7]);
    expect(calls.find((c) => c.sql.includes("status = 'approved'"))?.params).toEqual([55, 7]);
    const insert = calls.find((c) => c.sql.includes('INSERT INTO match_participants'));
    expect(insert?.params).toEqual([1, 100, 'away', 1]);
    expect(calls.find((c) => c.sql.includes("status = 'full'"))?.params).toEqual([1]);
    expect(mocks.publisher.publish.mock.calls.map((call: any[]) => call[0].type)).toEqual([
      'invitation:expired', 'join_request:approved', 'participant:added', 'match:updated',
    ]);
  });

  it('withdraws only the actor\'s submitted request and emits one event', async () => {
    poolQueue = [
      () => [{ match_id: 1, user_id: 100, status: 'submitted' }],
      () => [],
    ];

    await joinRequestService.withdraw(7, 100);

    const calls = sqlCalls(mocks.execute);
    expect(calls[0].params).toEqual([7]);
    expect(calls[1].sql).toContain("status = 'withdrawn'");
    expect(calls[1].params).toEqual([7]);
    expect(mocks.publisher.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publisher.publish.mock.calls[0][0]).toMatchObject({ type: 'join_request:withdrawn' });
  });

  it('propagates a repository error unchanged instead of swallowing it', async () => {
    const dbError = new Error('join_requests unavailable');
    poolQueue = [() => { throw dbError; }];

    await expect(joinRequestRepository.findForResponse(7)).rejects.toBe(dbError);
  });
});

describe('Wave B — waiting-list promotion repository', () => {
  it('promotes the first waiting player into a new join request', async () => {
    poolQueue = [
      () => [{ user_id: 200 }],
      () => [],
      () => [{ id: 5 }],
      () => [],
    ];
    connQueue = [
      () => [{ auto_accept: 0, max_players: 4, creator_id: 9 }],
      () => ({ insertId: 91 }),
    ];

    const promoted = await waitingListService.promoteNext(1);

    expect(promoted).toBe(true);
    const poolCalls = sqlCalls(mocks.execute);
    expect(poolCalls[0].sql).toContain('ORDER BY position ASC LIMIT 1');
    expect(poolCalls[0].params).toEqual([1]);
    expect(poolCalls.some((c) => c.sql.includes('DELETE FROM waiting_list') && c.params?.[1] === 200)).toBe(true);
    expect(poolCalls.some((c) => c.sql.includes('UPDATE waiting_list SET position = ?'))).toBe(true);
    const connCalls = sqlCalls(mocks.connExecute);
    expect(connCalls.some((c) => c.sql.includes('INSERT INTO join_requests'))).toBe(true);
    expect(mocks.publisher.publish.mock.calls.map((call: any[]) => call[0].type)).toContain('waiting_list:promoted');
  });

  it('returns false without writes when no one is waiting', async () => {
    poolQueue = [() => []];

    await expect(waitingListService.promoteNext(1)).resolves.toBe(false);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.getConnection).not.toHaveBeenCalled();
    expect(mocks.publisher.publish).not.toHaveBeenCalled();
  });

  it('scopes an entry lookup to both match and user', async () => {
    poolQueue = [() => []];

    await waitingListRepository.findEntry(12, 34);

    expect(sqlCalls(mocks.execute)[0]).toMatchObject({
      sql: 'SELECT id FROM waiting_list WHERE match_id = ? AND user_id = ?',
      params: [12, 34],
    });
  });
});

describe('Wave B — eligibility repository keeps dynamic criteria SQL', () => {
  it('builds the candidate query with stable placeholders and bind order', async () => {
    poolQueue = [() => [{ id: 3 }, { id: 4 }]];
    const criteria = new MatchCriteria({ minAge: 18, maxAge: 30, targetGender: 'female', targetLevelId: 7 });

    const ids = await eligibilityService.findEligiblePlayerIds(criteria, 22, 1);

    expect(ids).toEqual([3, 4]);
    const call = sqlCalls(mocks.execute)[0];
    expect(call.sql).toContain('TIMESTAMPDIFF(YEAR, u.birth_date, CURDATE()) >= ?');
    expect(call.sql).toContain("u.gender = ?");
    expect(call.sql).toContain('pp.main_level_id = ?');
    expect(call.sql).toContain('player_sport_interests');
    expect(call.params).toEqual([1, 18, 30, 'female', 7, 22, 22]);
  });

  it('binds the single-player eligibility check in the original order', async () => {
    poolQueue = [() => [{ id: 5 }]];
    const criteria = new MatchCriteria({ minAge: 21, maxAge: null, targetGender: 'any', targetLevelId: null });

    await expect(eligibilityService.isEligible(5, criteria, 22, 4)).resolves.toBe(true);
    expect(sqlCalls(mocks.execute)[0].params).toEqual([5, 21, 21, null, null, 'any', 'any', null, null, 22, 22]);
  });
});

describe('Wave B — deadline repository and transaction lifecycle', () => {
  it('closes an expired match and commits in the original order', async () => {
    poolQueue = [() => [{ id: 11 }]];
    connQueue = [
      () => [],
      () => ({ affectedRows: 0 }),
      () => [],
    ];
    mocks.matchRepository.findById.mockResolvedValue(openMatch('open'));

    const closed = await deadlineService.closeExpiredMatches();

    expect(closed).toBe(1);
    expect(sqlCalls(mocks.execute)[0].sql).toContain('pmd.deadline < NOW()');
    expect(sqlCalls(mocks.connExecute)[0].sql).toContain("UPDATE matches SET status = 'closed'");
    expect(mocks.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.beginTransaction.mock.invocationCallOrder[0]).toBeLessThan(mocks.commit.mock.invocationCallOrder[0]);
    expect(mocks.commit.mock.invocationCallOrder[0]).toBeLessThan(mocks.release.mock.invocationCallOrder[0]);
  });

  it('rolls back and releases the connection when a transactional write fails', async () => {
    poolQueue = [() => [{ id: 12 }]];
    connQueue = [() => { throw new Error('deadlock'); }];
    mocks.matchRepository.findById.mockResolvedValue(openMatch('open'));

    const closed = await deadlineService.closeExpiredMatches();

    expect(closed).toBe(0);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });
});

describe('Wave B — participant repository limits and errors', () => {
  it('reads the host-inclusive participant count through the repository', async () => {
    poolQueue = [() => [{ cnt: 4 }]];

    await expect(participantService.countByMatchId(1)).resolves.toBe(4);
    expect(sqlCalls(mocks.execute)[0]).toEqual({
      sql: 'SELECT COUNT(*) as cnt FROM match_participants WHERE match_id = ?',
      params: [1],
    });
  });

  it('rejects host removal before issuing a delete', async () => {
    poolQueue = [() => [{ role: 'host' }]];

    await expect(participantService.remove(1, 9)).rejects.toMatchObject({ errorCode: 'HOST_CANNOT_LEAVE' });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('propagates a pool failure from the count query', async () => {
    const dbError = new Error('pool unavailable');
    mocks.execute.mockRejectedValueOnce(dbError);

    await expect(participantService.countByMatchId(1)).rejects.toBe(dbError);
  });
});

describe('Wave B — invitation repository state machine', () => {
  it('inserts a sent invitation and publishes with the same executor', async () => {
    poolQueue = [() => ({ insertId: 12 })];

    const invitation = await invitationService.send(1, 100, null);

    expect(invitation.id).toBe(12);
    expect(sqlCalls(mocks.execute)[0].sql).toContain('INSERT INTO invitations');
    expect(sqlCalls(mocks.execute)[0].params).toEqual([1, 100, null]);
    expect(mocks.publisher.publish.mock.calls[0][0]).toMatchObject({ type: 'invitation:sent' });
    expect(mocks.publisher.publish.mock.calls[0][1]).toEqual({ executor: undefined });
  });

  it('expires invitations once and publishes exactly one event per expired user', async () => {
    poolQueue = [
      () => ({ affectedRows: 1 }),
      () => [{ user_id: 100 }, { user_id: 200 }],
    ];

    await invitationService.expireByMatchId(1);

    const calls = sqlCalls(mocks.execute);
    expect(calls[0].sql).toContain("status IN ('sent', 'read')");
    expect(calls[1].sql).toContain("status = 'expired'");
    expect(mocks.publisher.publish).toHaveBeenCalledTimes(2);
    expect(mocks.publisher.publish.mock.calls.map((call: any[]) => call[0].payload.userId)).toEqual([100, 200]);
  });

  it('declines only a sent/read invitation', async () => {
    poolQueue = [
      () => [{ match_id: 1, user_id: 100, status: 'read' }],
      () => [],
    ];

    await invitationService.decline(12);

    expect(sqlCalls(mocks.execute)[1].sql).toContain("UPDATE invitations SET status = 'declined'");
    expect(mocks.publisher.publish.mock.calls[0][0]).toMatchObject({ type: 'invitation:declined' });
  });
});

describe('Wave B — matchmaking repository criteria read', () => {
  it('reads the public-match criteria snapshot with the match id bound once', async () => {
    poolQueue = [() => [{
      creator_id: 9, min_age: 18, max_age: 30,
      target_gender: 'female', target_level_id: 7, sport_id: 22,
    }]];

    const result = await matchmakingService.getPublicMatchCriteria(1);

    expect(sqlCalls(mocks.execute)[0].params).toEqual([1]);
    expect(result).toMatchObject({ sportId: 22, creatorId: 9 });
    expect(result?.criteria).toMatchObject({ minAge: 18, maxAge: 30, targetGender: 'female', targetLevelId: 7 });
  });

  it('returns null when the public match details row is absent', async () => {
    poolQueue = [() => []];

    await expect(matchmakingService.getPublicMatchCriteria(404)).resolves.toBeNull();
  });
});

describe('Wave B — no-DB guard', () => {
  it('keeps direct SQL out of the refactored application files', () => {
    const files = [
      '../application/services/join-request.service.ts',
      '../application/services/session.service.ts',
      '../application/services/waiting-list.service.ts',
      '../application/services/participant.service.ts',
      '../application/services/deadline.service.ts',
      '../application/services/eligibility.service.ts',
      '../application/services/match.service.ts',
      '../application/services/invitation.service.ts',
      '../application/services/matchmaking.service.ts',
      '../application/events/match-event-publisher.ts',
    ];

    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).not.toMatch(/\b(?:execute|query)\s*(?:<[^>]*>)?\s*\(/);
      expect(source).not.toMatch(/\bINSERT\s+INTO\b|\bUPDATE\s+\w+\s+SET\b|\bDELETE\s+FROM\b|\bSELECT\b[\s\S]{0,40}\bFROM\b/);
    }
  });

  it('rejects a non-owner with the original error code', async () => {
    poolQueue = [() => [{ match_id: 1, user_id: 100, status: 'submitted' }]];

    const withdrawal = joinRequestService.withdraw(7, 999);
    await expect(withdrawal).rejects.toBeInstanceOf(AppError);
    await expect(withdrawal).rejects.toMatchObject({ errorCode: 'NOT_OWNER' });
  });
});
