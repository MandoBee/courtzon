import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 3 — application SQL extraction.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live
 * environment is accessed. These specs pin the SQL/parameter contracts of the
 * named business-data repositories that replaced direct application SQL.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getConnection: vi.fn(),
  emit: vi.fn(),
  add: vi.fn(),
  createTransaction: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: mocks.execute,
    query: mocks.query,
    getConnection: mocks.getConnection,
  }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({ eventBusV2: { emit: mocks.emit, on: vi.fn() } }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: mocks.add, close: vi.fn() },
}));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({
  transactionRepository: { createTransaction: mocks.createTransaction },
}));

import { organisationAdminRepository } from '../infrastructure/repositories/organisation-admin.repository.js';
import { orgPortalDataRepository } from '../infrastructure/repositories/org-portal-data.repository.js';
import { organisationCurrencyRepository } from '../infrastructure/repositories/organisation-currency.repository.js';
import { currentSubscriptionRepository } from '../infrastructure/repositories/current-subscription.repository.js';
import { subscriptionActivationRepository } from '../infrastructure/repositories/subscription-activation.repository.js';
import { subscriptionLifecycleRepository } from '../infrastructure/repositories/subscription-lifecycle.repository.js';
import { resolveOrganisationCurrency } from '../application/organisation-currency.service.js';
import {
  getCurrentSubscription,
  clearSubscriptionCache,
} from '../application/current-subscription.service.js';
import { OrganisationService } from '../application/organisation.service.js';

beforeEach(() => {
  mocks.execute.mockReset();
  mocks.query.mockReset();
  mocks.getConnection.mockReset();
  mocks.emit.mockReset();
  clearSubscriptionCache();
});

describe('organisation admin business-data repository', () => {
  it('keeps dynamic plan feature IN(...) placeholders and bind order', async () => {
    mocks.execute.mockResolvedValueOnce([[{ plan_id: 1, feature_key: 'courts' }], []]);
    const rows = await organisationAdminRepository.findPlanFeatures([1, 2]);
    expect(rows).toHaveLength(1);
    const [sql, params] = mocks.execute.mock.calls[0];
    expect(sql).toContain('WHERE spf.plan_id IN (?,?)');
    expect(sql).toContain('ORDER BY sf.sort_order ASC');
    expect(params).toEqual([1, 2]);
  });

  it('preserves unlimited-plan UPDATE field order and null coercion', async () => {
    const execute = vi.fn(async () => [[], []]);
    await organisationAdminRepository.updatePlanRow({ execute } as any, 4, {
      isUnlimited: true,
      durationMonths: 9,
    });
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toBe('UPDATE subscription_plans SET is_unlimited = ?, price_monthly = ?, price_yearly = ?, duration_months = ? WHERE id = ?');
    expect(params).toEqual([1, 0, null, null, 4]);
  });

  it('deletes sport dependants in the original transaction order', async () => {
    const execute = vi.fn(async () => [[], []]);
    await organisationAdminRepository.deleteSport({ execute } as any, 12);
    const statements = execute.mock.calls.map(([sql]: [string]) => sql);
    expect(statements).toEqual([
      expect.stringContaining('UPDATE sport_positions SET deleted_at'),
      expect.stringContaining('UPDATE resources SET sport_id = NULL'),
      expect.stringContaining('UPDATE products SET sport_id = NULL'),
      expect.stringContaining('UPDATE sports SET is_active = 0'),
      expect.stringContaining('UPDATE sports SET deleted_at = NOW()'),
    ]);
    expect(execute.mock.calls.every(([, params]: [string, any[]]) => params[0] === 12)).toBe(true);
  });

  it('keeps cancellable booking placeholder expansion', async () => {
    const execute = vi.fn(async () => [[{ id: 3 }], []]);
    const rows = await organisationAdminRepository.findCancellableBookingIds({ execute } as any, 'branch', 8);
    expect(rows).toHaveLength(1);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('WHERE branch_id = ? AND booking_status IN (');
    expect(params[0]).toBe(8);
    expect(params.length).toBeGreaterThan(1);
  });
});

describe('organisation portal data repository', () => {
  it('snapshots active subscription data through pool.execute with the original bind', async () => {
    mocks.execute.mockResolvedValueOnce([[{ plan_id: 7 }], []]);
    const rows = await orgPortalDataRepository.findActiveSubscriptionSnapshot(6);
    expect(rows[0].plan_id).toBe(7);
    const [sql, params] = mocks.execute.mock.calls[0];
    expect(sql).toContain("os.subscription_status = 'active'");
    expect(sql).toContain('ORDER BY os.created_at DESC LIMIT 1');
    expect(params).toEqual([6]);
  });

  it('loads dashboard org first via query, then the metric rows', async () => {
    mocks.query.mockResolvedValue([[{ id: 6, name: 'Club' }], []]);
    const orgRows = await orgPortalDataRepository.findDashboardOrg(6);
    expect(orgRows[0].id).toBe(6);
    expect(mocks.query.mock.calls[0][0]).toContain('FROM organisations WHERE id = ?');
    mocks.query.mockReset();
    mocks.query.mockResolvedValue([[{ cnt: 1, booking_count: 1, revenue: 10 }], []]);
    const data = await orgPortalDataRepository.loadDashboardRows(6, '2026-11-26');
    expect(data.todayStats.revenue).toBe(10);
    expect(data.branchCount.cnt).toBe(1);
    expect(mocks.query).toHaveBeenCalledTimes(11);
    expect(mocks.query.mock.calls[0][1]).toEqual([6, '2026-11-26']);
  });
});

describe('organisation currency resolver', () => {
  it('uses branch currency and skips the organisation query when present', async () => {
    mocks.execute.mockResolvedValueOnce([[{ code: 'SAR' }], []]);
    await expect(resolveOrganisationCurrency(6, 9)).resolves.toBe('SAR');
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.execute.mock.calls[0][0]).toContain('JOIN currencies c ON c.id = b.currency_id');
  });

  it('falls back to country default currency with unchanged precedence', async () => {
    mocks.execute
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ code: 'EGP' }], []]);
    await expect(resolveOrganisationCurrency(6, 9)).resolves.toBe('EGP');
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute.mock.calls[1][0]).toContain('c.default_currency AS code');
  });
});

describe('canonical subscription resolver repository', () => {
  it('uses the effective row first and falls back only in includeInactive mode', async () => {
    const sub = {
      id: 11,
      organisation_id: 6,
      plan_id: 7,
      plan_snapshot: '{}',
      subscription_status: 'active',
      end_date: null,
    };
    mocks.execute
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[sub], []])
      .mockResolvedValueOnce([[{ plan_name: 'Live Plan', is_internal: 0 }], []]);

    const result = await getCurrentSubscription(6, undefined, { includeInactive: true });
    expect(result.planName).toBe('Live Plan');
    expect(mocks.execute).toHaveBeenCalledTimes(3);
    expect(mocks.execute.mock.calls[0][0]).toContain("subscription_status IN ('active', 'pending', 'suspended')");
  });
});

describe('subscription activation repository', () => {
  it('preserves request and organisation row locks', async () => {
    const execute = vi.fn(async () => [[], []]);
    await subscriptionActivationRepository.lockUpgradeRequest({ execute } as any, 42);
    await subscriptionActivationRepository.lockOrganisation({ execute } as any, 6);
    expect(execute.mock.calls[0][0]).toBe('SELECT * FROM organisation_upgrade_requests WHERE id = ? FOR UPDATE');
    expect(execute.mock.calls[0][1]).toEqual([42]);
    expect(execute.mock.calls[1][0]).toContain('deleted_at FROM organisations WHERE id = ? FOR UPDATE');
    expect(execute.mock.calls[1][1]).toEqual([6]);
  });

  it('inserts scheduled renewals with FALSE auto_renew and ordered binds', async () => {
    const execute = vi.fn(async () => [{ insertId: 99 }, []]);
    const newId = await subscriptionActivationRepository.insertRenewalSubscription(
      { execute } as any,
      [6, 7, 'monthly', 'pending', '2026-12-01', '2027-01-01', '{}'],
    );
    expect(newId).toBe(99);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('auto_renew)\n       VALUES (?, ?, ?, ?, ?, ?, ?, FALSE)');
    expect(params).toEqual([6, 7, 'monthly', 'pending', '2026-12-01', '2027-01-01', '{}']);
  });

  it('approves with admin id before approval notes before request id', async () => {
    const execute = vi.fn(async () => [[], []]);
    await subscriptionActivationRepository.approveRequest({ execute } as any, 7, 'ok', 42);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain("status = 'approved'");
    expect(params).toEqual([7, 'ok', 42]);
  });
});

describe('subscription lifecycle repository', () => {
  it('locks due renewals with FOR UPDATE', async () => {
    const execute = vi.fn(async () => [[], []]);
    await subscriptionLifecycleRepository.findDueRenewals({ execute } as any);
    const [sql] = execute.mock.calls[0];
    expect(sql).toContain("s.subscription_status = 'pending'");
    expect(sql).toContain('FOR UPDATE');
  });

  it('expires only active subscriptions whose end_date is before today', async () => {
    const execute = vi.fn(async () => [[], []]);
    await subscriptionLifecycleRepository.findExpiringSubscriptions({ execute } as any);
    const [sql] = execute.mock.calls[0];
    expect(sql).toContain("s.subscription_status = 'active'");
    expect(sql).toContain('s.end_date < CURDATE()');
    expect(sql).not.toContain('s.end_date > CURDATE()');
  });

  it('marks reminders atomically and returns the affected-row result', async () => {
    const execute = vi.fn(async () => [{ affectedRows: 1 }, []]);
    const result = await subscriptionLifecycleRepository.markExpiryReminder(
      { execute } as any,
      7,
      3,
      '%7%',
    );
    expect(result.affectedRows).toBe(1);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('NOT LIKE ?');
    expect(params).toEqual(['7', '7', 3, '%7%']);
  });
});

describe('OrganisationService statistics after extraction', () => {
  it('returns the same aggregated shape from three repository queries', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: 5, pending_count: 2 }], []])
      .mockResolvedValueOnce([[{ active_subs: 3 }], []])
      .mockResolvedValueOnce([[{ expiring: 1 }], []]);
    const stats = await new OrganisationService().getSubscriptionRequestStats();
    expect(stats).toEqual({
      totalRequests: 5,
      pending: 2,
      approved: 0,
      rejected: 0,
      cancelled: 0,
      approvedToday: 0,
      rejectedToday: 0,
      avgApprovalHours: 0,
      activeSubscriptions: 3,
      expiringIn30Days: 1,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(3);
  });
});
