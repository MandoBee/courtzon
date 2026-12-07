import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-001 — repository-level recipient integrity.
 *
 * `create()` now uses an atomic INSERT ... SELECT from users. A hard-deleted
 * recipient inserts zero rows (null contract); every other SQL failure still
 * propagates. No database is opened: the pool is mocked.
 */
const db = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => db,
}));

const { notificationRepository } = await import(
  '../infrastructure/repositories/notification.repository.js'
);

const BASE = {
  userId: 55,
  title: 'Booking Confirmed',
  categorySlug: 'bookings',
  eventName: 'booking:confirmed',
};

function mockInsert(result: unknown): void {
  db.execute.mockImplementation(async (sql: string) => {
    if (String(sql).includes('INSERT INTO notifications')) return [result];
    if (String(sql).includes('SELECT id FROM notification_categories')) return [[{ id: 1 }]];
    if (String(sql).includes('SELECT id FROM notification_actions')) return [[{ id: 7 }]];
    return [[]];
  });
}

describe('CZ-001 — NotificationRepository.create recipient integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('inserts for an existing recipient and returns the generated id', async () => {
    mockInsert({ insertId: 501, affectedRows: 1 });

    await expect(notificationRepository.create({ ...BASE })).resolves.toBe(501);

    const insertCall = db.execute.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO notifications'),
    );
    expect(insertCall).toBeTruthy();
    expect(String(insertCall![0])).toContain('FROM users');
    expect(String(insertCall![0])).toContain('WHERE id = ?');
    const params = insertCall![1] as unknown[];
    expect(params[0]).toBe(55);
    expect(params[params.length - 1]).toBe(55);
    const placeholders = (String(insertCall![0]).match(/\?/g) ?? []).length;
    expect(placeholders).toBe(params.length);
  });

  it('returns null when the recipient row is missing (zero-row INSERT ... SELECT)', async () => {
    mockInsert({ insertId: 0, affectedRows: 0 });

    await expect(notificationRepository.create({ ...BASE })).resolves.toBeNull();
  });

  it('returns null when the recipient disappears after a successful pre-check', async () => {
    db.execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) return [{ insertId: 0, affectedRows: 0 }];
      if (String(sql).includes('FROM users WHERE id = ? LIMIT 1')) return [[{ id: 55 }]];
      if (String(sql).includes('SELECT id FROM notification_categories')) return [[{ id: 1 }]];
      return [[]];
    });

    await expect(notificationRepository.recipientExists(55)).resolves.toBe(true);
    await expect(notificationRepository.create({ ...BASE })).resolves.toBeNull();
  });

  it('re-throws an unrelated foreign-key error', async () => {
    const fkError = Object.assign(new Error('fk_notif_category violation'), {
      code: 'ER_NO_REFERENCED_ROW_2',
      errno: 1452,
    });
    db.execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) throw fkError;
      if (String(sql).includes('SELECT id FROM notification_categories')) return [[{ id: 1 }]];
      return [[]];
    });

    await expect(notificationRepository.create({ ...BASE })).rejects.toBe(fkError);
  });

  it('re-throws connection/transaction errors', async () => {
    const connectionError = new Error('connection lost');
    db.execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO notifications')) throw connectionError;
      if (String(sql).includes('SELECT id FROM notification_categories')) return [[{ id: 1 }]];
      return [[]];
    });

    await expect(notificationRepository.create({ ...BASE })).rejects.toBe(connectionError);
  });

  it('recipientExists returns true only when the user row is present', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 55 }]]);
    await expect(notificationRepository.recipientExists(55)).resolves.toBe(true);

    db.execute.mockResolvedValueOnce([[]]);
    await expect(notificationRepository.recipientExists(404)).resolves.toBe(false);
  });

  it('hardDeleteByIdsIfNoDelivery deletes only supplied ids, requires no delivery, and rejects invalid ids', async () => {
    db.execute.mockResolvedValueOnce([{ affectedRows: 2 }]);
    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([101, 102])).resolves.toBe(2);

    const deleteCall = db.execute.mock.calls.find(([sql]) =>
      String(sql).includes('DELETE FROM notifications'),
    );
    expect(String(deleteCall![0])).toContain('WHERE id IN (?, ?)');
    expect(String(deleteCall![0])).toContain('NOT EXISTS');
    expect(String(deleteCall![0])).toContain('notification_delivery');
    expect(deleteCall![1]).toEqual([101, 102, 101, 102]);

    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([])).resolves.toBe(0);
    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([0])).rejects.toThrow(
      'positive safe integer notification ids',
    );
    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([1.5])).rejects.toThrow(
      'positive safe integer notification ids',
    );
  });

  it('hardDeleteByIdsIfNoDelivery retains the chunk when a delivery record exists', async () => {
    db.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);

    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([201, 202])).resolves.toBe(0);
    const deleteCall = db.execute.mock.calls.find(([sql]) =>
      String(sql).includes('DELETE FROM notifications'),
    );
    expect(deleteCall).toBeTruthy();
    expect(deleteCall![1]).toEqual([201, 202, 201, 202]);
  });

  it('hardDeleteByIdsIfNoDelivery propagates delivery-lookup/SQL failures', async () => {
    const error = new Error('delivery lookup failed');
    db.execute.mockRejectedValueOnce(error);

    await expect(notificationRepository.hardDeleteByIdsIfNoDelivery([301])).rejects.toBe(error);
  });
});
