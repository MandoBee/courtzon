import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 9 — membership plan/version application boundary.
 * getPool is mocked; no database, Docker, migration, seed or Live access.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  beginTransaction: vi.fn(async () => undefined),
  commit: vi.fn(async () => undefined),
  rollback: vi.fn(async () => undefined),
  release: vi.fn(),
  connExecute: vi.fn(),
  emit: vi.fn(),
  recordAudit: vi.fn(),
  cancelRefund: {
    loadPolicy: vi.fn(async () => ({ cancellation: { void_future_unpaid: true } })),
    setPolicy: vi.fn(async () => ({ cancellation: { void_future_unpaid: true } })),
  },
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'x'; process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, getConnection: mocks.getConnection }),
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../application/membership-cancel-refund.service.js', () => ({
  membershipCancelRefundService: mocks.cancelRefund,
}));

import { membershipPlanService } from '../application/membership-plan.service.js';
import { membershipPlanVersionService } from '../application/membership-plan-version.service.js';

const connection = {
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
  execute: mocks.connExecute,
};

let poolQueue: Array<() => unknown> = [];
let connQueue: Array<() => unknown> = [];

function respond(execute: ReturnType<typeof vi.fn>, queue: () => Array<() => unknown>) {
  execute.mockImplementation(async () => {
    const next = queue().shift();
    return [next ? next() : []];
  });
}

function calls() {
  return mocks.execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as unknown[] }));
}

const planRow = {
  id: 42, code: 'corp-1', name: 'Corporate', description: null, category: 'general',
  duration_type: 'months', duration_value: 3, plan_type: 'corporate', duration_days: 90,
  price: 100, currency: 'EGP', status: 'active', is_default: 0, is_public: 1, sort_order: 0,
};

const createInput = {
  code: 'corp-1', name: 'Corporate', category: 'general', duration_type: 'months',
  duration_value: 3, plan_type: 'corporate', duration_days: 90, price: 100,
};

const versionInput = {
  durationType: 'annual',
  renewalModel: 'anniversary',
  initialChargeType: 'full',
  graceDays: 0,
  branchScope: 'ALL',
  allowedPaymentMethods: ['cash'],
  currency: 'EGP',
  components: [{ code: 'fee', name: 'Fee', amount: 100, quantity: 1, isRequired: true, sortOrder: 0 }],
  branchIds: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  connQueue = [];
  respond(mocks.execute, () => poolQueue);
  respond(mocks.connExecute, () => connQueue);
  mocks.getConnection.mockResolvedValue(connection);
});

describe('Wave B — plan catalogue SQL lives in membershipPlanDataRepository', () => {
  it('lists with identical filters, pagination and bind order', async () => {
    poolQueue = [() => [{ total: 2 }], () => [planRow, { ...planRow, id: 43 }]];

    const result = await membershipPlanService.list({ page: 2, limit: 1, search: 'corp', category: 'general', status: 'active' });

    expect(result).toMatchObject({ total: 2, page: 2, limit: 1 });
    expect(result.data).toHaveLength(2);
    const [count, rows] = calls();
    expect(count.sql).toContain('SELECT COUNT(*) AS total FROM membership_plans mp');
    expect(rows.sql).toContain('ORDER BY mp.sort_order ASC, mp.created_at DESC LIMIT 1 OFFSET 1');
    const expectedParams = ['%corp%', '%corp%', 'general', 'active'];
    expect(count.params).toEqual(expectedParams);
    expect(rows.params).toEqual(expectedParams);
  });

  it('creates the plan with caller-supplied NOT NULL columns and bulk benefit binds', async () => {
    poolQueue = [
      () => [],
      () => ({ insertId: 42 }),
      () => ({ affectedRows: 2 }),
      () => [planRow],
      () => [{ membership_plan_id: 42, benefit_key: 'gym', benefit_value: 'yes', display_order: 1 }],
    ];

    const created = await membershipPlanService.create({
      ...createInput,
      benefits: [{ benefit_key: 'gym', benefit_value: 'yes' }, { benefit_key: 'pool', benefit_value: 'no', display_order: 7 }],
    }, 7);

    expect(created.benefits).toHaveLength(1);
    const bySql = calls();
    const insert = bySql.find((c) => c.sql.includes('INSERT INTO membership_plans'))!;
    expect(insert.params).toEqual([
      'corp-1', 'Corporate', null, 'general', 'months', 3, 'corporate', 90,
      100, 'EGP', 'active', false, true, 0, 7, 7,
    ]);
    const benefits = bySql.find((c) => c.sql.includes('INSERT INTO membership_benefits'))!;
    expect(benefits.params).toEqual([42, 'gym', 'yes', 1, 42, 'pool', 'no', 7]);
    expect(benefits.sql).toContain('(?, ?, ?, ?), (?, ?, ?, ?)');
  });

  it('updates dynamic fields, replaces benefits and re-reads the plan', async () => {
    poolQueue = [
      () => [planRow], () => [{ ...planRow, benefits: [] }],
      () => [],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 2 }),
      () => [planRow], () => [],
    ];

    await membershipPlanService.update(42, { name: 'Renamed', price: 150, benefits: [] }, 9);

    const all = calls();
    const update = all.find((c) => c.sql.startsWith('UPDATE membership_plans'))!;
    expect(update.sql).toContain('name = ?, price = ?, updated_at = NOW(), updated_by = ? WHERE id = ?');
    expect(update.params).toEqual(['Renamed', 150, 9, 42]);
    expect(all.some((c) => c.sql === 'DELETE FROM membership_benefits WHERE membership_plan_id = ?')).toBe(true);
    expect(all.filter((c) => c.sql.startsWith('SELECT * FROM membership_plans WHERE id')).length).toBe(2);
  });

  it('returns null for an empty plan and propagates a repository error unchanged', async () => {
    poolQueue = [() => []];
    await expect(membershipPlanService.getById(999)).resolves.toBeNull();
    expect(calls().length).toBe(1);

    const dbError = new Error('membership_plans unavailable');
    mocks.execute.mockRejectedValueOnce(dbError);
    await expect(membershipPlanService.getById(1)).rejects.toBe(dbError);
  });

  it('blocks deletion while active memberships exist, then deletes benefits and plan', async () => {
    poolQueue = [() => [planRow], () => []];
    poolQueue.push(() => [{ cnt: 1 }]);
    await expect(membershipPlanService.delete(42, 7)).rejects.toThrow(/active memberships/);
    expect(calls().some((c) => c.sql.startsWith('DELETE'))).toBe(false);

    poolQueue = [() => [planRow], () => [], () => [{ cnt: 0 }], () => ({ affectedRows: 1 }), () => ({ affectedRows: 1 })];
    await membershipPlanService.delete(42, 7);
    expect(calls().map((c) => c.sql)).toEqual(expect.arrayContaining([
      'DELETE FROM membership_benefits WHERE membership_plan_id = ?',
      'DELETE FROM membership_plans WHERE id = ?',
    ]));
  });

  it('reads distinct categories for the options endpoint', async () => {
    poolQueue = [() => [{ category: 'general' }, { category: 'corporate' }]];
    const options = await membershipPlanService.getOptions();
    expect(options.categories).toEqual(['general', 'corporate']);
    expect(options.duration_types).toEqual(['days', 'months', 'years', 'perpetual']);
    expect(calls()[0].sql).toContain("status != 'archived' ORDER BY category");
  });
});

describe('Wave B — plan version tenant/branch validation still owned by the service', () => {
  it('counts org-owned branches through the repository before writing a version', async () => {
    poolQueue = [
      () => [{ id: 1, organisation_id: 9, code: 'p' }],
      () => [{ c: 2 }],
      () => [{ mx: 3 }],
    ];
    connQueue = [() => ({ insertId: 55 }), () => ({ affectedRows: 1 })];

    const versionId = await membershipPlanVersionService.createVersion(
      9, 1, { ...versionInput, branchIds: [4, 5] }, 7,
    );

    expect(versionId).toBe(55);
    const branchCall = calls().find((c) => c.sql.includes('FROM branches'))!;
    expect(branchCall.params).toEqual([4, 5, 9]);
    expect(mocks.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.connExecute.mock.calls[0][0]).toContain('INSERT INTO membership_plan_versions');
    expect(mocks.connExecute.mock.calls[0][1][0]).toBe(1);
    expect(mocks.connExecute.mock.calls[0][1][1]).toBe(4);
  });

  it('rejects branches outside the tenant without opening a transaction', async () => {
    poolQueue = [() => [{ id: 1, organisation_id: 9, code: 'p' }], () => [{ c: 1 }]];

    await expect(membershipPlanVersionService.createVersion(
      9, 1, { ...versionInput, branchIds: [4, 5] }, 7,
    )).rejects.toThrow(/do not belong to this organisation/);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('denies activation for a version owned by another organisation', async () => {
    poolQueue = [
      () => [{ id: 55, membership_plan_id: 1, status: 'draft' }],
      () => [{ id: 1, organisation_id: 8 }],
    ];

    await expect(membershipPlanVersionService.activateVersion(9, 55, 7)).rejects.toThrow(/Membership plan/);
    expect(calls().length).toBe(2);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });
});
