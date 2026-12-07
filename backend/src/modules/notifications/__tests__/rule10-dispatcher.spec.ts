import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setFeatureFlag } from '../../../shared/utils/feature-flags.js';

setFeatureFlag('NOTIFICATION_V2_DISPATCH', false);

/**
 * P7-03 Wave B / Module 1 — dispatcher repository extraction regression.
 * Real dispatcher service, mocked getPool: no database is opened.
 */
const { db, conn } = vi.hoisted(() => {
  const db = { execute: vi.fn(), query: vi.fn() };
  const conn = {
    execute: db.execute,
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(),
  };
  return { db, conn };
});
const queueAdd = vi.hoisted(() => vi.fn());
const queueAddBulk = vi.hoisted(() => vi.fn());
const queueRemoveJob = vi.hoisted(() => vi.fn());
const accumulateDigest = vi.hoisted(() => vi.fn());

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => db,
  acquireConnection: async () => conn,
}));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: queueAdd, addBulk: queueAddBulk, removeJob: queueRemoveJob },
}));
vi.mock('../application/rate-limiter.service.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
  incrementRateLimit: vi.fn(async () => undefined),
}));
vi.mock('../application/digest.service.js', () => ({ accumulateDigest }));
vi.mock('../application/presence.service.js', () => ({
  isOnline: vi.fn(async () => true),
  queueForReconnect: vi.fn(async () => undefined),
}));
vi.mock('../application/template.service.js', () => ({
  getTemplate: vi.fn(async () => ({
    id: 10, eventName: 'booking:confirmed', locale: 'en', categorySlug: 'bookings',
    type: 'success', priority: 'high', titleTemplate: 'Confirmed', bodyTemplate: 'Booking {{id}}',
    actionKey: null, routePattern: null, imageUrl: null, actions: null, version: 1,
  })),
  resolveTemplate: vi.fn(() => ({ title: 'Confirmed', body: 'Booking 55' })),
}));

import { dispatchToUser, dispatchByRole, dispatchByPermission } from '../application/dispatcher.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  db.execute.mockImplementation(async (sql: string) => {
    // CZ-LIVE-11 — recipient gate must see an existing user for valid recipients.
    if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 123, affectedRows: 1 }];
    if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
    if (String(sql).includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
    return [[]];
  });
  db.query.mockImplementation(async () => [[]]);
});

describe('Rule 10 extraction — dispatcher.service', () => {
  it('dispatches to a user through repository-owned SQL', async () => {
    await dispatchToUser({
      userId: 1, eventName: 'booking:confirmed', categorySlug: 'bookings',
      data: { id: 55 }, relatedEntityType: 'booking', relatedEntityId: '55',
    });
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notifications'),
      expect.arrayContaining([1, 'success', 'Confirmed']),
    );
    expect(queueAdd).toHaveBeenCalledWith(
      'process_notification',
      expect.objectContaining({ notificationId: 123, userId: 1 }),
      expect.anything(),
    );
  });

  it('resolves role and permission recipients through the target repository', async () => {
    db.execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('JOIN roles r')) return [[{ id: 3 }, { id: 4 }]];
      if (String(sql).includes('JOIN permissions p')) return [[{ id: 5 }]];
      return [[]];
    });
    await dispatchByRole('org-admin', { eventName: 'system:test', categorySlug: 'system', data: {} });
    await dispatchByPermission('users.view', { eventName: 'system:test', categorySlug: 'system', data: {} });
    const roleCall = db.execute.mock.calls.find(([s]) => String(s).includes('JOIN roles r'));
    const permCall = db.execute.mock.calls.find(([s]) => String(s).includes('JOIN permissions p'));
    expect(String(roleCall[0])).toContain("u.account_status = 'active'");
    expect(String(permCall[0])).toContain('ur.is_active = TRUE');
    expect(queueAdd).toHaveBeenCalled();
  });
});
