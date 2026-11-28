import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 9 — user membership application boundary.
 * getPool is mocked; no database, Docker, migration, seed or Live access.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'x'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379';
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => ({ execute: mocks.execute }) }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import { userMembershipService } from '../application/user-membership.service.js';

let poolQueue: Array<() => unknown> = [];

function respond() {
  mocks.execute.mockImplementation(async () => {
    const next = poolQueue.shift();
    return [next ? next() : []];
  });
}

function calls() {
  return mocks.execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as unknown[] }));
}

const activePlan = { id: 3, status: 'active', duration_type: 'month', duration_value: 3 };
const membership = { id: 11, user_id: 5, membership_plan_id: 3, status: 'active' };

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  respond();
});

describe('Wave B — user membership SQL lives in userMembershipDataRepository', () => {
  it('assigns only an active plan, with exact binds, history and audit', async () => {
    poolQueue = [
      () => [activePlan],
      () => [],
      () => ({ insertId: 11 }),
      () => ({ affectedRows: 1 }),
    ];

    const id = await userMembershipService.assign(5, 3, '2026-01-01', 'auto');

    expect(id).toBe(11);
    const all = calls();
    expect(all[0].sql).toContain("status = 'active'");
    expect(all[0].params).toEqual([3]);
    expect(all[1].params).toEqual([5]);
    const insert = all.find((c) => c.sql.includes('INSERT INTO user_memberships'))!;
    expect(insert.params).toEqual([5, 3, '2026-01-01', '2026-04-01', 'auto']);
    const history = all.find((c) => c.sql.includes("VALUES (?, 'assigned', NULL, 'active', ?)"))!;
    expect(history.params).toEqual([11, 5]);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][0]).toMatchObject({
      action: 'MEMBERSHIP.ASSIGN', entityId: 11,
      afterState: { userId: 5, planId: 3, startDate: '2026-01-01', endDate: '2026-04-01', renewalType: 'auto' },
    });
  });

  it('refuses assignment when the user already has an active or frozen membership', async () => {
    poolQueue = [() => [activePlan], () => [{ id: 11 }]];

    await expect(userMembershipService.assign(5, 3, '2026-01-01', 'manual')).rejects.toThrow(/already has an active or frozen/);
    expect(calls().length).toBe(2);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('refuses assignment of a non-active plan (tenant/catalogue scope)', async () => {
    poolQueue = [() => []];
    await expect(userMembershipService.assign(5, 3, '2026-01-01', 'manual')).rejects.toThrow(/Membership plan/);
    expect(calls().length).toBe(1);
  });

  it('freezes only active memberships and records the previous status', async () => {
    poolQueue = [() => [membership], () => ({ affectedRows: 1 }), () => ({ affectedRows: 1 })];

    await userMembershipService.freeze(11);

    const all = calls();
    expect(all[1].sql).toContain("SET status = 'frozen', frozen_at = NOW() WHERE id = ?");
    expect(all[1].params).toEqual([11]);
    expect(all[2].sql).toContain('INSERT INTO membership_history');
    expect(all[2].params).toEqual([11, 'frozen', 'active', 'frozen', null, 5]);
  });

  it('rejects a state change before any write when the status is invalid', async () => {
    poolQueue = [() => [{ ...membership, status: 'frozen' }]];
    await expect(userMembershipService.freeze(11)).rejects.toThrow(/Only active memberships/);
    expect(calls().length).toBe(1);
  });

  it('renews with a new plan, resets lifecycle columns and logs plan_changed', async () => {
    poolQueue = [
      () => [{ ...membership, status: 'frozen' }],
      () => [{ ...activePlan, id: 9 }],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
    ];

    await userMembershipService.renew(11, 9);

    const all = calls();
    const update = all.find((c) => c.sql.startsWith('UPDATE user_memberships'))!;
    expect(update.sql).toContain("renewal_type = 'auto', cancelled_at = NULL, expired_at = NULL, frozen_at = NULL");
    expect(update.params).toEqual([9, expect.any(String), expect.any(String), 11]);
    expect(all[3].params).toEqual([11, 'plan_changed', 'frozen', 'active', 'Renewed to plan #9', 5]);
  });

  it('returns empty collections without inventing rows', async () => {
    poolQueue = [() => [], () => []];
    await expect(userMembershipService.getUserMemberships(5, { status: 'active', page: 3, limit: 9 })).resolves.toEqual({ data: [], total: 0 });
    await expect(userMembershipService.getHistory(11)).resolves.toEqual([]);

    const list = calls()[0];
    expect(list.sql).toContain('WHERE um.user_id = ? AND um.status = ?');
    expect(list.sql).toContain('ORDER BY um.created_at DESC');
    expect(list.params).toEqual([5, 'active']);
  });

  it('propagates pool failures unchanged', async () => {
    const dbError = new Error('user_memberships unavailable');
    mocks.execute.mockRejectedValueOnce(dbError);
    await expect(userMembershipService.getById(11)).rejects.toBe(dbError);
  });
});
