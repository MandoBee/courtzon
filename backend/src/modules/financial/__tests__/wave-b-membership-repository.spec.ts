import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * WAVE B / Module 2 — the membership listener's payment-method lookup is owned
 * by entitlementMembershipRepository. getPool is mocked; no database is opened.
 */
const h = vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  return {
    calls: [] as Array<{ sql: string; params: any[] }>,
    executeImpl: undefined as undefined | ((sql: string, params: any[]) => Promise<any>),
    tx: [] as string[],
    entitlements: [] as any[],
    created: [] as any[],
  };
});

vi.mock('../../../database/mysql.js', () => {
  const conn = {
    beginTransaction: async () => { h.tx.push('begin'); },
    commit: async () => { h.tx.push('commit'); },
    rollback: async () => { h.tx.push('rollback'); },
    release: () => { h.tx.push('release'); },
    execute: async () => [[], []],
    query: async () => [[], []],
  };
  return {
    getPool: () => ({
      execute: async (sql: string, params: any[] = []) => {
        h.calls.push({ sql, params });
        return h.executeImpl ? h.executeImpl(sql, params) : [[], []];
      },
      query: async () => [[], []],
      getConnection: async () => conn,
    }),
  };
});

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { on: vi.fn(), subscribe: vi.fn(), emit: vi.fn() },
}));

vi.mock('../../../shared/event-bus/subscriber.worker.js', () => ({
  createSubscriberWorker: vi.fn(() => ({})),
}));

vi.mock('../../membership/infrastructure/repositories/membership-p1.repository.js', () => ({
  membershipP1Repository: { findSubscription: vi.fn(async () => ({ organisation_id: 77 })) },
}));

vi.mock('../../membership/infrastructure/repositories/membership-p2.repository.js', () => ({
  membershipP2Repository: {
    findInstallmentById: vi.fn(async () => ({
      id: 501,
      status: 'paid',
      amount: 100,
      commission_amount: 10,
      currency: 'EGP',
    })),
    findInstallmentPaymentId: vi.fn(async () => 800),
    getSnapshotByPaymentId: vi.fn(async () => null),
  },
}));

vi.mock('../application/financial-entitlement.service.js', () => ({
  financialEntitlementService: {
    getEntitlementsBySource: vi.fn(async () => h.entitlements),
    createEntitlements: vi.fn(async (inputs: any[]) => {
      h.created.push(...inputs);
      return inputs.map((_, i) => 100 + i);
    }),
    cancelBySource: vi.fn(async () => 1),
    cancelBySourceIds: vi.fn(async () => 1),
  },
}));

import { handleMembershipInstallmentPaid } from '../application/entitlement-membership.listener.js';
import { entitlementMembershipRepository } from '../infrastructure/repositories/entitlement-membership.repository.js';
import { membershipP2Repository } from '../../membership/infrastructure/repositories/membership-p2.repository.js';

function resetState() {
  h.calls.length = 0;
  h.tx.length = 0;
  h.entitlements.length = 0;
  h.created.length = 0;
  h.executeImpl = undefined;
  vi.clearAllMocks();
}

const SQL = 'SELECT payment_method FROM payment_transactions WHERE id = ? LIMIT 1';

async function paidInstallment() {
  await handleMembershipInstallmentPaid({
    payload: { installmentId: 501, subscriptionId: 90 },
  } as any);
}

describe('membership payment-method query lives in the named repository', () => {
  beforeEach(resetState);

  it('executes the exact SQL and bind order through the repository, preserving row mapping', async () => {
    h.executeImpl = async () => [[{ payment_method: 'card' }], []];
    const rows = await entitlementMembershipRepository.findPaymentMethodById(800);

    expect(h.calls).toEqual([{ sql: SQL, params: [800] }]);
    expect(String((rows[0] as any).payment_method)).toBe('card');
  });

  it('keeps CARD custody: one org earning for the NET, after the repository lookup', async () => {
    h.executeImpl = async (sql) => (sql === SQL ? [[{ payment_method: 'card' }], []] : [[], []]);
    await paidInstallment();

    expect(h.calls.filter((c) => c.sql === SQL)).toEqual([{ sql: SQL, params: [800] }]);
    expect(h.created).toHaveLength(1);
    expect(h.created[0]).toMatchObject({
      entitlementType: 'ORGANIZATION_EARNING',
      collector: 'courtzon',
      amount: 90,
      currency: 'EGP',
      sourceType: 'membership',
      sourceId: 501,
    });
    expect(h.created[0].metadata).toMatchObject({ gross: 100, commission: 10, orgNet: 90, paymentMethod: 'card' });
    expect(h.tx).toEqual(['begin', 'commit', 'release']);
  });

  it('keeps CASH custody: only the CourtZon commission, with the same query', async () => {
    h.executeImpl = async (sql) => (sql === SQL ? [[{ payment_method: 'cash' }], []] : [[], []]);
    await paidInstallment();

    expect(h.calls.filter((c) => c.sql === SQL)).toEqual([{ sql: SQL, params: [800] }]);
    expect(h.created).toHaveLength(1);
    expect(h.created[0]).toMatchObject({
      entitlementType: 'COURTZON_COMMISSION',
      collector: 'org',
      amount: 10,
    });
    expect(h.created[0].metadata).toMatchObject({ paymentMethod: 'cash' });
  });

  it('maps an empty result to null and creates nothing', async () => {
    h.executeImpl = async () => [[], []];
    await paidInstallment();

    expect(h.calls.filter((c) => c.sql === SQL)).toEqual([{ sql: SQL, params: [800] }]);
    expect(h.created).toEqual([]);
    expect(h.tx).toEqual([]);
  });

  it('still skips the repository lookup when the installment has no payment id', async () => {
    vi.mocked(membershipP2Repository.findInstallmentPaymentId).mockResolvedValueOnce(null as any);
    await paidInstallment();

    expect(h.calls.filter((c) => c.sql === SQL)).toEqual([]);
    expect(h.created).toEqual([]);
  });
});
