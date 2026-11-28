import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Phase 1F-1 — recurring series CREATION tenant isolation.
 *
 * SAFETY: the real BookingService runs, but the DB pool, repositories, Redis,
 * the event bus and the org-access helpers are mocked. No MySQL connection is
 * used for data access and no transaction write reaches a real database.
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
  return {
    conn,
    emit: vi.fn(async () => undefined),
    seriesCreate: vi.fn(async () => 900),
    bookingCreate: vi.fn(async () => 501),
    checkAvailability: vi.fn(async () => true),
    findByIdempotencyKey: vi.fn(async () => undefined),
    findSeriesOccurrenceId: vi.fn(async () => []),
    isPlatformAdmin: vi.fn(async () => false),
    canAccessBranch: vi.fn(async () => true),
    findResource: vi.fn(),
    findBranch: vi.fn(),
    findPlayer: vi.fn(),
    insertSlots: vi.fn(async () => undefined),
  };
});

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'not-a-real-password'; process.env.DB_NAME = 'not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379';
});

vi.mock('../../../config/env.js', () => ({
  env: {
    NODE_ENV: 'test', REDIS_HOST: '127.0.0.1', REDIS_PORT: 6379, REDIS_DB: 0,
    DB_HOST: '127.0.0.1', DB_PORT: 3306, DB_USER: 'root', DB_PASSWORD: 'test', DB_NAME: 'courtzon_test',
  },
}));
vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: vi.fn(async () => [[], []] as any),
    query: vi.fn(async () => [[], []] as any),
    getConnection: vi.fn(async () => h.conn),
  }),
}));
vi.mock('../../../database/database.transaction.js', () => ({
  isInTransaction: () => false,
  withTransaction: async (fn: any) => fn(h.conn),
  runProvidedTransaction: async (conn: any, callback: any) => {
    await conn.beginTransaction();
    try {
      const result = await callback();
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  },
}));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn(), incr: vi.fn(), expire: vi.fn(), on: vi.fn(), quit: vi.fn() }),
  closeRedisClient: vi.fn(),
}));
vi.mock('../infrastructure/redis/redis-lock.js', () => ({
  createLockOwner: () => 'test-token',
  redisLock: { acquire: vi.fn(), release: vi.fn(), acquireAll: vi.fn(), releaseAll: vi.fn() },
}));
vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: {
    checkSlotAvailability: h.checkAvailability,
    create: h.bookingCreate,
    findBySeries: vi.fn(),
    findPlayerUserIdsByOrgIds: vi.fn(),
    findById: vi.fn(),
    findByUser: vi.fn(),
    findByOrganisation: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: {
    create: h.seriesCreate,
    findByIdempotencyKey: h.findByIdempotencyKey,
    findById: vi.fn(),
    updateStatus: vi.fn(),
    listByOrg: vi.fn(async () => []),
  },
  weekdayNumbersToSet: vi.fn(() => new Set(['mon'])),
  weekdaySetToNumbers: vi.fn(() => [1]),
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getUserRoles: vi.fn(async () => [{ role_slug: 'org_admin' }]),
    getUserPermissionKeys: vi.fn(async () => ['org.bookings.manage']),
    listUsers: vi.fn(),
  },
}));
vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({
  resourceRepository: { findById: h.findResource },
}));
vi.mock('../domain/pricing-engine.js', () => ({
  pricingEngine: { calculatePrice: vi.fn() },
  PricingEngine: { sumOccurrenceTotals: (xs: any[]) => xs.reduce((a, b) => a + Number(b || 0), 0) },
}));
vi.mock('../../financial/application/commission.service.js', () => ({ commissionService: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({ transactionRepository: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: h.emit } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({ isFeatureEnabled: vi.fn(() => false), setFeatureFlag: vi.fn() }));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }),
}));
vi.mock('../../payment/application/payment.service.js', () => ({ paymentService: {} }));
vi.mock('./recurring-payment.service.js', () => ({ loadSeriesPayment: vi.fn() }));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: h.isPlatformAdmin,
  canAccessBranch: h.canAccessBranch,
  canAccessOrganisation: vi.fn(async () => false),
  findAccessibleOrgIds: vi.fn(async () => []),
  findAccessibleBranchIds: vi.fn(async () => []),
  hasGlobalPermission: vi.fn(async () => false),
}));

import { BookingService } from '../application/booking.service.js';
import { bookingDataRepository } from '../infrastructure/repositories/booking-data.repository.js';
import { TimeEngine } from '../../time/index.js';

const service = new BookingService();

const ORG_A = 10;
const ORG_B = 20;
const BRANCH_A = 11;
const BRANCH_B = 77;
const RES_A = 101;
const RES_B = 102;
const OTHER_BRANCH = 999;
const ACTOR_A = 5;
const PLAYER = 501;

function seriesInput(overrides: Record<string, unknown> = {}): any {
  return {
    branchId: BRANCH_B,
    resourceId: RES_B,
    weekdays: [1],
    startDate: '2030-01-07',
    endDate: '2030-01-28',
    startTime: '10:00',
    endTime: '11:00',
    playerUserId: PLAYER,
    resolutions: [],
    ...overrides,
  };
}

/** No series, booking, slot, event or transaction commit may have happened. */
function expectNoWrite() {
  expect(h.conn.beginTransaction).not.toHaveBeenCalled();
  expect(h.conn.commit).not.toHaveBeenCalled();
  expect(h.seriesCreate).not.toHaveBeenCalled();
  expect(h.bookingCreate).not.toHaveBeenCalled();
  expect(h.insertSlots).not.toHaveBeenCalled();
  expect(h.emit).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();

  h.isPlatformAdmin.mockResolvedValue(false);
  h.canAccessBranch.mockResolvedValue(true);
  h.checkAvailability.mockResolvedValue(true);
  h.findByIdempotencyKey.mockResolvedValue(undefined);
  h.findSeriesOccurrenceId.mockResolvedValue([]);
  h.findBranch.mockResolvedValue([{ id: BRANCH_B, organisation_id: ORG_B, timezone: 'Africa/Cairo' }]);
  h.findPlayer.mockResolvedValue([{ id: PLAYER }]);
  h.findResource.mockResolvedValue({ id: RES_B, branch_id: BRANCH_B });

  vi.spyOn(bookingDataRepository, 'findBranchOrganisationTimezone').mockImplementation(h.findBranch as any);
  vi.spyOn(bookingDataRepository, 'findActivePlayerById').mockImplementation(h.findPlayer as any);
  vi.spyOn(bookingDataRepository, 'findSeriesOccurrenceId').mockImplementation(h.findSeriesOccurrenceId as any);
  vi.spyOn(bookingDataRepository, 'insertBookingSlots').mockImplementation(h.insertSlots as any);

  vi.spyOn(TimeEngine, 'generateWeeklyOccurrences').mockReturnValue([
    { date: '2030-01-07', startTime: '10:00', endTime: '11:00' },
  ] as any);
  vi.spyOn(BookingService, 'day8SeriesMinDate').mockResolvedValue('2000-01-01');
  vi.spyOn(service as any, 'buildPlannedOccurrences').mockResolvedValue([
    { date: '2030-01-07', startTime: '10:00', endTime: '11:00', courtId: RES_B },
  ]);
  vi.spyOn(service as any, 'priceRecurringOccurrences').mockResolvedValue([
    { date: '2030-01-07', totalAmount: 100, commissionAmount: 0, clubAmount: 100, taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable' },
  ]);
  vi.spyOn(service as any, 'resourceMapForPlanned').mockResolvedValue(
    new Map([[RES_B, { id: RES_B, opening_time: '08:00', closing_time: '22:00', slot_duration: 60 }]]),
  );
  vi.spyOn(service, 'describeRecurringSeries').mockResolvedValue({
    seriesId: 900, organisationId: ORG_B, occurrenceCount: 1, seriesTotal: 100,
  } as any);
});

describe('Phase 1F-1 — recurring series creation tenant isolation', () => {
  it('A — org A actor with booking-management permission cannot create in org B branch; no write occurs', async () => {
    h.canAccessBranch.mockResolvedValue(false);

    await expect(service.createRecurringSeries(seriesInput(), ACTOR_A)).rejects.toThrow(/Not authorized/i);

    // The permission gate passed, the branch was resolved from persisted data,
    // and the canonical branch-access check was reached BEFORE any resource read.
    expect(h.findBranch).toHaveBeenCalledWith(BRANCH_B);
    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_B);
    expect(h.findResource).not.toHaveBeenCalled();
    expectNoWrite();
  });

  it('B — authorized actor can still create a series in an accessible branch', async () => {
    h.findBranch.mockResolvedValue([{ id: BRANCH_A, organisation_id: ORG_A, timezone: 'Africa/Cairo' }]);
    h.findResource.mockResolvedValue({ id: RES_A, branch_id: BRANCH_A });

    const result = await service.createRecurringSeries(
      seriesInput({ branchId: BRANCH_A, resourceId: RES_A }), ACTOR_A,
    );

    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_A);
    expect(result).toMatchObject({ seriesId: 900 });
    expect(h.seriesCreate).toHaveBeenCalledTimes(1);
    expect(h.bookingCreate).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
  });

  it('C — missing or invalid actor identity is rejected before any data access or write', async () => {
    for (const actor of [undefined, null, 0, -1, NaN]) {
      await expect(service.createRecurringSeries(seriesInput(), actor as any)).rejects.toThrow(/authenticated actor/i);
    }
    expect(h.findBranch).not.toHaveBeenCalled();
    expect(h.canAccessBranch).not.toHaveBeenCalled();
    expectNoWrite();
  });

  it('D — invalid branch is rejected before any write', async () => {
    h.findBranch.mockResolvedValue([]);

    await expect(service.createRecurringSeries(seriesInput({ branchId: OTHER_BRANCH }), ACTOR_A))
      .rejects.toThrow(/Branch/);

    expect(h.canAccessBranch).not.toHaveBeenCalled();
    expectNoWrite();
  });

  it('D — inaccessible branch is rejected before any transaction begins', async () => {
    h.canAccessBranch.mockResolvedValue(false);

    await expect(service.createRecurringSeries(seriesInput(), ACTOR_A)).rejects.toThrow(/Not authorized/i);

    expect(h.findBranch).toHaveBeenCalledWith(BRANCH_B);
    expectNoWrite();
  });

  it('E — resource belonging to a different branch is rejected before any write', async () => {
    h.findBranch.mockResolvedValue([{ id: BRANCH_A, organisation_id: ORG_A, timezone: 'Africa/Cairo' }]);
    h.findResource.mockResolvedValue({ id: RES_B, branch_id: BRANCH_B });

    await expect(service.createRecurringSeries(
      seriesInput({ branchId: BRANCH_A, resourceId: RES_B }), ACTOR_A,
    )).rejects.toThrow(/does not belong to the selected branch/i);

    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_A);
    expectNoWrite();
  });

  it('platform-admin access path is preserved', async () => {
    h.isPlatformAdmin.mockResolvedValue(true);
    h.canAccessBranch.mockResolvedValue(false);

    const result = await service.createRecurringSeries(seriesInput(), ACTOR_A);

    expect(result).toMatchObject({ seriesId: 900 });
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
  });
});
