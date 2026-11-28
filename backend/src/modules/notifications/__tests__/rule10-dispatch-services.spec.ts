import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B / Module 1 — repository extraction regression (dispatch-side services).
 * All data access runs through mocked getPool; queue, event bus and dispatcher
 * dependencies are mocked so business decisions stay inside the services.
 */
const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn() }));
const queue = vi.hoisted(() => ({ add: vi.fn(), addBulk: vi.fn(), removeJob: vi.fn() }));
const eventBus = vi.hoisted(() => ({ on: vi.fn(), emit: vi.fn() }));
const dispatch = vi.hoisted(() => ({
  dispatchToUser: vi.fn(async () => undefined),
  dispatchToAll: vi.fn(async () => undefined),
  dispatchByRole: vi.fn(async () => undefined),
  dispatchByOrg: vi.fn(async () => undefined),
  dispatchByBranch: vi.fn(async () => undefined),
  dispatchByUserIdsBulk: vi.fn(async () => undefined),
  dispatchByPermission: vi.fn(async () => undefined),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({ queueService: queue }));
vi.mock('../../../shared/event-bus/index.js', () => ({ eventBusV2: eventBus }));
vi.mock('../application/dispatcher.service.js', () => dispatch);
vi.mock('../application/tournament-notification.service.js', () => ({
  tournamentNotificationService: { handle: vi.fn(async () => undefined) },
}));

import { sendMatchInvitations } from '../application/player-matching.service.js';
import { replayEvent } from '../application/event-replay.service.js';
import { sendBroadcast } from '../application/admin-broadcast.service.js';
import { processScheduledBroadcasts } from '../application/scheduler.service.js';
import { accumulateDigest } from '../application/digest.service.js';
import { processDigest } from '../application/digest-scheduler.service.js';
import { notificationEngine } from '../application/notification-engine.js';

let responder: (sql: string, params: any[]) => any;

beforeEach(() => {
  vi.clearAllMocks();
  responder = () => [{}];
  db.execute.mockImplementation(async (sql: string, params: any[]) => responder(String(sql), params));
  db.query.mockImplementation(async (sql: string, params: any[]) => responder(String(sql), params));
  queue.add.mockResolvedValue('job-1');
  queue.addBulk.mockResolvedValue(undefined);
});

describe('Rule 10 extraction — dispatch-side services', () => {
  it('player-matching.service: finds candidates and records a match request via repository SQL', async () => {
    responder = (sql) => {
      if (sql.includes('FROM users u')) return [[{ id: 77, score: 5 }]];
      return [{}];
    };
    await sendMatchInvitations(500, 1, 2, 2, 0, 9);
    expect(dispatch.dispatchToUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 77, eventName: 'match:invitation' }));
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO player_match_requests'),
      [500, 1, 2, 2, 1, 9],
    );
  });

  it('event-replay.service: replays stored payloads and logs through repository SQL', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_replay_log') && sql.includes('event_name')) {
        return [[{ id: 1, payload: JSON.stringify({ userId: 12 }) }]];
      }
      return [{}];
    };
    const result = await replayEvent({
      eventName: 'booking:confirmed', from: new Date(0), to: new Date(1000),
    });
    expect(result).toEqual({ affected: 1 });
    expect(dispatch.dispatchToUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 12, categorySlug: 'bookings', digestable: false }));
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM notification_replay_log'),
      ['booking:confirmed', new Date(0), new Date(1000), 1000],
    );
  });

  it('admin-broadcast.service: inserts a broadcast and emits the domain event', async () => {
    responder = () => [{ insertId: 55 }];
    const id = await sendBroadcast(
      { title: 'T', body: 'B' }, { scope: 'all' }, 7,
    );
    expect(id).toBe(55);
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notification_broadcasts'),
      expect.arrayContaining(['T', 'B', 'info', 'normal', 'all', 7]),
    );
    expect(eventBus.emit).toHaveBeenCalledWith('notification:broadcast', expect.objectContaining({ broadcastId: 55 }));
  });

  it('scheduler.service: processes due broadcasts through repository-owned SQL', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_broadcasts')) {
        return [[{ id: 8, title: 'T', body: 'B', type: 'info', priority: 'normal', target_scope: 'all' }]];
      }
      return [{}];
    };
    await processScheduledBroadcasts();
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE is_active = 1 AND scheduled_at IS NOT NULL'),
    );
    expect(dispatch.dispatchToAll).toHaveBeenCalledWith(expect.objectContaining({ eventName: 'system:announcement' }));
    expect(db.execute).toHaveBeenCalledWith(
      'UPDATE notification_broadcasts SET is_active = 0 WHERE id = ?', [8],
    );
  });

  it('digest.service: accumulates into a repository-owned window', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_digest_windows')) return [[]];
      return [{}];
    };
    await expect(accumulateDigest(1, 'bookings', 'booking:confirmed')).resolves.toBe(true);
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notification_digest_windows'),
      expect.arrayContaining([1, 'bookings', 'booking:confirmed', expect.any(Date)]),
    );
  });

  it('digest-scheduler.service: reads unread users and queues digest jobs', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notifications n')) return [[{ user_id: 3, notification_count: 2 }]];
      return [{}];
    };
    await processDigest('hourly');
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('FROM notifications n'),
      expect.any(Array),
    );
    expect(queue.add).toHaveBeenCalledWith(
      'process_notification_digest',
      expect.objectContaining({ userId: 3, count: 2, windowId: 0 }),
      expect.anything(),
    );
  });

  it('notification-engine: booking handler reads booking data via the external-data repository', async () => {
    notificationEngine.start();
    const handler = eventBus.on.mock.calls.find(([event]: any[]) => event === 'booking:confirmed')?.[1];
    expect(handler).toBeDefined();
    responder = (sql) => {
      if (sql.includes('FROM bookings WHERE id = ?')) return [[{ user_id: 3, start_at_utc: '2030-01-01T00:00:00.000Z' }]];
      return [{}];
    };
    handler({ userId: 3, bookingId: 77 });
    await vi.waitFor(() => {
      expect(db.execute).toHaveBeenCalledWith(
        'SELECT user_id, start_at_utc FROM bookings WHERE id = ?', [77],
      );
    });
    expect(dispatch.dispatchToUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 3, eventName: 'booking:confirmed' }));
  });
});
