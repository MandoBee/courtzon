import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CZ-048 / P4-02 — Recurring series tenant isolation.
 *
 * The real BookingService runs; repositories, the DB pool, Redis, the event bus
 * and the org-access helpers are mocked. No database row is read or mutated.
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
    findBySeries: vi.fn(),
    findPlayerUserIdsByOrgIds: vi.fn(),
    findSeriesById: vi.fn(),
    updateSeriesStatus: vi.fn(),
    listUsers: vi.fn(),
    cancelBooking: vi.fn(),
    isPlatformAdmin: vi.fn(),
    canAccessBranch: vi.fn(),
    findAccessibleOrgIds: vi.fn(),
    canAccessOrganisation: vi.fn(),
    loadSeriesPayment: vi.fn(),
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
vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../../../database/database.transaction.js', () => ({
  isInTransaction: () => false,
  withTransaction: async (fn: any) => fn(h.conn),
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
    findBySeries: h.findBySeries,
    findPlayerUserIdsByOrgIds: h.findPlayerUserIdsByOrgIds,
    canAccessOrganisation: h.canAccessOrganisation,
    findById: vi.fn(),
    findByUser: vi.fn(),
    findByOrganisation: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: {
    findById: h.findSeriesById,
    findByIdempotencyKey: vi.fn(async () => undefined),
    updateStatus: h.updateSeriesStatus,
    listByOrg: vi.fn(async () => []),
    create: vi.fn(async () => 900),
  },
  weekdayNumbersToSet: vi.fn(() => new Set(['mon'])),
  weekdaySetToNumbers: vi.fn(() => [1]),
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getUserRoles: vi.fn(async () => [{ role_slug: 'org_admin' }]),
    getUserPermissionKeys: vi.fn(async () => ['org.bookings.manage']),
    listUsers: h.listUsers,
  },
}));
vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({ resourceRepository: {} }));
vi.mock('../domain/pricing-engine.js', () => ({
  pricingEngine: { calculatePrice: vi.fn() },
  PricingEngine: { sumOccurrenceTotals: (xs: any[]) => xs.reduce((a, b) => a + Number(b || 0), 0) },
}));
vi.mock('../../financial/application/commission.service.js', () => ({ commissionService: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({ transactionRepository: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: h.emit } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: h.commandExecute } }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({ isFeatureEnabled: vi.fn(() => false), setFeatureFlag: vi.fn() }));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }),
}));
vi.mock('../../payment/application/payment.service.js', () => ({ paymentService: {} }));
vi.mock('./recurring-payment.service.js', () => ({ loadSeriesPayment: h.loadSeriesPayment }));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: h.isPlatformAdmin,
  canAccessBranch: h.canAccessBranch,
  canAccessOrganisation: h.canAccessOrganisation,
  findAccessibleOrgIds: h.findAccessibleOrgIds,
  findAccessibleBranchIds: vi.fn(async () => []),
  hasGlobalPermission: vi.fn(async () => false),
}));

import { BookingService } from '../application/booking.service.js';

const service = new BookingService();
const ORG_A = 10;
const ORG_B = 20;
const BRANCH_B = 77;
const ACTOR_A = 5;
const ADMIN = 1;
const SERIES_ID = 900;

const SERIES_B = {
  id: SERIES_ID,
  organisationId: ORG_B,
  branchId: BRANCH_B,
  resourceId: 9,
  createdBy: 99,
  recurrenceType: 'weekly',
  weekdays: new Set(['mon']),
  startDate: new Date('2030-01-07T00:00:00Z'),
  endDate: new Date('2030-01-28T00:00:00Z'),
  startTime: '10:00:00',
  endTime: '11:00:00',
  timezone: 'Africa/Cairo',
  status: 'active',
};

const OCCURRENCE = {
  id: 501, user_id: 888, total_amount: 100, tax_amount: 0, commission_amount: 0,
  club_amount: 100, tax_rate: 0, tax_treatment: 'taxable',
  booking_date: '2030-01-07', start_time: '10:00:00', end_time: '11:00:00',
  booking_status: 'confirmed', start_at_utc: '2030-01-07 08:00:00',
};

beforeEach(() => {
  vi.clearAllMocks();
  h.findSeriesById.mockResolvedValue({ ...SERIES_B });
  h.findBySeries.mockResolvedValue([{ ...OCCURRENCE }]);
  h.updateSeriesStatus.mockResolvedValue(true);
  h.loadSeriesPayment.mockResolvedValue(null);
  h.emit.mockResolvedValue(undefined);
  h.isPlatformAdmin.mockResolvedValue(false);
  h.canAccessBranch.mockResolvedValue(false);
  h.canAccessOrganisation.mockResolvedValue(false);
  h.findAccessibleOrgIds.mockResolvedValue([ORG_A]);
  h.cancelBooking.mockResolvedValue({ id: 501 });
  vi.spyOn(service, 'cancelBooking').mockImplementation(h.cancelBooking as any);
});

describe('CZ-048 — recurring series detail authorization', () => {
  it('org A cannot read org B series; no booking/financial data is loaded', async () => {
    await expect(service.describeRecurringSeries(SERIES_ID, ACTOR_A)).rejects.toThrow(/Not authorized/);
    expect(h.findBySeries).not.toHaveBeenCalled();
    expect(h.loadSeriesPayment).not.toHaveBeenCalled();
  });

  it('authorized actor can read a series in its own branch', async () => {
    h.canAccessBranch.mockResolvedValue(true);
    const result = await service.describeRecurringSeries(SERIES_ID, ACTOR_A);
    expect(result.seriesGross).toBe(100);
    expect(h.findBySeries).toHaveBeenCalledWith(SERIES_ID);
  });

  it('platform admin keeps access to any series', async () => {
    h.isPlatformAdmin.mockResolvedValue(true);
    const result = await service.describeRecurringSeries(SERIES_ID, ADMIN);
    expect(result.organisationId).toBe(ORG_B);
    expect(h.findBySeries).toHaveBeenCalledWith(SERIES_ID);
  });
});

describe('CZ-048 — recurring cancellation authorization', () => {
  it('cross-organization cancellation is rejected before any mutation', async () => {
    await expect(service.cancelRecurringSeries(SERIES_ID, ACTOR_A)).rejects.toThrow(/Not authorized/);
    expect(h.findBySeries).not.toHaveBeenCalled();
    expect(h.cancelBooking).not.toHaveBeenCalled();
    expect(h.updateSeriesStatus).not.toHaveBeenCalled();
  });

  it('authorized cancellation still works', async () => {
    h.canAccessBranch.mockResolvedValue(true);
    const result = await service.cancelRecurringSeries(SERIES_ID, ACTOR_A);
    expect(result.seriesId).toBe(SERIES_ID);
    expect(h.updateSeriesStatus).toHaveBeenCalledWith(SERIES_ID, 'cancelled');
  });
});

describe('CZ-048 — recurring player search tenant boundary', () => {
  const PLAYERS = [
    { id: 501, full_name: 'Own Player', email: 'own@example.test', full_phone: '111', phone_number: '111' },
    { id: 888, full_name: 'Foreign Player', email: 'foreign@example.test', full_phone: '222', phone_number: '222' },
  ];

  it('cross-organization player search returns no unauthorized personal data', async () => {
    h.listUsers.mockResolvedValue({ data: PLAYERS, total: 2 });
    h.findAccessibleOrgIds.mockResolvedValue([ORG_A]);
    h.findPlayerUserIdsByOrgIds.mockResolvedValue([501]);

    const result = await service.searchRecurringPlayers('player', 20, ACTOR_A);

    expect(h.findPlayerUserIdsByOrgIds).toHaveBeenCalledWith([ORG_A]);
    expect(result.data).toEqual([expect.objectContaining({ userId: 501 })]);
    expect(JSON.stringify(result)).not.toContain('foreign@example.test');
    expect(JSON.stringify(result)).not.toContain('Foreign Player');
  });

  it('platform admin keeps the global player search', async () => {
    h.isPlatformAdmin.mockResolvedValue(true);
    h.listUsers.mockResolvedValue({ data: PLAYERS, total: 2 });
    const result = await service.searchRecurringPlayers('player', 20, ADMIN);
    expect(result.data).toHaveLength(2);
    expect(h.findPlayerUserIdsByOrgIds).not.toHaveBeenCalled();
  });
});

describe('CZ-048 — recurring list behavior is not weakened', () => {
  it('org A cannot list org B series', async () => {
    await expect(service.listRecurringSeries({ organisationId: ORG_B }, ACTOR_A)).rejects.toThrow(/Not authorized/);
  });
});
