import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 13 — settlement application repository boundary.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live /
 * financial environment is accessed. These specs pin SQL ownership, bind order,
 * tenant scope, transaction order and retained business rules after extraction.
 */
const mocks = vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';

  return {
    getPool: vi.fn(),
    execute: vi.fn(),
    query: vi.fn(),
    getConnection: vi.fn(),
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
    connExecute: vi.fn(),
    emitV2: vi.fn(),
    recordAudit: vi.fn(),
    postGateway: vi.fn(),
    postReversal: vi.fn(),
    getAvailable: vi.fn(),
    reserve: vi.fn(),
    finalize: vi.fn(),
    releaseEnt: vi.fn(),
  };
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: mocks.getPool,
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emitV2, on: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../financial/application/accounting-event.listener.js', () => ({
  postGatewaySettlementAccounting: mocks.postGateway,
  postGatewaySettlementReversalAccounting: mocks.postReversal,
}));
vi.mock('../../financial/application/financial-entitlement.service.js', () => ({
  financialEntitlementService: {
    getAvailableForOrganisation: mocks.getAvailable,
    reserveForSettlement: mocks.reserve,
    finalizeSettled: mocks.finalize,
    releaseFromSettlement: mocks.releaseEnt,
  },
}));

import { gatewaySettlementService } from '../application/gateway-settlement.service.js';
import { gatewaySettlementReconciliationService } from '../application/gateway-settlement.reconciliation.js';
import { unifiedSettlementService } from '../application/unified-settlement.service.js';
import { unifiedSettlementRepository } from '../infrastructure/repositories/unified-settlement.repository.js';

const pool = {
  execute: mocks.execute,
  query: mocks.query,
  getConnection: mocks.getConnection,
};

const conn = {
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
  execute: mocks.connExecute,
};

type Queue = Array<() => unknown>;

let poolQueue: Queue;
let queryQueue: Queue;
let connQueue: Queue;

function respond(execute: ReturnType<typeof vi.fn>, getQueue: () => Queue) {
  execute.mockImplementation(async () => {
    const next = getQueue().shift();
    return [next ? next() : []];
  });
}

function sqlCalls(execute: ReturnType<typeof vi.fn>) {
  return execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as unknown[] }));
}

function ent(id: number, entitlementType: string, amount: number) {
  return { id, organisation_id: 1, entitlement_type: entitlementType, amount, collector: 'courtzon' };
}

const gatewayPayment = {
  id: 101,
  payment_status: 'paid',
  payment_method: 'card',
  currency: 'EGP',
  amount: '100',
  gateway_settlement_id: null,
  payment_method_id: 3,
  processing_fee_pct: '2.5',
  processing_fee_fixed: '0',
};

beforeEach(() => {
  vi.resetAllMocks();
  poolQueue = [];
  queryQueue = [];
  connQueue = [];
  mocks.getPool.mockReturnValue(pool);
  respond(mocks.execute, () => poolQueue);
  respond(mocks.query, () => queryQueue);
  respond(mocks.connExecute, () => connQueue);
  mocks.getConnection.mockResolvedValue(conn);
  mocks.beginTransaction.mockResolvedValue(undefined);
  mocks.commit.mockResolvedValue(undefined);
  mocks.rollback.mockResolvedValue(undefined);
  mocks.release.mockReturnValue(undefined);
  mocks.emitV2.mockReturnValue(undefined);
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.postGateway.mockResolvedValue(undefined);
  mocks.postReversal.mockResolvedValue(undefined);
  mocks.getAvailable.mockResolvedValue([]);
  mocks.reserve.mockResolvedValue(undefined);
  mocks.finalize.mockResolvedValue(undefined);
  mocks.releaseEnt.mockResolvedValue(undefined);
});

describe('Wave B module 13 — no DB access in refactored application files', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'RowDataPacket',
  ];

  it.each([
    ['gateway-settlement.reconciliation.ts', '../application/gateway-settlement.reconciliation.ts'],
    ['gateway-settlement.service.ts', '../application/gateway-settlement.service.ts'],
    ['unified-settlement.service.ts', '../application/unified-settlement.service.ts'],
  ])('%s contains no DB primitives and no raw SQL', (_label, relativePath) => {
    const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('Wave B module 13 — reconciliation through the repository', () => {
  it('runs nine SELECT-only checks, inlines the validated limit and stays clean on empty rows', async () => {
    const report = await gatewaySettlementReconciliationService.run({ limit: 2.9 });

    expect(report.readOnly).toBe(true);
    expect(report.autoFixAvailable).toBe(false);
    expect(report.checks).toHaveLength(9);
    expect(report.summary.clean).toBe(true);
    expect(mocks.execute).toHaveBeenCalledTimes(9);
    const calls = sqlCalls(mocks.execute);
    expect(calls.every((c) => /^\s*SELECT\b/.test(c.sql))).toBe(true);
    expect(calls.every((c) => c.sql.includes('LIMIT 2'))).toBe(true);
    expect(calls.every((c) => c.params === undefined)).toBe(true);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][0].action).toBe('GATEWAY_SETTLEMENT.RECONCILIATION');
  });

  it('propagates a pool read failure without auditing a report', async () => {
    mocks.execute.mockRejectedValueOnce(new Error('recon db down'));

    await expect(gatewaySettlementReconciliationService.run()).rejects.toThrow('recon db down');
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('Wave B module 13 — gateway settlement lifecycle through the repository', () => {
  it('returns an empty eligible list from the repository SELECT', async () => {
    await expect(gatewaySettlementService.listEligible()).resolves.toEqual([]);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(sqlCalls(mocks.execute)[0].sql).toContain("pt.payment_method IN ('card','online')");
  });

  it('creates, commits and emits with exact bind order and recomputed fees', async () => {
    connQueue = [
      () => [gatewayPayment],
      () => [],
      () => ({ insertId: 77 }),
      () => ({}),
      () => ({ affectedRows: 1 }),
    ];
    poolQueue = [
      () => [{ id: 77, gross_amount: '100', gateway_fee_amount: '2.5', net_amount: '97.5', currency: 'EGP' }],
      () => [],
    ];

    const result = await gatewaySettlementService.create({ paymentTransactionIds: [101], settledBy: 9 });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls).toHaveLength(5);
    expect(calls[0].params).toEqual([101]);
    expect(calls[1].sql).toContain('WHERE gst.active_payment_transaction_id = ?');
    expect(calls[2].params).toEqual([
      expect.stringMatching(/^GWS-/), 100, 2.5, 97.5, 'EGP', 1, 9, null,
    ]);
    expect(calls[3].params).toEqual([77, 101, 101, 3, 100, 2.5, 0, 2.5, 97.5, 'EGP']);
    expect(calls[4].params).toEqual([77, 101]);
    expect(mocks.postGateway).toHaveBeenCalledWith(77, 100, 97.5, 2.5, 'EGP', conn);
    expect(mocks.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitV2).toHaveBeenCalledWith('payment:gateway-settled', expect.objectContaining({
      settlementId: 77, gross: 100, fee: 2.5, net: 97.5, currency: 'EGP',
    }));
    expect(result.settlement.id).toBe(77);
  });

  it('rolls back and releases when a repository write fails before posting', async () => {
    connQueue = [
      () => [gatewayPayment],
      () => [],
      () => { throw new Error('insert failed'); },
    ];

    await expect(gatewaySettlementService.create({ paymentTransactionIds: [101], settledBy: 9 }))
      .rejects.toThrow('insert failed');
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.postGateway).not.toHaveBeenCalled();
    expect(mocks.emitV2).not.toHaveBeenCalled();
  });

  it('reverses stored amounts with the exact metadata bind order', async () => {
    connQueue = [
      () => [{
        id: 77, batch_code: 'GWS-1', settlement_status: 'completed',
        gross_amount: '300', gateway_fee_amount: '9', net_amount: '291', currency: 'EGP',
      }],
      () => [{ line_id: 11, payment_transaction_id: 101 }],
      () => [],
      () => ({ affectedRows: 1 }),
      () => ({}),
      () => ({}),
    ];
    poolQueue = [
      () => [{ id: 77, gross_amount: '300', gateway_fee_amount: '9', net_amount: '291' }],
      () => [],
    ];

    await gatewaySettlementService.reverse({ settlementId: 77, reversedBy: 9, reason: 'bank mismatch' });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls).toHaveLength(6);
    expect(calls[5].params).toEqual([
      9, 'bank mismatch', expect.stringMatching(/^REV-77-/), 77,
    ]);
    expect(mocks.postReversal).toHaveBeenCalledWith(77, 300, 291, 9, 'EGP', conn);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitV2).toHaveBeenCalledWith('payment:gateway-settlement-reversed', expect.objectContaining({
      settlementId: 77, reversalReference: expect.stringMatching(/^REV-77-/),
    }));
  });

  it('detaches a payment on a caller-owned connection without committing', async () => {
    connQueue = [
      () => [{ id: 101, gateway_settlement_id: 77 }],
      () => [{
        id: 5, gateway_settlement_id: 77, payment_transaction_id: 101,
        gross_amount: '100', gateway_fee_amount: '2.5', net_amount: '97.5',
      }],
      () => [{
        id: 77, gross_amount: '100', gateway_fee_amount: '2.5', net_amount: '97.5',
        transaction_count: 1, settlement_status: 'completed',
      }],
      () => ({ affectedRows: 1 }),
      () => ({}),
      () => [{ gross_amount: '0', gateway_fee_amount: '0', net_amount: '0', transaction_count: 0 }],
      () => ({ affectedRows: 1 }),
    ];

    const result = await gatewaySettlementService.detachPaymentTransaction(101, conn);

    expect(result).toMatchObject({
      changed: true, paymentDetached: true, lineReleased: true,
      paymentId: 101, settlementId: 77, lineId: 5,
      releasedAmounts: { gross: 100, fee: 2.5, net: 97.5 },
      before: { gross: 100, fee: 2.5, net: 97.5, transactionCount: 1 },
      after: { gross: 0, fee: 0, net: 0, transactionCount: 0 },
    });
    expect(mocks.connExecute).toHaveBeenCalledTimes(7);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).not.toHaveBeenCalled();
  });

  it('detaches via the pool when no transaction connection is supplied', async () => {
    poolQueue = [
      () => [{ id: 101, gateway_settlement_id: null }],
      () => [],
      () => ({ affectedRows: 1 }),
    ];

    const result = await gatewaySettlementService.detachPaymentTransaction(101);

    expect(result).toMatchObject({ changed: true, paymentDetached: true, lineReleased: false });
    expect(mocks.execute).toHaveBeenCalledTimes(3);
    expect(mocks.connExecute).not.toHaveBeenCalled();
  });

  it('returns an empty list with the status filter and pagination binds', async () => {
    poolQueue = [() => [{ total: 0 }]];
    queryQueue = [() => []];

    await expect(gatewaySettlementService.list({ status: 'reversed', page: 2, limit: 5 }))
      .resolves.toEqual({ data: [], total: 0 });
    expect(sqlCalls(mocks.execute)[0].params).toEqual(['reversed']);
    expect(sqlCalls(mocks.query)[0].params).toEqual(['reversed', 5, 5]);
  });

  it('propagates a missing settlement error from the repository', async () => {
    poolQueue = [() => []];
    await expect(gatewaySettlementService.get(404)).rejects.toThrow('Gateway settlement not found');
    expect(mocks.query).not.toHaveBeenCalled();
  });
});

describe('Wave B module 13 — unified settlement lifecycle through the repository', () => {
  it('creates via acquireConnection, reserves entitlements, commits and emits', async () => {
    mocks.getAvailable.mockResolvedValue([
      ent(1, 'ORGANIZATION_EARNING', 100),
      ent(2, 'COURTZON_COMMISSION', 10),
    ]);
    connQueue = [
      () => ({ insertId: 500 }),
      () => [{ id: 1, settlement_id: 500 }, { id: 2, settlement_id: 500 }],
      () => [],
      () => ({}),
      () => [{ cnt: 2 }],
      // get() now reads through the SAME transaction connection.
      () => [{ id: 500, organisation_id: 1, settlement_status: 'requested' }],
      () => [{ entitlement_id: 1 }, { entitlement_id: 2 }],
      () => [{ id: 1, amount: '100' }, { id: 2, amount: '10' }],
    ];
    poolQueue = [];

    const detail = await unifiedSettlementService.create({
      orgId: 1, requestedBy: 9, requestedByRole: 'admin', batchCode: 'SET-TEST',
    });

    expect(mocks.getConnection).toHaveBeenCalledTimes(1);
    expect(mocks.reserve).toHaveBeenCalledWith([1, 2], 500, conn);
    expect(sqlCalls(mocks.connExecute).some((c) => c.sql.includes('INSERT INTO settlements'))).toBe(true);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitV2).toHaveBeenCalledWith('settlement:created', expect.objectContaining({
      settlementId: 500, batchCode: 'SET-TEST',
    }));
    expect(detail.settlement.id).toBe(500);
  });

  it('records payment using the authoritative final amount, ignoring client paidAmount', async () => {
    poolQueue = [];
    connQueue = [
      // findBySettlementId, findEntitlementIds and persistTransition now use conn.
      () => [{
        id: 5, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1,
        final_amount: '100', settlement_direction: 'courtzon_to_org',
        online_net_total: '100', cod_fee_total: '0',
      }],
      () => [{ entitlement_id: 1 }],
      () => ({ affectedRows: 1 }),
      // get() after COMMIT reads through the same connection.
      () => [{ id: 5, organisation_id: 1, settlement_status: 'completed' }],
      () => [{ entitlement_id: 1 }],
      () => [{ id: 1, amount: '100', entitlement_type: 'ORGANIZATION_EARNING', organisation_id: 1 }],
    ];

    await unifiedSettlementService.recordPayment(5, { paidAmount: 999, paidBy: 9 });

    expect(mocks.finalize).toHaveBeenCalledWith([1], 5, 9, conn);
    const transition = sqlCalls(mocks.connExecute).find((c) => c.sql.includes('UPDATE settlements SET'));
    expect(transition?.params).toEqual(expect.arrayContaining(['completed', 100, 9]));
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitV2).toHaveBeenCalledWith('settlement:paid', expect.objectContaining({
      settlementId: 5, amount: 100, paidAmount: 100, direction: 'courtzon_to_org',
    }));
  });

  it('is idempotent on an already-finalized settlement (rollback, no event)', async () => {
    poolQueue = [];
    connQueue = [
      () => [{ id: 5, organisation_id: 1, settlement_status: 'completed', final_amount: '100' }],
      () => [{ id: 5, organisation_id: 1, settlement_status: 'completed' }],
      () => [{ entitlement_id: 1 }],
      () => [{ id: 1, amount: '100' }],
    ];

    await unifiedSettlementService.recordPayment(5, { paidBy: 9 });

    expect(mocks.finalize).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.emitV2).not.toHaveBeenCalledWith('settlement:paid', expect.anything());
  });

  it('refuses an empty composition and rolls back before finalizing', async () => {
    poolQueue = [];
    connQueue = [
      () => [{ id: 3713, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1, final_amount: '100' }],
      () => [],
    ];

    await expect(unifiedSettlementService.recordPayment(3713, { paidBy: 9 }))
      .rejects.toThrow(/no linked entitlements/);
    expect(mocks.finalize).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
  });

  it('rolls back a concurrent-update failure during cancel', async () => {
    poolQueue = [];
    connQueue = [
      () => [{ id: 7, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1 }],
      () => [{ entitlement_id: 1 }],
      () => ({ affectedRows: 0 }),
    ];

    await expect(unifiedSettlementService.cancel(7, 9, 'changed')).rejects.toThrow(/changed concurrently/);
    expect(mocks.releaseEnt).toHaveBeenCalledWith([1], 7, conn);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.emitV2).not.toHaveBeenCalledWith('settlement:cancelled', expect.anything());
  });

  it('returns an empty export payload for an empty tenant-filtered result', async () => {
    poolQueue = [() => [{ total: 0 }], () => []];

    await expect(unifiedSettlementService.listForExport({ orgIds: [10, 20] })).resolves.toEqual([]);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });
});

describe('Wave B module 13 — tenant scope stays in the repository', () => {
  it('translates orgIds into an IN clause on both count and page queries', async () => {
    poolQueue = [() => [{ total: 2 }], () => []];

    const result = await unifiedSettlementRepository.findSettlements({ orgIds: [10, 20], page: 1, limit: 20 });

    expect(result.total).toBe(2);
    const calls = sqlCalls(mocks.execute);
    expect(calls[0].params).toEqual([10, 20]);
    expect(calls[1].params).toEqual([10, 20]);
    expect(calls[1].sql).toContain('s.organisation_id IN (?,?)');
  });

  it('propagates an entitlement lookup failure from the repository', async () => {
    mocks.execute.mockRejectedValueOnce(new Error('entitlement db down'));

    await expect(unifiedSettlementRepository.findEntitlementsByIds([1])).rejects.toThrow('entitlement db down');
  });
});
