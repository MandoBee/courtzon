import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 4 — match event publication through the named audience
 * repository. SAFETY: getPool and EventBusV2 are mocked; no database, Docker,
 * migration, seed or Live environment is accessed.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  emit: vi.fn(),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3001';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, getConnection: vi.fn() }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));

import { matchEventPublisher } from '../application/events/match-event-publisher.js';
import { matchEventAudienceRepository } from '../infrastructure/repositories/match-event-audience.repository.js';

let queue: Array<() => unknown> = [];

beforeEach(() => {
  vi.clearAllMocks();
  queue = [];
  mocks.execute.mockImplementation(async () => {
    const next = queue.shift();
    return [next ? next() : []];
  });
});

function audienceRow(overrides: Record<string, unknown> = {}) {
  return {
    match_id: 1,
    booking_id: 9,
    tournament_id: 12,
    public_creator_id: 3,
    visibility: 'public',
    booking_user_id: 3,
    booking_organisation_id: 44,
    booking_branch_id: 5,
    tournament_creator_id: null,
    tournament_organisation_id: 55,
    tournament_branch_id: 7,
    ...overrides,
  };
}

describe('Wave B — event audience repository', () => {
  it('reads tenant and participant context with the match id bound once', async () => {
    queue = [
      () => [audienceRow()],
      () => [{ user_id: 100 }, { user_id: 200 }],
    ];

    const result = await matchEventAudienceRepository.load(1);

    const calls = mocks.execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] }));
    expect(calls[0].params).toEqual([1]);
    expect(calls[0].sql).toContain('LEFT JOIN tournaments t');
    expect(calls[0].sql).toContain('tournament_organisation_id');
    expect(calls[1].sql).toBe('SELECT user_id FROM match_participants WHERE match_id = ?');
    expect(result.participantRows).toHaveLength(2);
  });

  it('falls back to booking tenant columns when the tournament has none', async () => {
    queue = [
      () => [audienceRow({ tournament_organisation_id: null, tournament_branch_id: null })],
      () => [],
    ];

    const result = await matchEventAudienceRepository.load(1);

    expect((result.matchRows[0] as any).booking_organisation_id).toBe(44);
    expect((result.matchRows[0] as any).booking_branch_id).toBe(5);
  });
});

describe('Wave B — event publication', () => {
  it('isolates tenant scope while enriching participant ids in the original order', async () => {
    queue = [
      () => [audienceRow()],
      () => [{ user_id: 100 }, { user_id: 200 }],
    ];

    await matchEventPublisher.publish({
      type: 'match:updated',
      payload: { matchId: 1, timestamp: '2026-11-26T00:00:00.000Z' },
    } as any);

    expect(mocks.emit).toHaveBeenCalledTimes(1);
    const [eventName, payload] = mocks.emit.mock.calls[0];
    expect(eventName).toBe('match:updated');
    expect(payload).toMatchObject({
      matchId: 1,
      organisationId: 55,
      branchId: 7,
      bookingId: 9,
      tournamentId: 12,
      visibility: 'public',
      creatorId: 3,
      participantUserIds: [100, 200],
    });
  });

  it('never swallows the domain event when the audience read fails', async () => {
    mocks.execute.mockRejectedValueOnce(new Error('audience read failed'));

    await expect(matchEventPublisher.publish({
      type: 'match:updated',
      payload: { matchId: 1, timestamp: '2026-11-26T00:00:00.000Z' },
    } as any)).resolves.toBeUndefined();

    expect(mocks.emit).toHaveBeenCalledTimes(1);
    expect(mocks.emit.mock.calls[0][1]).toMatchObject({ matchId: 1 });
  });

  it('uses the provided executor for the audience read and transaction binding', async () => {
    const executor = {
      execute: vi.fn(async (sql: string) => {
        if (sql.includes('FROM matches m')) return [[audienceRow()]];
        return [[{ user_id: 700 }]];
      }),
      beginTransaction: vi.fn(),
    };
    mocks.execute.mockImplementation(() => { throw new Error('pool must not be used'); });

    await matchEventPublisher.publish({
      type: 'match:updated',
      payload: { matchId: 1, timestamp: '2026-11-26T00:00:00.000Z' },
    } as any, { executor: executor as any });

    expect(executor.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.emit.mock.calls[0][3]).toBe(executor);
  });
});
