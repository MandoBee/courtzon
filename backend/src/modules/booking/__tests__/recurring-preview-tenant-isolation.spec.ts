import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Phase 1F-8 — recurring PREVIEW tenant isolation.
 *
 * SAFETY: the real BookingService runs, but the DB pool, repositories, Redis,
 * the event bus and the org-access helpers are mocked. No MySQL connection is
 * used and no transaction/payment/gateway call is possible.
 */

const h = vi.hoisted(() => ({
  isPlatformAdmin: vi.fn(async () => false),
  canAccessBranch: vi.fn(async () => true),
  findBranch: vi.fn(),
  findResource: vi.fn(),
  checkAvailability: vi.fn(async () => true),
  priceRecurring: vi.fn(),
  altCourts: vi.fn(),
  altTimes: vi.fn(),
}));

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
    getConnection: vi.fn(),
  }),
}));
vi.mock('../../../database/database.transaction.js', () => ({
  isInTransaction: () => false,
  withTransaction: async (fn: any) => fn({}),
  runProvidedTransaction: async (_conn: any, callback: any) => callback(),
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
    create: vi.fn(),
    findBySeries: vi.fn(),
    findPlayerUserIdsByOrgIds: vi.fn(),
    findById: vi.fn(),
    findByUser: vi.fn(),
    findByOrganisation: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: {
    create: vi.fn(),
    findByIdempotencyKey: vi.fn(),
    findById: vi.fn(),
    updateStatus: vi.fn(),
    listByOrg: vi.fn(async () => []),
  },
  weekdayNumbersToSet: vi.fn(() => new Set(['mon'])),
  weekdaySetToNumbers: vi.fn(() => [1]),
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: { getUserRoles: vi.fn(), getUserPermissionKeys: vi.fn(), listUsers: vi.fn() },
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
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: vi.fn() } }));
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

const ORG_B = 20;
const BRANCH_A = 11;
const BRANCH_B = 77;
const RES_A = 101;
const RES_B = 102;
const OTHER_BRANCH = 999;
const ACTOR_A = 5;

const DATE = '2030-01-07';
const TZ_SENTINEL = 'SECRET_TENANT_TIMEZONE';
const RESOURCE_SENTINEL = 'SECRET_TENANT_RESOURCE';
const PRICE_SENTINEL = 987654;
const ALT_COURT_SENTINEL = 'SECRET_ALTERNATIVE_COURT';
const ALT_TIME_SENTINEL = 'SECRET_ALTERNATIVE_TIME';

function previewInput(overrides: Record<string, unknown> = {}): any {
  return {
    branchId: BRANCH_B,
    resourceId: RES_B,
    weekdays: [1],
    startDate: DATE,
    endDate: DATE,
    startTime: '10:00',
    endTime: '11:00',
    ...overrides,
  };
}

function expectNoSensitiveRead() {
  expect(h.findResource).not.toHaveBeenCalled();
  expect(h.priceRecurring).not.toHaveBeenCalled();
  expect(h.checkAvailability).not.toHaveBeenCalled();
  expect(h.altCourts).not.toHaveBeenCalled();
  expect(h.altTimes).not.toHaveBeenCalled();
  expect(TimeEngine.generateWeeklyOccurrences).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();

  h.isPlatformAdmin.mockResolvedValue(false);
  h.canAccessBranch.mockResolvedValue(true);
  h.checkAvailability.mockResolvedValue(true);
  h.findBranch.mockResolvedValue([{ id: BRANCH_B, organisation_id: ORG_B, timezone: TZ_SENTINEL }]);
  h.findResource.mockResolvedValue({ id: RES_B, branch_id: BRANCH_B, name: RESOURCE_SENTINEL });
  h.priceRecurring.mockResolvedValue([{
    date: DATE, totalAmount: PRICE_SENTINEL, commissionAmount: 0, clubAmount: PRICE_SENTINEL,
    taxRate: 0, taxRateId: null, taxAmount: 0, taxTreatment: 'taxable',
  }]);
  h.altCourts.mockResolvedValue([{ id: 777, name: ALT_COURT_SENTINEL, sport_name: 'sport' }]);
  h.altTimes.mockResolvedValue([{ startTime: ALT_TIME_SENTINEL, endTime: '13:00' }]);

  vi.spyOn(bookingDataRepository, 'findBranchOrganisationTimezone').mockImplementation(h.findBranch as any);
  vi.spyOn(TimeEngine, 'generateWeeklyOccurrences').mockReturnValue([
    { date: DATE, startTime: '10:00', endTime: '11:00' },
  ] as any);
  vi.spyOn(BookingService, 'day8SeriesMinDate').mockResolvedValue('2000-01-01');
  vi.spyOn(service as any, 'priceRecurringOccurrences').mockImplementation(h.priceRecurring as any);
  vi.spyOn(service as any, 'findAlternativeCourts').mockImplementation(h.altCourts as any);
  vi.spyOn(service as any, 'findAlternativeTimes').mockImplementation(h.altTimes as any);
});

describe('Phase 1F-8 — recurring preview tenant isolation', () => {
  it('1 — same-tenant authorized actor can preview successfully with unchanged response shape', async () => {
    const result = await service.previewRecurringSeries(
      previewInput({ userId: 999, organisationId: 999, isPlatformAdmin: true }), ACTOR_A,
    );

    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_B);
    expect(h.isPlatformAdmin).toHaveBeenCalledWith(ACTOR_A);
    expect(result).toMatchObject({
      timezone: TZ_SENTINEL,
      count: 1,
      seriesTotal: PRICE_SENTINEL,
      first: { date: DATE, startTime: '10:00', endTime: '11:00' },
    });
    expect(result.occurrences[0]).toMatchObject({
      status: 'available',
      pricing: { totalAmount: PRICE_SENTINEL },
    });
  });

  it('2 — cross-tenant actor is denied', async () => {
    h.isPlatformAdmin.mockResolvedValue(false);
    h.canAccessBranch.mockResolvedValue(false);

    await expect(service.previewRecurringSeries(previewInput(), ACTOR_A))
      .rejects.toMatchObject({ statusCode: 403, errorCode: 'FORBIDDEN' });

    expect(h.isPlatformAdmin).toHaveBeenCalledWith(ACTOR_A);
    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_B);
  });

  it('3 — cross-tenant denial happens before resource lookup and sensitive calculations', async () => {
    h.canAccessBranch.mockResolvedValue(false);

    await expect(service.previewRecurringSeries(previewInput(), ACTOR_A)).rejects.toThrow(/Not authorized/i);

    expect(h.findBranch).toHaveBeenCalledWith(BRANCH_B);
    expectNoSensitiveRead();
  });

  it('4 — denial response contains no timezone, price, availability, alternative court or time', async () => {
    h.canAccessBranch.mockResolvedValue(false);

    let error: any;
    try {
      await service.previewRecurringSeries(previewInput(), ACTOR_A);
      throw new Error('preview should have been rejected');
    } catch (err) {
      error = err;
    }

    expect(error.statusCode).toBe(403);
    const serialized = JSON.stringify({ message: error.message, details: error.details });
    for (const secret of [
      TZ_SENTINEL, RESOURCE_SENTINEL, String(PRICE_SENTINEL),
      ALT_COURT_SENTINEL, ALT_TIME_SENTINEL, 'available', 'conflict',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expectNoSensitiveRead();
  });

  it('5 — missing or invalid actor identity is denied before any branch or resource read', async () => {
    for (const actor of [undefined, null, 0, -1, NaN]) {
      await expect(service.previewRecurringSeries(previewInput(), actor as any))
        .rejects.toThrow(/authenticated actor/i);
    }
    expect(h.findBranch).not.toHaveBeenCalled();
    expect(h.canAccessBranch).not.toHaveBeenCalled();
    expectNoSensitiveRead();
  });

  it('6 — nonexistent and inaccessible branches produce externally identical denials before sensitive reads', async () => {
    const observable = (error: any) => ({
      statusCode: error.statusCode,
      errorCode: error.errorCode,
      message: error.message,
      code: error.code,
      details: error.details,
    });

    h.findBranch.mockResolvedValue([]);
    let missingBranchError: any;
    try {
      await service.previewRecurringSeries(previewInput({ branchId: OTHER_BRANCH }), ACTOR_A);
      throw new Error('missing branch should have been rejected');
    } catch (err) {
      missingBranchError = err;
    }
    expect(missingBranchError).toMatchObject({ statusCode: 403, errorCode: 'FORBIDDEN' });
    expect(missingBranchError.message).toMatch(/Not authorized to preview/i);
    expect(h.canAccessBranch).not.toHaveBeenCalled();
    expectNoSensitiveRead();

    vi.clearAllMocks();
    h.findBranch.mockResolvedValue([{ id: BRANCH_B, organisation_id: ORG_B, timezone: TZ_SENTINEL }]);
    h.canAccessBranch.mockResolvedValue(false);
    let foreignBranchError: any;
    try {
      await service.previewRecurringSeries(previewInput(), ACTOR_A);
      throw new Error('foreign branch should have been rejected');
    } catch (err) {
      foreignBranchError = err;
    }
    expect(foreignBranchError).toMatchObject({ statusCode: 403, errorCode: 'FORBIDDEN' });
    expect(observable(foreignBranchError)).toEqual(observable(missingBranchError));
    expect(h.findBranch).toHaveBeenCalledWith(BRANCH_B);
    expectNoSensitiveRead();
  });

  it('7 — platform admin can preview according to the existing policy', async () => {
    h.isPlatformAdmin.mockResolvedValue(true);
    h.canAccessBranch.mockResolvedValue(false);

    const result = await service.previewRecurringSeries(previewInput(), ACTOR_A);

    expect(h.isPlatformAdmin).toHaveBeenCalledWith(ACTOR_A);
    expect(h.canAccessBranch).not.toHaveBeenCalled();
    expect(h.findResource).toHaveBeenCalledWith(RES_B);
    expect(result.seriesTotal).toBe(PRICE_SENTINEL);
  });

  it('10 — authorized conflict preview still returns alternative courts and times unchanged', async () => {
    h.checkAvailability.mockResolvedValue(false);

    const withCourts = await service.previewRecurringSeries(previewInput(), ACTOR_A);
    expect(withCourts.occurrences[0]).toMatchObject({
      status: 'conflict',
      alternativeCourts: [{ name: ALT_COURT_SENTINEL }],
      alternativeTimes: [],
    });
    expect(h.altTimes).not.toHaveBeenCalled();

    h.altCourts.mockResolvedValue([]);
    const withTimes = await service.previewRecurringSeries(previewInput(), ACTOR_A);
    expect(withTimes.occurrences[0]).toMatchObject({
      status: 'conflict',
      alternativeCourts: [],
      alternativeTimes: [{ startTime: ALT_TIME_SENTINEL }],
    });
    expect(h.altTimes).toHaveBeenCalled();
  });

  it('11 — a resource from a different branch is still rejected by the existing check', async () => {
    h.findBranch.mockResolvedValue([{ id: BRANCH_A, organisation_id: ORG_B, timezone: TZ_SENTINEL }]);
    h.findResource.mockResolvedValue({ id: RES_B, branch_id: BRANCH_B, name: RESOURCE_SENTINEL });

    await expect(service.previewRecurringSeries(
      previewInput({ branchId: BRANCH_A, resourceId: RES_B }), ACTOR_A,
    )).rejects.toThrow(/does not belong to the selected branch/i);

    expect(h.canAccessBranch).toHaveBeenCalledWith(ACTOR_A, BRANCH_A);
    expect(h.priceRecurring).not.toHaveBeenCalled();
  });
});
