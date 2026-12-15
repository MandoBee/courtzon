import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * WAVE B / MODULE 10 — booking application flow with mocked getPool().
 *
 * Covers create (cash / COD), card confirmation from prepare, cancellation and
 * recurring-series creation. The real BookingDataRepository executes against a
 * fake pool, so the SQL/binds asserted here are the ones production will send.
 */

const h = vi.hoisted(() => {
  const conn = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  };
  const pool = {
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    getConnection: vi.fn(async () => conn),
  };
  return {
    conn, pool,
    emit: vi.fn(async () => undefined),
    commandExecute: vi.fn(),
    findById: vi.fn(),
    checkSlotAvailability: vi.fn(),
    createBookingRow: vi.fn(),
    persistTransition: vi.fn(),
    persistPaymentStatus: vi.fn(),
    createMatchmakingRequest: vi.fn(),
    redisGet: vi.fn(),
    redisDel: vi.fn(),
    acquireAll: vi.fn(),
    acquireAllForPrepare: vi.fn(),
    releaseAll: vi.fn(),
    charge: vi.fn(),
    createIntention: vi.fn(),
    reserveGatewayOperation: vi.fn(),
    executeReservedGatewayOperation: vi.fn(),
    featureFlag: false,
  };
});

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379';
});

vi.mock('../../../config/env.js', () => ({
  env: {
    NODE_ENV: 'test', REDIS_HOST: '127.0.0.1', REDIS_PORT: 6379, REDIS_DB: 0,
    DB_HOST: '127.0.0.1', DB_PORT: 3306, DB_USER: 'root', DB_PASSWORD: 'test', DB_NAME: 'courtzon_test',
  },
}));
vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../../../database/database.transaction.js', () => ({
  isInTransaction: () => false,
  onAfterCommit: (hook: any) => { void hook(); },
  withTransaction: async (fn: any) => {
    await h.conn.beginTransaction();
    try {
      const result = await fn(h.conn);
      await h.conn.commit();
      return result;
    } catch (err) {
      await h.conn.rollback();
      throw err;
    }
  },
  runProvidedTransaction: async (_conn: any, fn: any) => fn(),
}));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({
    get: h.redisGet, set: vi.fn(), del: h.redisDel, incr: vi.fn(), expire: vi.fn(), on: vi.fn(), quit: vi.fn(),
  }),
  closeRedisClient: vi.fn(),
}));
vi.mock('../infrastructure/redis/redis-lock.js', () => ({
  createLockOwner: (scope: string) => `${scope}:wave-b-token`,
  redisLock: {
    acquire: vi.fn(),
    release: vi.fn(),
    acquireCoach: vi.fn(),
    releaseCoach: vi.fn(),
    acquireForPrepare: vi.fn(),
    acquireAll: h.acquireAll,
    acquireAllForPrepare: h.acquireAllForPrepare,
    releaseAll: h.releaseAll,
  },
}));
vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: {
    findById: h.findById,
    checkSlotAvailability: h.checkSlotAvailability,
    create: h.createBookingRow,
    persistTransition: h.persistTransition,
    persistPaymentStatus: h.persistPaymentStatus,
    createMatchmakingRequest: h.createMatchmakingRequest,
    canAccessOrganisation: vi.fn(async () => true),
    claimPaidStatus: vi.fn(async () => true),
    findBySeries: vi.fn(async () => []),
    findByUser: vi.fn(async () => []),
    findByOrganisation: vi.fn(async () => []),
  },
}));
vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: {
    findByIdempotencyKey: vi.fn(async () => undefined),
    create: vi.fn(async () => 900),
    findById: vi.fn(async () => ({ id: 900 })),
  },
  weekdayNumbersToSet: vi.fn((days: number[]) => new Set(days)),
  weekdaySetToNumbers: vi.fn(() => []),
}));
vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({
  resourceRepository: {
    findById: vi.fn(async () => ({
      id: 9, branch_id: 7, sport_id: 1, opening_time: '08:00', closing_time: '22:00', slot_duration: 60,
    })),
    findByBranch: vi.fn(async () => ([
      { id: 9, branch_id: 7, sport_id: 1, opening_time: '08:00', closing_time: '22:00', slot_duration: 60 },
    ])),
  },
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getUserRoles: vi.fn(async () => [{ role_slug: 'super_admin' }]),
    getUserPermissionKeys: vi.fn(async () => []),
  },
}));
// Phase 1F-1 — this suite's actor is a super_admin. Recurring creation now
// requires a real branch/tenant authorization decision, so mock the canonical
// helpers for that authorized operator (no DB access).
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: vi.fn(async () => true),
  canAccessBranch: vi.fn(async () => true),
  canAccessOrganisation: vi.fn(async () => true),
  findAccessibleOrgIds: vi.fn(async () => []),
  findAccessibleBranchIds: vi.fn(async () => []),
  hasGlobalPermission: vi.fn(async () => false),
}));
vi.mock('../../activities/infrastructure/repositories/activities.repository.js', () => ({
  activitiesRepository: {
    findCoachById: vi.fn(),
    getBranchCoachPolicy: vi.fn(),
    isCoachEligibleAtBranch: vi.fn(async () => ({ eligible: true })),
    getBranchOrganisationId: vi.fn(async () => 77),
    createCoachSession: vi.fn(),
    getAcceptedAgreement: vi.fn(),
  },
}));
vi.mock('../domain/pricing-engine.js', () => ({
  pricingEngine: { calculatePrice: vi.fn(async () => ({ totalPrice: 100 })) },
  PricingEngine: class {},
}));
vi.mock('../../financial/application/commission.service.js', () => ({
  commissionService: {
    calculate: vi.fn(async () => ({ commissionAmount: 0, netAmount: 100, rate: 0, planId: 0, planName: 'test' })),
  },
}));
vi.mock('../../financial/application/tax-resolution.service.js', () => ({
  taxResolution: {
    resolveOrgTaxRate: vi.fn(async () => ({ rate: 0, rateId: null })),
    calculateTax: vi.fn(() => ({ taxRate: 0, taxRateId: null, taxAmount: 0, treatment: 'taxable' })),
  },
}));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({ transactionRepository: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: h.emit } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: h.commandExecute } }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({
  isFeatureEnabled: vi.fn(() => h.featureFlag),
  setFeatureFlag: vi.fn(),
}));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }),
}));
vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: {
    charge: h.charge,
    createGatewayIntention: h.createIntention,
    reserveGatewayOperation: h.reserveGatewayOperation,
    executeReservedGatewayOperation: h.executeReservedGatewayOperation,
  },
}));
vi.mock('../../notifications/application/scheduler.service.js', () => ({
  scheduleBookingReminder: vi.fn(async () => undefined),
}));

import { BookingService } from '../application/booking.service.js';

const service = new BookingService();
const BOOKING_ID = 501;
const USER_ID = 42;

const BOOKING = {
  id: BOOKING_ID, user_id: USER_ID, organisation_id: 77, branch_id: 7, resource_id: 9,
  booking_status: 'confirmed', payment_status: 'pending', payment_method: 'cash',
  total_amount: 100, tax_amount: 0, coach_amount: 0, club_amount: 100,
  commission_amount: 0, aggregate_version: 1, payment_method_snapshot: 'cash',
};

const futureDate = () => new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

function defaultPoolExecute(sql: string): any {
  const s = String(sql);
  if (s.includes('FROM branches WHERE id = ?')) {
    return [[{ id: 7, organisation_id: 77, timezone: 'Africa/Cairo', opening_time: '08:00', closing_time: '22:00' }], []];
  }
  if (s.includes('FROM users WHERE id = ? AND deleted_at IS NULL')) return [[{ id: USER_ID }], []];
  if (s.includes('UPDATE payment_transactions SET booking_id')) return [{ affectedRows: 1 }, []];
  if (s.includes('SELECT id, payment_status FROM payment_transactions')) {
    return [[{ id: 321, payment_status: 'paid' }], []];
  }
  if (s.includes('SELECT full_name, email, full_phone FROM users')) {
    return [[{ full_name: 'Player', email: 'p@example.test', full_phone: '0100000000' }], []];
  }
  return [[], []];
}

beforeEach(() => {
  vi.clearAllMocks();
  h.charge.mockReset();
  h.featureFlag = false;
  h.pool.execute.mockImplementation(async (sql: any) => defaultPoolExecute(sql));
  h.pool.getConnection.mockResolvedValue(h.conn);
  h.conn.execute.mockResolvedValue([[], []]);
  h.conn.beginTransaction.mockResolvedValue(undefined);
  h.conn.commit.mockResolvedValue(undefined);
  h.conn.rollback.mockResolvedValue(undefined);
  h.findById.mockResolvedValue({ ...BOOKING });
  h.checkSlotAvailability.mockResolvedValue(true);
  h.createBookingRow.mockResolvedValue(BOOKING_ID);
  h.persistTransition.mockResolvedValue(undefined);
  h.persistPaymentStatus.mockResolvedValue(undefined);
  h.acquireAll.mockResolvedValue(true);
  h.acquireAllForPrepare.mockResolvedValue(true);
  h.releaseAll.mockResolvedValue(undefined);
  h.createIntention.mockReset();
  h.createIntention.mockResolvedValue({ success: true, paymentId: 321, clientSecret: 'cs_test', intentionId: 9 });
  h.redisGet.mockResolvedValue(null);
  h.redisDel.mockResolvedValue(1);
  h.commandExecute.mockResolvedValue({ status: 'processed', data: {} });
  vi.spyOn(service as any, 'assertPlayerBookingWindow').mockResolvedValue(undefined);
  vi.spyOn(service as any, 'computeBookingEconomics').mockResolvedValue({
    commissionAmount: 0, clubAmount: 100, taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable',
  });
});

describe('BookingService — create routes all data access through the repository', () => {
  it('creates a cash booking with COD history on the transaction connection', async () => {
    const result = await service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'cash',
      participants: [{ phone: '0100000000' }],
    } as any, USER_ID);

    expect((result as any).id).toBe(BOOKING_ID);
    const branchSql = h.pool.execute.mock.calls.find((c) => String(c[0]).includes('FROM branches'))?.[0] as string;
    expect(branchSql).toContain('organisation_id');
    expect(h.conn.execute.mock.calls.some((c) => String(c[0]).includes('INSERT INTO booking_slots'))).toBe(true);
    expect(h.conn.execute.mock.calls.some((c) => String(c[0]).includes('INSERT INTO booking_participants'))).toBe(true);

    const txnSql = h.conn.execute.mock.calls.find((c) => String(c[0]).includes('INSERT INTO transactions'))?.[0] as string;
    expect(txnSql).toContain("VALUES ('booking_payment', 'booking', ?, 2, ?, 'completed')");
    const entriesSql = h.conn.execute.mock.calls.find((c) => String(c[0]).includes('INSERT INTO transaction_entries'))?.[0] as string;
    expect(entriesSql).toContain("(?, 'debit', 'user_wallet'");
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.releaseAll).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases when availability fails inside the transaction', async () => {
    h.checkSlotAvailability.mockResolvedValueOnce(false);

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'cash',
    } as any, USER_ID)).rejects.toThrow(/no longer available/);

    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('never rolls back or double-releases when a post-commit gateway charge fails', async () => {
    h.charge.mockRejectedValueOnce(new Error('charge unavailable'));

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
      idempotencyKey: 'test-booking-key-1',
    } as any, USER_ID)).rejects.toThrow('charge unavailable');

    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.commandExecute).toHaveBeenCalledTimes(1);
  });

  it('B38-R3-C: an unknown gateway result does not cancel the booking', async () => {
    h.charge.mockResolvedValueOnce({
      success: false,
      unknown: true,
      status: 'processing',
      errorMessage: 'gateway timeout',
    });

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
      idempotencyKey: 'test-booking-key-1',
    } as any, USER_ID)).rejects.toThrow(/being verified/i);

    // No CancelBooking command ran for an unknown outcome.
    expect(h.commandExecute).not.toHaveBeenCalled();
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('B38-R3-C: a definitive gateway failure still cancels the booking', async () => {
    h.charge.mockResolvedValueOnce({
      success: false,
      outcome: 'failed',
      status: 'failed',
      errorMessage: 'declined',
    });

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
      idempotencyKey: 'test-booking-key-1',
    } as any, USER_ID)).rejects.toThrow(/declined/);

    // Existing compensation is preserved for a definitive rejection.
    expect(h.commandExecute).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
  });

  // B38-F1-04 — the legacy direct-create gateway path must fail closed BEFORE
  // the slot lock, the booking row or the provider call when it has no key.
  it('B38-F1-04: rejects a keyless card booking before any lock, booking row or gateway call', async () => {
    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
    } as any, USER_ID)).rejects.toThrow(/idempotencyKey is required/i);

    expect(h.charge).not.toHaveBeenCalled();
    expect(h.createIntention).not.toHaveBeenCalled();
    expect(h.acquireAll).not.toHaveBeenCalled();
    expect(h.conn.beginTransaction).not.toHaveBeenCalled();
    expect(h.conn.commit).not.toHaveBeenCalled();
  });

  it('keeps the committed cash booking when the post-commit detail read fails', async () => {
    h.findById.mockImplementation(async () => {
      if (h.conn.commit.mock.calls.length > 0) throw new Error('detail read failed');
      return { ...BOOKING };
    });

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'cash',
    } as any, USER_ID)).rejects.toThrow('detail read failed');

    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('BookingService — card confirmation from prepare', () => {
  it('links the cached payment and replays the paid outcome through repository reads', async () => {
    h.redisGet.mockResolvedValue(JSON.stringify({
      userId: USER_ID, branchId: 7, organisationId: 77, resourceId: 9,
      bookingDate: futureDate(), startTime: '10:00', endTime: '11:00',
      individualSlots: [{ start: '10:00', end: '11:00' }],
      totalAmount: 100, commissionAmount: 0, clubAmount: 100,
      taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable',
      bookingType: 'private_match', paymentMethod: 'card',
      startAtUtc: '2030-01-07T08:00:00.000Z', endAtUtc: '2030-01-07T09:00:00.000Z',
      businessDate: '2030-01-07', notes: null, paymentId: 321,
      timezone: 'Africa/Cairo', lockSlots: [], lockOwner: 'owner',
    }));
    h.findById.mockResolvedValue({ ...BOOKING, payment_method: 'card' });

    await service.confirmBookingFromPrepare({ prepareId: 'prepare-1', paymentId: 321 }, USER_ID);

    const linkCall = h.pool.execute.mock.calls.find((c) => String(c[0]).includes('UPDATE payment_transactions SET booking_id'));
    // The linkage writes booking_id AND reference_id (both the booking), then
    // targets the cached payment row: [bookingId, bookingId, paymentId].
    expect(linkCall?.[1]).toEqual([BOOKING_ID, BOOKING_ID, 321]);
    expect(h.conn.execute.mock.calls.some((c) => String(c[0]).includes('INSERT INTO booking_slots'))).toBe(true);
    expect(h.pool.execute.mock.calls.some((c) => String(c[0]).includes('SELECT timezone FROM branches'))).toBe(true);
    expect(h.pool.execute.mock.calls.some((c) => String(c[0]).includes('SELECT id, payment_status FROM payment_transactions'))).toBe(true);
    expect(h.persistPaymentStatus).toHaveBeenCalledWith(BOOKING_ID, 'paid');
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.redisDel).toHaveBeenCalledWith('booking:prepare:prepare-1');
  });

  it('does not roll back the committed booking when post-commit linking fails', async () => {
    h.redisGet.mockResolvedValue(JSON.stringify({
      userId: USER_ID, branchId: 7, organisationId: 77, resourceId: 9,
      bookingDate: futureDate(), startTime: '10:00', endTime: '11:00',
      individualSlots: [{ start: '10:00', end: '11:00' }],
      totalAmount: 100, commissionAmount: 0, clubAmount: 100,
      taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable',
      bookingType: 'private_match', paymentMethod: 'card',
      startAtUtc: '2030-01-07T08:00:00.000Z', endAtUtc: '2030-01-07T09:00:00.000Z',
      businessDate: '2030-01-07', notes: null, paymentId: 321,
      timezone: 'Africa/Cairo', lockSlots: [], lockOwner: 'owner',
    }));
    h.findById.mockResolvedValue({ ...BOOKING, payment_method: 'card' });
    h.pool.execute.mockImplementation(async (sql: any) => {
      if (String(sql).includes('UPDATE payment_transactions SET booking_id')) throw new Error('link failed');
      return defaultPoolExecute(sql);
    });

    await expect(service.confirmBookingFromPrepare({ prepareId: 'prepare-2', paymentId: 321 }, USER_ID))
      .rejects.toThrow('link failed');

    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('BookingService — cancellation transaction ordering', () => {
  it('commits the operational cancel before COD settlement and releases once', async () => {
    const settle = vi.spyOn(service as any, '_settleCODCancellation').mockResolvedValue(undefined);

    await service.cancelBooking(BOOKING_ID, USER_ID, 'user request');

    expect(h.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.commandExecute).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(h.conn.commit.mock.invocationCallOrder[0])
      .toBeLessThan(settle.mock.invocationCallOrder[0]);
  });

  it('rolls back when the operational cancel fails and never settles', async () => {
    const settle = vi.spyOn(service as any, '_settleCODCancellation').mockResolvedValue(undefined);
    const failure = new Error('cancel command failed');
    h.commandExecute.mockRejectedValueOnce(failure);

    await expect(service.cancelBooking(BOOKING_ID, USER_ID, 'user request')).rejects.toBe(failure);

    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(settle).not.toHaveBeenCalled();
  });

  it('does not roll back after commit when post-commit COD settlement fails', async () => {
    const settle = vi.spyOn(service as any, '_settleCODCancellation')
      .mockRejectedValueOnce(new Error('settlement failed'));

    await expect(service.cancelBooking(BOOKING_ID, USER_ID, 'user request'))
      .rejects.toThrow('settlement failed');

    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledTimes(1);
  });
});

describe('BookingService — recurring series persistence', () => {
  it('checks occurrence idempotency and writes slots through the repository on one connection', async () => {
    vi.spyOn(service as any, 'priceRecurringOccurrences').mockResolvedValue([{
      date: '2030-01-07', totalAmount: 100, commissionAmount: 0, clubAmount: 100,
      taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable',
    }]);
    vi.spyOn(service as any, 'describeRecurringSeries').mockResolvedValue({ id: 900 });

    await service.createRecurringSeries({
      branchId: 7, resourceId: 9, startDate: '2030-01-07', endDate: '2030-01-07',
      weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '10:00', endTime: '11:00',
      playerUserId: USER_ID, idempotencyKey: 'wave-b-series',
    } as any, USER_ID);

    expect(h.pool.execute.mock.calls.some((c) => String(c[0]).includes('FROM branches'))).toBe(true);
    expect(h.pool.execute.mock.calls.some((c) => String(c[0]).includes('deleted_at IS NULL'))).toBe(true);
    expect(h.conn.execute.mock.calls.some((c) => String(c[0]).includes('WHERE series_id = ? AND booking_date = ?'))).toBe(true);

    const slotCall = h.conn.execute.mock.calls.find((c) => String(c[0]).includes('INSERT INTO booking_slots'));
    expect(slotCall?.[1]).toEqual([ BOOKING_ID, 9, '2030-01-07', '10:00', '11:00' ]);
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('BookingService — CZ033-UAT-001 direct card create guard (V2)', () => {
  it('rejects a direct card create before any DB write, slot lock or gateway call', async () => {
    h.featureFlag = true;

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
      idempotencyKey: 'test-booking-key-1',
    } as any, USER_ID)).rejects.toThrow(/prepared first/i);

    expect(h.pool.execute).not.toHaveBeenCalled();
    expect(h.conn.execute).not.toHaveBeenCalled();
    expect(h.acquireAll).not.toHaveBeenCalled();
    expect(h.createBookingRow).not.toHaveBeenCalled();
    expect(h.commandExecute).not.toHaveBeenCalled();
    expect(h.charge).not.toHaveBeenCalled();
  });

  it('rejects a direct online create on the same guard', async () => {
    h.featureFlag = true;

    await expect(service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'online',
    } as any, USER_ID)).rejects.toThrow(/prepared first/i);

    expect(h.commandExecute).not.toHaveBeenCalled();
    expect(h.charge).not.toHaveBeenCalled();
  });

  it('still accepts a cash booking on the V2 path', async () => {
    h.featureFlag = true;
    h.commandExecute.mockResolvedValue({ status: 'processed', data: { bookingId: BOOKING_ID, publicId: 'pub' } });

    const result = await service.createBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'cash',
    } as any, USER_ID);

    expect((result as any).id).toBe(BOOKING_ID);
    // create + cash confirm both go through the command pipeline.
    expect(h.commandExecute).toHaveBeenCalledTimes(2);
    expect(h.charge).not.toHaveBeenCalled();
  });

  it('prepares a card booking with the canonical court amount and returns payment instructions', async () => {
    h.featureFlag = true;
    h.reserveGatewayOperation.mockResolvedValueOnce({ created: true, paymentId: 321, traceId: 'trace-321' });
    h.executeReservedGatewayOperation.mockResolvedValueOnce({
      success: true, paymentId: 321, clientSecret: 'cs_test', intentionId: 'int_321',
    });
    // B38-F1-05 — the resource row lock (first connection query) succeeds; the
    // guard read then returns no attempts.
    h.conn.execute.mockResolvedValueOnce([[{ id: 9 }], []]);

    const res = await service.prepareGatewayBooking({
      branchId: 7, resourceId: 9, bookingType: 'private_match', bookingDate: futureDate(),
      startTime: '10:00', endTime: '11:00', paymentMethod: 'card',
    } as any, USER_ID);

    expect(h.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.reserveGatewayOperation).toHaveBeenCalledWith(USER_ID, expect.objectContaining({
      referenceType: 'booking_prepare',
      amount: 100, // pricingEngine.calculatePrice → totalPrice (court only)
      currency: 'EGP',
      paymentMethod: 'card',
      referenceId: expect.any(Number),
    }), 'intention', expect.anything());
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.createIntention).not.toHaveBeenCalled();
    expect(res).toEqual(expect.objectContaining({ clientSecret: 'cs_test', paymentId: 321 }));
    expect(res.prepareId).toBeTruthy();
  });
});
