import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setFeatureFlag } from '../../../shared/utils/feature-flags.js';
setFeatureFlag('NOTIFICATION_V2_DISPATCH', false);

const { execute, conn } = vi.hoisted(() => {
  const execute = vi.fn();
  const conn = {
    execute,
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(),
  };
  return { execute, conn };
});
const queueAdd = vi.fn();
const queueRemoveJob = vi.fn();
const accumulateDigest = vi.fn();

const logSpies = vi.hoisted(() => ({
  warn: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => logSpies,
  logger: logSpies,
  rootLogger: logSpies,
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute }),
  acquireConnection: async () => conn,
}));

vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: queueAdd, removeJob: queueRemoveJob },
}));

vi.mock('./rate-limiter.service.js', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
  incrementRateLimit: vi.fn(async () => undefined),
}));

vi.mock('./digest.service.js', () => ({
  accumulateDigest,
}));

vi.mock('./presence.service.js', () => ({
  isOnline: vi.fn(async () => true),
  queueForReconnect: vi.fn(async () => undefined),
}));

vi.mock('./template.service.js', () => ({
  getTemplate: vi.fn(async () => ({
    id: 10,
    eventName: 'booking:confirmed',
    locale: 'en',
    categorySlug: 'bookings',
    type: 'success',
    priority: 'high',
    titleTemplate: 'Booking Confirmed',
    bodyTemplate: 'Booking #{{bookingId}} has been confirmed.',
    actionKey: 'view_booking',
    routePattern: '/bookings/:bookingId',
    imageUrl: null,
    actions: null,
    version: 1,
  })),
  resolveTemplate: vi.fn((_template, data) => ({
    title: 'Booking Confirmed',
    body: `Booking #${data.bookingId} has been confirmed.`,
  })),
}));

describe('dispatchToUser', () => {
  let recipientExists = true;

  beforeEach(() => {
    vi.clearAllMocks();
    recipientExists = true;
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 123, affectedRows: 1 }];
      if (String(sql).includes('FROM users WHERE id = ?')) {
        return recipientExists ? [[{ id: 1 }]] : [[]];
      }
      if (sql.includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
      return [{}];
    });
  });

  it('creates notification and compatibility queue rows immediately by default', async () => {
    const { dispatchToUser } = await import('./dispatcher.service.js');

    await dispatchToUser({
      userId: 1,
      eventName: 'booking:confirmed',
      categorySlug: 'bookings',
      data: { bookingId: 55 },
      relatedEntityType: 'booking',
      relatedEntityId: '55',
      actionPayload: { bookingId: 55 },
    });

    expect(accumulateDigest).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notifications'),
      expect.arrayContaining([1, 'success', 'Booking Confirmed']),
    );
    expect(queueAdd).toHaveBeenCalledWith(
      'process_notification',
      expect.objectContaining({ notificationId: 123, userId: 1, eventName: 'booking:confirmed' }),
      expect.objectContaining({ priority: 1, attempts: 3 }),
    );
  });

  it('skips a missing recipient without insert, throw or error log', async () => {
    recipientExists = false;
    const { dispatchToUser } = await import('./dispatcher.service.js');

    await expect(dispatchToUser({
      userId: 404,
      eventName: 'booking:completed',
      categorySlug: 'bookings',
      data: { bookingId: 41458 },
    })).resolves.toBeUndefined();

    expect(execute).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notifications'),
      expect.anything(),
    );
    expect(logSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 404, eventName: 'booking:completed', reason: 'recipient_missing' }),
      expect.stringContaining('recipient missing'),
    );
    expect(logSpies.error).not.toHaveBeenCalled();
  });

  it('skips when the recipient disappears between the V1 check and insert', async () => {
    recipientExists = true;
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 0, affectedRows: 0 }];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
      return [{}];
    });
    const { dispatchToUser } = await import('./dispatcher.service.js');

    await expect(dispatchToUser({
      userId: 1,
      eventName: 'booking:confirmed',
      categorySlug: 'bookings',
      data: { bookingId: 55 },
    })).resolves.toBeUndefined();

    expect(queueAdd).not.toHaveBeenCalled();
    expect(logSpies.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 1, eventName: 'booking:confirmed', reason: 'recipient_missing' }),
      expect.stringContaining('recipient missing'),
    );
  });

  it('uses digest accumulation only when explicitly requested', async () => {
    accumulateDigest.mockResolvedValueOnce(true);
    const { dispatchToUser } = await import('./dispatcher.service.js');

    await dispatchToUser({
      userId: 1,
      eventName: 'booking:confirmed',
      categorySlug: 'bookings',
      data: { bookingId: 56 },
      digestable: true,
    });

    expect(accumulateDigest).toHaveBeenCalledWith(1, 'bookings', 'booking:confirmed');
    expect(execute).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO notifications'), expect.anything());
  });
});

describe('Dispatcher target queries use users.account_status (not non-existent users.is_active)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    execute.mockReset();
    execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
      if (sql.includes('INSERT INTO notifications')) return [{ insertId: 123 }];
      return [[]];
    });
  });

  it('dispatchByRole filters active users by account_status', async () => {
    const { dispatchByRole } = await import('./dispatcher.service.js');
    await dispatchByRole('org-admin', { eventName: 'x', categorySlug: 'c', data: {} });
    const orgRoleSql = execute.mock.calls.find(([s]) => String(s).includes('user_roles') && String(s).includes('JOIN roles r'));
    expect(String(orgRoleSql[0])).toContain("u.account_status = 'active'");
    expect(String(orgRoleSql[0])).not.toContain('u.is_active');
  });

  it('dispatchByOrg filters active users by account_status', async () => {
    const { dispatchByOrg } = await import('./dispatcher.service.js');
    await dispatchByOrg(6, { eventName: 'x', categorySlug: 'c', data: {} });
    const orgSql = execute.mock.calls.find(([s]) => String(s).includes('user_organisations'));
    expect(String(orgSql[0])).toContain("u.account_status = 'active'");
    expect(String(orgSql[0])).not.toContain('u.is_active');
  });

  it('dispatchByBranch filters active users by account_status', async () => {
    const { dispatchByBranch } = await import('./dispatcher.service.js');
    await dispatchByBranch(3, { eventName: 'x', categorySlug: 'c', data: {} });
    const branchSql = execute.mock.calls.find(([s]) => String(s).includes('user_branches'));
    expect(String(branchSql[0])).toContain("u.account_status = 'active'");
    expect(String(branchSql[0])).not.toContain('u.is_active');
  });
});

describe('CZ-001 — bulk dispatch recipient integrity', () => {
  const options = {
    eventName: 'booking:confirmed',
    categorySlug: 'bookings',
    data: { bookingId: 1 },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    queueAdd.mockReset();
    queueRemoveJob.mockReset();
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 123, affectedRows: 1 }];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
      return [[]];
    });
  });

  it('processes valid recipients before and after a missing recipient', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const inserts = [
      { insertId: 101, affectedRows: 1 },
      { insertId: 0, affectedRows: 0 },
      { insertId: 103, affectedRows: 1 },
    ];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
      return [[]];
    });

    await expect(dispatchBulk([1, 2, 3], options)).resolves.toBeUndefined();

    expect(conn.commit).toHaveBeenCalled();
    const insertCalls = execute.mock.calls.filter(([s]) =>
      String(s).includes('INSERT INTO notifications'),
    );
    expect(insertCalls).toHaveLength(3);

    const batchCall = queueAdd.mock.calls.find(([type]) => type === 'send_notification_batch');
    expect(batchCall).toBeTruthy();
    const batchJob = batchCall![1] as {
      items: Array<{ userId: number; notificationId: number }>;
    };
    expect(batchJob.items.map((item) => item.userId)).toEqual([1, 3]);
    expect(batchJob.items.map((item) => item.notificationId)).toEqual([101, 103]);
  });

  it('does not queue a batch when every recipient is missing', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 0, affectedRows: 0 }];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      return [[]];
    });

    await expect(dispatchBulk([1, 2], options)).resolves.toBeUndefined();
    expect(queueAdd).not.toHaveBeenCalledWith(
      'send_notification_batch',
      expect.anything(),
      expect.anything(),
    );
  });

  it('rolls back all inserts and preserves the original error when a later recipient fails', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const insertError = new Error('fk_notif_category violation');
    const inserts: Array<{ insertId: number; affectedRows: number } | Error> = [
      { insertId: 101, affectedRows: 1 },
      { insertId: 102, affectedRows: 1 },
      insertError,
    ];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) {
        const next = inserts.shift();
        if (next instanceof Error) throw next;
        return [next];
      }
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      return [[]];
    });

    await expect(dispatchBulk([1, 2, 3], options)).rejects.toBe(insertError);
    expect(conn.rollback).toHaveBeenCalled();
    expect(conn.commit).not.toHaveBeenCalled();
    expect(queueAdd).not.toHaveBeenCalledWith(
      'send_notification_batch',
      expect.anything(),
      expect.anything(),
    );
  });

  it('retains notifications when the batch enqueue rejects ambiguously', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down');
    const inserts = [
      { insertId: 201, affectedRows: 1 },
      { insertId: 202, affectedRows: 1 },
    ];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('DELETE FROM notifications')) return [{ affectedRows: 2 }];
      return [[]];
    });
    queueAdd.mockRejectedValueOnce(queueError);

    await expect(dispatchBulk([1, 2], options)).rejects.toBe(queueError);
    expect(conn.commit).toHaveBeenCalled();
    expect(queueRemoveJob).not.toHaveBeenCalled();
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: queueError,
        compensationError: expect.any(Error),
        channel: 'in_app',
        enqueueUncertain: true,
      }),
      expect.stringContaining('compensation also failed'),
    );
    const logContext = logSpies.error.mock.calls.find(
      ([context]) => (context as Record<string, unknown>)?.enqueueUncertain === true,
    )?.[0] as Record<string, unknown> | undefined;
    expect(String((logContext?.compensationError as Error)?.message)).toContain('uncertain');
  });

  it('removes tracked jobs best-effort but retains rows after a later enqueue rejection', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down on second channel');
    const inserts = [{ insertId: 301, affectedRows: 1 }];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('user_channel_preferences')) {
        return [[{ channels: JSON.stringify(['in_app', 'email']) }]];
      }
      if (String(sql).includes('DELETE FROM notifications')) return [{ affectedRows: 1 }];
      return [[]];
    });
    queueAdd
      .mockResolvedValueOnce('job-1')
      .mockRejectedValueOnce(queueError);
    queueRemoveJob.mockResolvedValueOnce(1);

    await expect(dispatchBulk([1], options)).rejects.toBe(queueError);
    expect(queueRemoveJob).toHaveBeenCalledWith('send_notification_batch', 'job-1');
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: queueError,
        compensationError: expect.any(Error),
        channel: 'email',
        enqueueUncertain: true,
      }),
      expect.stringContaining('compensation also failed'),
    );
  });

  it('retains notification rows when a job removal reports 0', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down on second channel');
    const inserts = [{ insertId: 401, affectedRows: 1 }];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('user_channel_preferences')) {
        return [[{ channels: JSON.stringify(['in_app', 'email']) }]];
      }
      return [[]];
    });
    queueAdd
      .mockResolvedValueOnce('job-1')
      .mockRejectedValueOnce(queueError);
    queueRemoveJob.mockResolvedValueOnce(0);

    await expect(dispatchBulk([1], options)).rejects.toBe(queueError);
    expect(queueRemoveJob).toHaveBeenCalledWith('send_notification_batch', 'job-1');
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: queueError, compensationError: expect.any(Error) }),
      expect.stringContaining('compensation also failed'),
    );
  });

  it('retains notification rows when a job removal throws', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down on second channel');
    const removeError = new Error('remove failed');
    const inserts = [{ insertId: 402, affectedRows: 1 }];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('user_channel_preferences')) {
        return [[{ channels: JSON.stringify(['in_app', 'email']) }]];
      }
      return [[]];
    });
    queueAdd
      .mockResolvedValueOnce('job-1')
      .mockRejectedValueOnce(queueError);
    queueRemoveJob.mockRejectedValueOnce(removeError);

    await expect(dispatchBulk([1], options)).rejects.toBe(queueError);
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(queueRemoveJob).toHaveBeenCalledWith('send_notification_batch', 'job-1');
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: queueError,
        compensationError: expect.any(Error),
        removalErrors: [removeError],
        enqueueUncertain: true,
      }),
      expect.stringContaining('compensation also failed'),
    );
  });

  it('does not invoke delivery-aware deletion when the first enqueue rejects', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down');
    const inserts = [{ insertId: 501, affectedRows: 1 }];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('DELETE FROM notifications')) return [{ affectedRows: 0 }];
      return [[]];
    });
    queueAdd.mockRejectedValueOnce(queueError);

    await expect(dispatchBulk([1], options)).rejects.toBe(queueError);
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: queueError, compensationError: expect.any(Error) }),
      expect.stringContaining('compensation also failed'),
    );
  });

  it('does not invoke delivery-aware deletion when a later enqueue rejects after a tracked job', async () => {
    const { dispatchBulk } = await import('./dispatcher.service.js');
    const queueError = new Error('redis down on second channel');
    const inserts = [{ insertId: 502, affectedRows: 1 }];
    execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [inserts.shift()];
      if (String(sql).includes('FROM users WHERE id = ?')) return [[{ id: 1 }]];
      if (String(sql).includes('user_channel_preferences')) {
        return [[{ channels: JSON.stringify(['in_app', 'email']) }]];
      }
      if (String(sql).includes('DELETE FROM notifications')) throw new Error('delete should not run');
      return [[]];
    });
    queueAdd
      .mockResolvedValueOnce('job-1')
      .mockRejectedValueOnce(queueError);
    queueRemoveJob.mockResolvedValueOnce(1);

    await expect(dispatchBulk([1], options)).rejects.toBe(queueError);
    expect(queueRemoveJob).toHaveBeenCalledWith('send_notification_batch', 'job-1');
    expect(execute.mock.calls.some(([s]) =>
      String(s).includes('DELETE FROM notifications'),
    )).toBe(false);
    expect(logSpies.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: queueError, compensationError: expect.any(Error) }),
      expect.stringContaining('compensation also failed'),
    );
  });
});
