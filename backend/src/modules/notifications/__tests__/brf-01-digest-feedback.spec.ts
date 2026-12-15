import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * BRF-01 — self-feeding hourly/daily/weekly digest loop regression coverage.
 *
 * The digest eligibility query must exclude prior `system:digest` rows (while
 * keeping NULL/other event types and per-user scoping), and repeated/concurrent
 * digest work must use deterministic queue/notification idempotency keys.
 */

const pool = vi.hoisted(() => ({ execute: vi.fn() }));
const queueAdd = vi.hoisted(() => vi.fn());

vi.mock('../../../database/mysql.js', () => ({ getPool: () => pool }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({ queueService: { add: queueAdd } }));

import { DigestRepository, digestRepository } from '../infrastructure/repositories/digest.repository.js';
import { digestPeriodKey, processDigest } from '../application/digest-scheduler.service.js';
import { processDueDigests } from '../application/digest.service.js';

type NotificationFixture = {
  user_id: number;
  event_name: string | null;
  category_slug: string | null;
  created_at: string;
  is_read: number;
};

let notifications: NotificationFixture[] = [];

function mockUnreadQuery() {
  pool.execute.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM notifications n')) {
      const since = String(params?.[0] ?? '');
      const excludesDigest = /n\.event_name IS NULL OR n\.event_name <> 'system:digest'/.test(sql);
      const groups = new Map<number, { count: number; categories: Set<string> }>();
      for (const n of notifications) {
        if (n.created_at < since || n.is_read !== 0) continue;
        if (excludesDigest && n.event_name === 'system:digest') continue;
        const group = groups.get(n.user_id) ?? { count: 0, categories: new Set<string>() };
        group.count += 1;
        if (n.category_slug) group.categories.add(n.category_slug);
        groups.set(n.user_id, group);
      }
      return [[...groups.entries()].map(([user_id, group]) => ({
        user_id,
        notification_count: group.count,
        categories: [...group.categories].join(',') || null,
      }))];
    }
    return [[]];
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'));
  queueAdd.mockReset();
  queueAdd.mockImplementation(async (_type: string, _payload: unknown, opts?: { jobId?: string }) => opts?.jobId ?? 'job-1');
  notifications = [];
  mockUnreadQuery();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BRF-01 — digest eligibility query excludes system:digest notifications', () => {
  it('filters system:digest while preserving NULL/other events and per-user grouping', async () => {
    pool.execute.mockResolvedValueOnce([[{ user_id: 2, notification_count: 1, categories: 'bookings' }]]);
    const repository = new DigestRepository();

    await expect(repository.listUnreadDigestUsers('2026-12-15 09:00:00')).resolves.toEqual([
      { user_id: 2, notification_count: 1, categories: 'bookings' },
    ]);

    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("n.event_name IS NULL OR n.event_name <> 'system:digest'");
    expect(sql).toContain('WHERE n.created_at >= ? AND n.is_read = 0');
    expect(sql).toContain('GROUP BY n.user_id');
    expect(sql).toContain('LIMIT 500');
    expect(params).toEqual(['2026-12-15 09:00:00']);
  });

  it('does not select users with only digest unread rows; legitimate/mixed/null-event rules are preserved', async () => {
    notifications = [
      // only a self-generated digest row -> must not be eligible
      { user_id: 1, event_name: 'system:digest', category_slug: 'system', created_at: '2026-12-15 09:30:00', is_read: 0 },
      // legitimate unread business notification -> eligible
      { user_id: 2, event_name: 'booking:confirmed', category_slug: 'bookings', created_at: '2026-12-15 09:30:00', is_read: 0 },
      // mixed: digest must not contribute to the count or selection
      { user_id: 3, event_name: 'system:digest', category_slug: 'system', created_at: '2026-12-15 09:30:00', is_read: 0 },
      { user_id: 3, event_name: 'invitation:sent', category_slug: 'invitations', created_at: '2026-12-15 09:35:00', is_read: 0 },
      { user_id: 3, event_name: 'user:registered', category_slug: 'system', created_at: '2026-12-15 09:40:00', is_read: 0 },
      // NULL event_name is a legitimate notification and must remain eligible
      { user_id: 4, event_name: null, category_slug: 'system', created_at: '2026-12-15 09:45:00', is_read: 0 },
      // read digest is ignored by existing is_read=0 rule
      { user_id: 5, event_name: 'system:digest', category_slug: 'system', created_at: '2026-12-15 09:30:00', is_read: 1 },
      // legitimate unread outside the hourly window is ignored by existing lookback rule
      { user_id: 6, event_name: 'booking:confirmed', category_slug: 'bookings', created_at: '2026-12-15 08:30:00', is_read: 0 },
    ];

    await processDigest('hourly');

    const jobs = queueAdd.mock.calls.map(([, payload, opts]: [string, any, any]) => ({
      userId: payload.userId,
      count: payload.count,
      key: payload.idempotencyKey,
      jobId: opts?.jobId,
      attempts: opts?.attempts,
    }));
    expect(jobs.map((j: any) => j.userId)).toEqual([2, 3, 4]);
    expect(jobs.find((j: any) => j.userId === 2)?.count).toBe(1);
    expect(jobs.find((j: any) => j.userId === 3)?.count).toBe(2);
    expect(jobs.find((j: any) => j.userId === 4)?.count).toBe(1);
    for (const job of jobs) {
      expect(job.jobId).toBe(job.key);
      expect(job.attempts).toBe(3);
      expect(job.key).toBe(`digest-hourly-2026-12-15T10-${job.userId}`);
    }
    expect(jobs.some((j: any) => [1, 5, 6].includes(j.userId))).toBe(false);
  });

  it('creating a digest does not make that recipient eligible again; new legitimate unread remains eligible', async () => {
    notifications = [
      { user_id: 2, event_name: 'booking:confirmed', category_slug: 'bookings', created_at: '2026-12-15 09:30:00', is_read: 0 },
    ];

    await processDigest('hourly');
    expect(queueAdd).toHaveBeenCalledTimes(1);
    const firstKey = queueAdd.mock.calls[0][1].idempotencyKey;
    expect(firstKey).toBe('digest-hourly-2026-12-15T10-2');

    // Worker creates the unread digest notification for user 2.
    notifications.push({
      user_id: 2, event_name: 'system:digest', category_slug: 'system',
      created_at: '2026-12-15 10:00:00', is_read: 0,
    });
    queueAdd.mockClear();

    // Next hourly runs see the old legitimate notification outside lookback + digest excluded.
    vi.setSystemTime(new Date('2026-12-15T11:00:00.000Z'));
    await processDigest('hourly');
    expect(queueAdd).not.toHaveBeenCalled();

    vi.setSystemTime(new Date('2026-12-15T12:00:00.000Z'));
    await processDigest('hourly');
    expect(queueAdd).not.toHaveBeenCalled();

    // A genuinely new unread notification after the digest restores eligibility; digest count excluded.
    notifications.push({
      user_id: 2, event_name: 'payment:completed', category_slug: 'payments',
      created_at: '2026-12-15 11:30:00', is_read: 0,
    });
    notifications.push({
      user_id: 2, event_name: 'system:digest', category_slug: 'system',
      created_at: '2026-12-15 12:00:00', is_read: 0,
    });
    await processDigest('hourly');
    expect(queueAdd).toHaveBeenCalledTimes(1);
    expect(queueAdd.mock.calls[0][1]).toMatchObject({ userId: 2, count: 1 });
    expect(queueAdd.mock.calls[0][1].idempotencyKey).toBe('digest-hourly-2026-12-15T12-2');
  });

  it('uses deterministic job/idempotency keys for concurrent same-period runs and distinct keys per period/frequency/user', async () => {
    notifications = [
      { user_id: 2, event_name: 'booking:confirmed', category_slug: 'bookings', created_at: '2026-12-15 09:30:00', is_read: 0 },
      { user_id: 9, event_name: 'booking:confirmed', category_slug: 'bookings', created_at: '2026-12-15 09:30:00', is_read: 0 },
    ];

    await Promise.all([processDigest('hourly'), processDigest('hourly')]);
    expect(queueAdd).toHaveBeenCalledTimes(4); // two users x two overlapping scheduler invocations
    const keys = queueAdd.mock.calls.map(([, payload, opts]: [string, any, any]) => ({
      key: payload.idempotencyKey,
      jobId: opts?.jobId,
      userId: payload.userId,
    }));
    for (const item of keys) expect(item.jobId).toBe(item.key);
    // Overlapping runs for the same user/period produce the identical BullMQ jobId/idempotency key.
    const byUser = new Map<number, Set<string>>();
    for (const item of keys) {
      const set = byUser.get(item.userId) ?? new Set<string>();
      set.add(item.key);
      byUser.set(item.userId, set);
    }
    expect([...byUser.get(2)!]).toEqual(['digest-hourly-2026-12-15T10-2']);
    expect([...byUser.get(9)!]).toEqual(['digest-hourly-2026-12-15T10-9']);
    expect(byUser.get(2)!.size).toBe(1);
    expect(byUser.get(9)!.size).toBe(1);

    // Next hour gets a new key for new legitimate unread activity; daily uses a distinct frequency key.
    notifications.push({
      user_id: 2, event_name: 'booking:confirmed', category_slug: 'bookings',
      created_at: '2026-12-15 10:30:00', is_read: 0,
    });
    queueAdd.mockClear();
    vi.setSystemTime(new Date('2026-12-15T11:00:00.000Z'));
    await processDigest('hourly');
    const hour11User2 = queueAdd.mock.calls.find(([, payload]: [string, any]) => payload.userId === 2);
    expect(hour11User2?.[1].idempotencyKey).toBe('digest-hourly-2026-12-15T11-2');
    expect(hour11User2?.[2].jobId).toBe('digest-hourly-2026-12-15T11-2');

    queueAdd.mockClear();
    await processDigest('daily');
    expect(queueAdd.mock.calls.some(([, payload]: [string, any]) => payload.userId === 2 && payload.idempotencyKey === 'digest-daily-2026-12-15-2')).toBe(true);

    expect(digestPeriodKey('hourly', new Date('2026-12-15T10:00:00.000Z'))).toBe('2026-12-15T10');
    expect(digestPeriodKey('daily', new Date('2026-12-15T10:00:00.000Z'))).toBe('2026-12-15');
    expect(digestPeriodKey('weekly', new Date('2026-12-15T10:00:00.000Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('uses deterministic window job/idempotency keys for due digest windows', async () => {
    const listSpy = vi.spyOn(digestRepository, 'listDueWindows').mockResolvedValueOnce([{
      id: 42,
      user_id: 8,
      category_slug: 'bookings',
      event_name: 'booking:confirmed',
      count: 3,
    }] as any);
    const markSpy = vi.spyOn(digestRepository, 'markAggregated').mockResolvedValue(undefined);

    try {
      await processDueDigests();
      expect(queueAdd).toHaveBeenCalledWith(
        'process_notification_digest',
        expect.objectContaining({
          userId: 8,
          categorySlug: 'bookings',
          eventName: 'booking:confirmed',
          windowId: 42,
          count: 3,
          idempotencyKey: 'digest-window-42',
        }),
        expect.objectContaining({ delay: 0, attempts: 3, jobId: 'digest-window-42' }),
      );
      expect(markSpy).toHaveBeenCalledWith(42);
    } finally {
      listSpy.mockRestore();
      markSpy.mockRestore();
    }
  });
});
