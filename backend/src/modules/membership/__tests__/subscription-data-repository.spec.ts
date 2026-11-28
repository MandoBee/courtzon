import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 9 — subscription state-change application boundary.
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
  getCommissionRate: vi.fn(async () => ({ rateType: 'percentage', rate: 5 })),
  clearSubscriptionCache: vi.fn(),
  planVersion: { getOrganisationSettings: vi.fn() },
  installments: {
    subscriptionHasInstallments: vi.fn(async () => false),
    validateTemplateTotal: vi.fn(),
    decorate: vi.fn((id: number) => ({ id })),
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
vi.mock('../../organisations/application/current-subscription.service.js', () => ({
  getCommissionRate: mocks.getCommissionRate,
  clearSubscriptionCache: mocks.clearSubscriptionCache,
}));
vi.mock('../application/membership-plan-version.service.js', () => ({
  membershipPlanVersionService: mocks.planVersion,
}));
vi.mock('../application/membership-installment.service.js', () => ({
  membershipInstallmentService: mocks.installments,
}));

import { membershipSubscriptionService } from '../application/membership-subscription.service.js';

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

const pendingSubscription = {
  id: 77, organisation_id: 9, user_id: 5, status: 'pending',
  total_amount: 100, currency: 'EGP', invoice_id: null,
};
const component = {
  component_code: 'fee', component_name: 'Fee', category: null, quantity: 1,
  unit_amount: 100, total_amount: 100, is_required_at_purchase: 1, sort_order: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  poolQueue = [];
  connQueue = [];
  respond(mocks.execute, () => poolQueue);
  respond(mocks.connExecute, () => connQueue);
  mocks.getConnection.mockResolvedValue(connection);
  mocks.installments.subscriptionHasInstallments.mockResolvedValue(false);
  mocks.planVersion.getOrganisationSettings.mockResolvedValue({ allowed_payment_methods: ['cash', 'card'] });
});

describe('Wave B — pending payment lookup is repository-owned and scoped', () => {
  it('binds subscription, method and user in that order', async () => {
    poolQueue = [() => [{ id: 9, amount: 100 }]];
    const row = await membershipSubscriptionService.findPendingPayment(77, 'cash', 5);
    expect(row).toMatchObject({ id: 9, amount: 100 });
    expect(calls()[0].params).toEqual([77, 'cash', 5]);
    expect(calls()[0].sql).toContain("reference_type = 'membership_subscription'");
    expect(calls()[0].sql).toContain("payment_status = 'pending'");
  });

  it('returns null for an empty result and propagates pool errors unchanged', async () => {
    poolQueue = [() => []];
    await expect(membershipSubscriptionService.findPendingPayment(77, 'card', 5)).resolves.toBeNull();

    const dbError = new Error('payment_transactions unavailable');
    mocks.execute.mockRejectedValueOnce(dbError);
    await expect(membershipSubscriptionService.findPendingPayment(77, 'card', 5)).rejects.toBe(dbError);
  });
});

describe('Wave B — subscription state changes preserve events, audit and transactions', () => {
  it('confirms cash payment, creates the invoice transactionally and activates once', async () => {
    poolQueue = [
      () => [pendingSubscription],
      () => [{ id: 9, amount: 100 }],
      () => ({ affectedRows: 1 }),
      () => [pendingSubscription],
      () => [component],
      () => ({ affectedRows: 1 }),
    ];
    connQueue = [() => ({ insertId: 31 }), () => ({ affectedRows: 1 })];

    await membershipSubscriptionService.confirmCashPayment(9, 77, 7);

    const all = calls();
    expect(all.find((c) => c.sql.includes("payment_status = 'paid', paid_at = NOW()"))?.params).toEqual([9]);
    expect(mocks.connExecute.mock.calls.some((call: any[]) => String(call[0]).includes('INSERT INTO invoices'))).toBe(true);
    const activate = all.find((c) => c.sql.includes('UPDATE membership_subscriptions'))!;
    expect(activate.params).toEqual([31, 'cash', 77]);
    expect(mocks.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.emit.mock.calls.map((c: any[]) => c[0])).toEqual(['payment:succeeded', 'membership:activated']);
    // The emitted accounting event must tell the P1 lifecycle listener that
    // finalisation already happened on this request (no duplicate invoice).
    expect(mocks.emit.mock.calls[0][1].metadata).toMatchObject({
      paymentMethod: 'cash', currency: 'EGP', lifecycleFinalized: true,
    });
    expect(mocks.recordAudit.mock.calls.map((c: any[]) => c[0].action)).toEqual([
      'MEMBERSHIP_SUBSCRIPTION.ACTIVATED', 'MEMBERSHIP_SUBSCRIPTION.CONFIRM_CASH',
    ]);
  });

  it('denies a card confirmation from another organisation before any write', async () => {
    poolQueue = [() => [{ ...pendingSubscription, organisation_id: 8 }]];
    await expect(membershipSubscriptionService.completeCardPayment(9, 77, 7)).rejects.toThrow(/Membership subscription/);
    expect(calls().length).toBe(1);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it('does not activate when no pending payment row exists', async () => {
    poolQueue = [() => [pendingSubscription], () => []];
    await expect(membershipSubscriptionService.confirmCashPayment(9, 77, 7)).rejects.toThrow(/No pending cash payment/);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rolls back and rethrows a transaction failure', async () => {
    poolQueue = [
      () => [pendingSubscription],
      () => [{ id: 9, amount: 100 }],
      () => ({ affectedRows: 1 }),
      () => [pendingSubscription],
      () => [component],
    ];
    const dbError = new Error('invoice insert failed');
    mocks.connExecute.mockRejectedValueOnce(dbError);

    await expect(membershipSubscriptionService.confirmCashPayment(9, 77, 7)).rejects.toBe(dbError);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    // The failure interrupts finalisation before the confirm audit is recorded.
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});
