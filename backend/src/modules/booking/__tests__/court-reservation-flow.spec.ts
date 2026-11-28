import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * WAVE B / MODULE 10 — court reservation application flow with mocked getPool().
 * Verifies that the service reaches the database only through the named data
 * repository and keeps lock / commit / rollback / release ordering intact.
 */

const h = vi.hoisted(() => {
  const makeConn = () => ({
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  });
  const first = makeConn();
  const second = makeConn();
  const pool = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    getConnection: vi.fn(async () => first),
  };
  return {
    makeConn, first, second, pool,
    findMatchBookingId: vi.fn(),
    insertBookingSlots: vi.fn(),
    linkMatchBooking: vi.fn(),
    releaseTournamentBooking: vi.fn(),
    clearMatchBooking: vi.fn(),
    checkSlotAvailability: vi.fn(),
    createBooking: vi.fn(),
    acquireAll: vi.fn(),
    releaseAll: vi.fn(),
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../infrastructure/redis/redis-lock.js', () => ({
  createLockOwner: (scope: string) => `${scope}:wave-b-token`,
  redisLock: {
    acquire: vi.fn(),
    release: vi.fn(),
    acquireCoach: vi.fn(),
    releaseCoach: vi.fn(),
    acquireForPrepare: vi.fn(),
    acquireAll: h.acquireAll,
    releaseAll: h.releaseAll,
  },
}));
vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: {
    checkSlotAvailability: h.checkSlotAvailability,
    create: h.createBooking,
  },
}));
vi.mock('../infrastructure/repositories/court-reservation.repository.js', () => ({
  courtReservationRepository: {
    findMatchBookingId: h.findMatchBookingId,
    insertBookingSlots: h.insertBookingSlots,
    linkMatchBooking: h.linkMatchBooking,
    releaseTournamentBooking: h.releaseTournamentBooking,
    clearMatchBooking: h.clearMatchBooking,
  },
}));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import { CourtReservationService } from '../application/court-reservation.service.js';

const service = new CourtReservationService();

const INPUT = {
  userId: 42,
  organisationId: 77,
  branchId: 7,
  resourceId: 9,
  date: '2030-01-07',
  startTime: '10:00',
  endTime: '11:00',
  startAtUtc: '2030-01-07T08:00:00.000Z',
  endAtUtc: '2030-01-07T09:00:00.000Z',
  businessDate: '2030-01-07',
  matchId: 88,
  slotDurationMinutes: 60,
};

function callOrder(entries: Array<[string, { mock: { invocationCallOrder: number[] } }]>): string[] {
  return entries
    .filter(([, fn]) => fn.mock.invocationCallOrder.length > 0)
    .sort((a, b) => a[1].mock.invocationCallOrder[0] - b[1].mock.invocationCallOrder[0])
    .map(([name]) => name);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.pool.getConnection.mockResolvedValue(h.first);
  for (const conn of [h.first, h.second]) {
    conn.execute.mockResolvedValue([[], []]);
    conn.query.mockResolvedValue([[], []]);
    conn.beginTransaction.mockResolvedValue(undefined);
    conn.commit.mockResolvedValue(undefined);
    conn.rollback.mockResolvedValue(undefined);
  }
  h.findMatchBookingId.mockResolvedValue(null);
  h.acquireAll.mockResolvedValue(true);
  h.releaseAll.mockResolvedValue(undefined);
  h.checkSlotAvailability.mockResolvedValue(true);
  h.createBooking.mockResolvedValue(501);
  h.insertBookingSlots.mockResolvedValue(undefined);
  h.linkMatchBooking.mockResolvedValue(undefined);
  h.releaseTournamentBooking.mockResolvedValue(true);
  h.clearMatchBooking.mockResolvedValue(undefined);
});

describe('CourtReservationService — repository-owned transaction flow', () => {
  it('reserves through the data repository with the match lock before any write', async () => {
    await expect(service.reserveCourt(INPUT)).resolves.toEqual({ bookingId: 501, alreadyReserved: false });

    expect(h.pool.getConnection).toHaveBeenCalledTimes(1);
    expect(h.first.query.mock.calls[0][0]).toBe('SELECT id FROM matches WHERE id = ? FOR UPDATE');
    expect(h.first.query.mock.calls[0][1]).toEqual([88]);
    expect(h.pool.query).not.toHaveBeenCalled();

    const order = callOrder([
      ['getConnection', h.pool.getConnection],
      ['beginTransaction', h.first.beginTransaction],
      ['lockMatch', h.first.query],
      ['availability', h.checkSlotAvailability],
      ['createBooking', h.createBooking],
      ['insertSlots', h.insertBookingSlots],
      ['linkMatch', h.linkMatchBooking],
      ['commit', h.first.commit],
      ['release', h.first.release],
    ]);
    expect(order).toEqual([
      'getConnection', 'beginTransaction', 'lockMatch', 'availability',
      'createBooking', 'insertSlots', 'linkMatch', 'commit', 'release',
    ]);
    expect(h.first.rollback).not.toHaveBeenCalled();
    expect(h.releaseAll).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases when availability fails after the lock', async () => {
    const failure = new Error('slot read failed');
    h.checkSlotAvailability.mockRejectedValueOnce(failure);

    await expect(service.reserveCourt(INPUT)).rejects.toBe(failure);

    expect(h.first.rollback).toHaveBeenCalledTimes(1);
    expect(h.first.commit).not.toHaveBeenCalled();
    expect(h.first.release).toHaveBeenCalledTimes(1);
    expect(h.releaseAll).toHaveBeenCalledTimes(1);
  });

  it('returns the existing reservation without opening a transaction', async () => {
    h.findMatchBookingId.mockResolvedValueOnce(777);

    await expect(service.reserveCourt(INPUT)).resolves.toEqual({ bookingId: 777, alreadyReserved: true });
    expect(h.pool.getConnection).not.toHaveBeenCalled();
  });

  it('commits an empty release (no linked booking) before releasing', async () => {
    h.findMatchBookingId.mockResolvedValueOnce(null);

    await expect(service.releaseCourt(88)).resolves.toEqual({ released: false, bookingId: null });

    expect(h.first.query.mock.calls[0][0]).toBe('SELECT id FROM matches WHERE id = ? FOR UPDATE');
    expect(h.first.commit).toHaveBeenCalledTimes(1);
    expect(h.releaseTournamentBooking).not.toHaveBeenCalled();
    expect(h.first.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back a failed release and propagates the original error', async () => {
    const failure = new Error('release failed');
    h.findMatchBookingId.mockResolvedValueOnce(501);
    h.releaseTournamentBooking.mockRejectedValueOnce(failure);

    await expect(service.releaseCourt(88)).rejects.toBe(failure);

    expect(h.first.rollback).toHaveBeenCalledTimes(1);
    expect(h.first.commit).not.toHaveBeenCalled();
    expect(h.first.release).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent releases on two independent locked connections', async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });
    const lockCalls: Array<{ conn: typeof h.first; sql: string; binds: unknown[] }> = [];
    let count = 0;

    h.pool.getConnection
      .mockResolvedValueOnce(h.first)
      .mockResolvedValueOnce(h.second);
    for (const conn of [h.first, h.second]) {
      conn.query.mockImplementation(async (sql: string, binds: unknown[]) => {
        lockCalls.push({ conn, sql, binds });
        if (++count === 2) releaseGate();
        await gate;
        return [[], []] as any;
      });
    }
    h.findMatchBookingId.mockResolvedValue(501);

    const results = await Promise.all([service.releaseCourt(88), service.releaseCourt(88)]);

    expect(results).toEqual([
      { released: true, bookingId: 501 },
      { released: true, bookingId: 501 },
    ]);
    expect(lockCalls).toHaveLength(2);
    expect(lockCalls.map((c) => c.conn)).toEqual([h.first, h.second]);
    expect(lockCalls.every((c) => c.sql === 'SELECT id FROM matches WHERE id = ? FOR UPDATE')).toBe(true);
    expect(lockCalls.every((c) => c.binds[0] === 88)).toBe(true);
    expect(h.first.commit).toHaveBeenCalledTimes(1);
    expect(h.second.commit).toHaveBeenCalledTimes(1);
  });
});
