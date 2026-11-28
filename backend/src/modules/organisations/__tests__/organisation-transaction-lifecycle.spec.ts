import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Organisation subscription lifecycle regression guards.
 *
 * SAFETY: getPool and repositories are mocked. No database, Docker, migration,
 * seed or Live environment is accessed. These specs pin commit/rollback/release
 * counts around post-commit failures without changing business outcomes.
 */
vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'courtzon2026'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379'; process.env.PORT = '3001';
});

const conn = vi.hoisted(() => ({
  beginTransaction: vi.fn(async () => undefined),
  commit: vi.fn(async () => undefined),
  rollback: vi.fn(async () => undefined),
  release: vi.fn(() => undefined),
}));
const getConnection = vi.hoisted(() => vi.fn(async () => conn));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ getConnection, execute: vi.fn(), query: vi.fn() }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: vi.fn(), on: vi.fn() },
}));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: vi.fn(), close: vi.fn() },
}));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({
  transactionRepository: { createTransaction: vi.fn() },
}));

const adminRepo = vi.hoisted(() => ({
  findPendingSubscription: vi.fn(),
  countOtherSubscriptions: vi.fn(),
  findActiveOrSuspendedSubscription: vi.fn(),
  findPlanForAssignment: vi.fn(),
  findPlanFeatureRowsForSnapshot: vi.fn(),
  findPlanRateRowsForSnapshot: vi.fn(),
}));
vi.mock('../infrastructure/repositories/organisation-admin.repository.js', () => ({
  organisationAdminRepository: adminRepo,
}));

const activation = vi.hoisted(() => ({
  buildPlanSnapshot: vi.fn(),
  writeActiveSubscription: vi.fn(),
}));
vi.mock('../application/subscription-activation.service.js', () => activation);

const currentSub = vi.hoisted(() => ({ clearSubscriptionCache: vi.fn() }));
vi.mock('../application/current-subscription.service.js', () => currentSub);

import { OrganisationService } from '../application/organisation.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  adminRepo.findPendingSubscription.mockResolvedValue([
    { id: 12, plan_id: 3, billing_cycle: 'monthly', plan_name: 'Pro' },
  ]);
  adminRepo.countOtherSubscriptions.mockResolvedValue([{ cnt: 0 }]);
  activation.buildPlanSnapshot.mockResolvedValue({ isUnlimited: false, snapshot: { planName: 'Pro' } });
  activation.writeActiveSubscription.mockResolvedValue({ startDate: '2026-01-01', endDate: '2026-02-01' });
});

describe('OrganisationService subscription transaction lifecycle', () => {
  it('does not roll back a committed activation when the post-commit read fails', async () => {
    adminRepo.countOtherSubscriptions.mockRejectedValueOnce(new Error('post-commit read failed'));

    await expect(new OrganisationService().activateSubscription(7))
      .rejects.toThrow('post-commit read failed');

    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back exactly once when a pre-commit write fails', async () => {
    activation.writeActiveSubscription.mockRejectedValueOnce(new Error('write failed'));

    await expect(new OrganisationService().activateSubscription(7))
      .rejects.toThrow('write failed');

    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});
