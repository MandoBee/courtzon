import { describe, it, expect, vi, beforeEach } from 'vitest';

process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3307';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

// Unit-test the orchestration of unifiedSettlementService with mocked
// repository + entitlement service, so we can assert reservation/finalization/
// release and idempotency without a live DB.

const { unifiedSettlementService } = await import('../application/unified-settlement.service.js');
const { unifiedSettlementRepository } = await import('../infrastructure/repositories/unified-settlement.repository.js');
const { financialEntitlementService } = await import('../../financial/application/financial-entitlement.service.js');
const { eventBusV2 } = await import('../../../shared/event-bus/index.js');
const { getPool } = await import('../../../database/mysql.js');

const mkEnt = (overrides: any) => ({
  id: overrides.id,
  public_id: `p-${overrides.id}`,
  organisation_id: overrides.organisationId ?? 1,
  branch_id: null,
  entitlement_type: overrides.entitlementType,
  source_type: 'marketplace',
  source_id: overrides.sourceId ?? overrides.id,
  collector: overrides.collector,
  amount: overrides.amount,
  currency: 'EGP',
  status: 'AVAILABLE',
  hold_reason: null,
  cancelled_reason: null,
  available_at: new Date().toISOString(),
  settled_at: null,
  settled_by: null,
  settlement_id: null,
  description: null,
  metadata: null,
  aggregate_version: 1,
  created_by: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

describe('Unified Settlement Service — orchestration', () => {
  let conn: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    // Keep the event-bus emit mocked so no outbox DB write happens in tests.
    vi.spyOn(eventBusV2, 'emit').mockResolvedValue(undefined as any);
    // Mock getPool().execute so the internal entitlement-detail fetch returns empty (no live DB).
    const pool = getPool();
    vi.spyOn(pool, 'execute').mockResolvedValue([[], []] as any);
    conn = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async () => [[]]) };
  });

  it('create defaults to all eligible entitlements and reserves them (ON_HOLD)', async () => {
    const ents = [
      mkEnt({ id: 1, entitlementType: 'ORGANIZATION_EARNING', amount: 900, collector: 'courtzon' }),
      mkEnt({ id: 2, entitlementType: 'COURTZON_COMMISSION', amount: 100, collector: 'courtzon' }),
    ];
    vi.spyOn(financialEntitlementService, 'getAvailableForOrganisation').mockResolvedValue(ents);
    vi.spyOn(financialEntitlementService, 'reserveForSettlement').mockResolvedValue(undefined);
    vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(financialEntitlementService, 'releaseFromSettlement').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'create').mockResolvedValue(101);
    vi.spyOn(unifiedSettlementRepository, 'linkEntitlements').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({ id: 101, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1, final_amount: 900, settlement_direction: 'courtzon_to_org' });

    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);

    const detail = await unifiedSettlementService.create({ orgId: 1, requestedBy: 9, requestedByRole: 'admin' });

    expect(unifiedSettlementRepository.create).toHaveBeenCalledTimes(1);
    const createArg = (unifiedSettlementRepository.create as any).mock.calls[0][0];
    expect(createArg.organizationPosition).toBe(0);
    expect(createArg.courtzonPosition).toBe(900);
    expect(createArg.direction).toBe('COURTZON_TO_ORGANIZATION');
    expect(createArg.finalAmount).toBe(900);
    expect(financialEntitlementService.reserveForSettlement).toHaveBeenCalledWith([1, 2], 101, conn);
    expect(unifiedSettlementRepository.linkEntitlements).toHaveBeenCalledWith(101, [1, 2], conn);
    expect(conn.beginTransaction).toHaveBeenCalled();
    expect(conn.commit).toHaveBeenCalled();
  });

  it('create with explicit selection validates eligibility', async () => {
    const ents = [mkEnt({ id: 1, entitlementType: 'ORGANIZATION_EARNING', amount: 900, collector: 'courtzon' })];
    vi.spyOn(financialEntitlementService, 'getAvailableForOrganisation').mockResolvedValue(ents);
    vi.spyOn(unifiedSettlementRepository, 'create').mockResolvedValue(1);
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);

    await expect(unifiedSettlementService.create({ orgId: 1, selectedEntitlementIds: [999], requestedBy: 9, requestedByRole: 'admin' }))
      .rejects.toThrow(/not eligible/);
    expect(unifiedSettlementRepository.create).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalled();
  });

  it('create fails when no entitlements are eligible', async () => {
    vi.spyOn(financialEntitlementService, 'getAvailableForOrganisation').mockResolvedValue([]);
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    await expect(unifiedSettlementService.create({ orgId: 1, requestedBy: 9, requestedByRole: 'admin' }))
      .rejects.toThrow(/No eligible/);
    expect(conn.rollback).toHaveBeenCalled();
  });

  it('preview nets CourtZon commission OUT of the organisation payable (810, not 850)', async () => {
    const ents = [
      mkEnt({ id: 1, entitlementType: 'ORGANIZATION_EARNING', amount: 810, collector: 'courtzon' }),
      mkEnt({ id: 2, entitlementType: 'COURTZON_COMMISSION', amount: 40, collector: 'courtzon' }),
    ];
    vi.spyOn(financialEntitlementService, 'getAvailableForOrganisation').mockResolvedValue(ents);

    const result = await unifiedSettlementService.preview(1);

    // Both entitlement rows are returned (commission remains part of the pool/composition)…
    expect(result.entitlements).toHaveLength(2);
    expect(result.selectedIds).toEqual([1, 2]);
    // …but the organisation payable is the org net only — NEVER earning + commission.
    expect(result.financials.courtzonOwedToOrg).toBe(810);
    expect(result.financials.orgOwedToCourtZon).toBe(0);
    expect(result.financials.finalAmount).toBe(810);
    expect(result.financials.totalCommission).toBe(40);
    // financialsAll (all-eligible, ignore exclusions) matches the full pool.
    expect(result.financialsAll.finalAmount).toBe(810);
    expect(result.financialsAll.courtzonOwedToOrg).toBe(810);
  });

  it('recordPayment finalizes entitlements as SETTLED and records payment', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({ id: 5, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1, final_amount: 600, settlement_direction: 'courtzon_to_org' });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    const detail = await unifiedSettlementService.recordPayment(5, { paymentMethod: 'bank_transfer', paymentReference: 'REF-1', paidBy: 9 });
    expect(financialEntitlementService.finalizeSettled).toHaveBeenCalledWith([1, 2], 5, 9, conn);
    const transitionExtra = (unifiedSettlementRepository.persistTransition as any).mock.calls[0][3];
    expect(transitionExtra.payment_reference).toBe('REF-1');
    expect(transitionExtra.paid_amount).toBe(600);
    expect(conn.commit).toHaveBeenCalled();
  });

  it('recordPayment on already-completed settlement is idempotent (no double finalize)', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({ id: 5, organisation_id: 1, settlement_status: 'completed', aggregate_version: 1, final_amount: 600, settlement_direction: 'courtzon_to_org' });
    vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await unifiedSettlementService.recordPayment(5, { paymentMethod: 'bank_transfer', paidBy: 9 });
    expect(financialEntitlementService.finalizeSettled).not.toHaveBeenCalled();
    expect(unifiedSettlementRepository.persistTransition).not.toHaveBeenCalled();
  });

  it('cancel releases reserved entitlements back to AVAILABLE', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({ id: 7, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1 });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(financialEntitlementService, 'releaseFromSettlement').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await unifiedSettlementService.cancel(7, 9, 'changed mind');
    expect(financialEntitlementService.releaseFromSettlement).toHaveBeenCalledWith([1, 2], 7, conn);
    expect((unifiedSettlementRepository.persistTransition as any).mock.calls[0][1]).toBe('cancelled');
  });

  it('cancel on completed settlement is rejected', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({ id: 7, organisation_id: 1, settlement_status: 'completed', aggregate_version: 1 });
    await expect(unifiedSettlementService.cancel(7, 9)).rejects.toThrow(/cannot cancel/i);
  });
});

describe('P3-7 — settlement:paid emit payload contract', () => {
  let conn: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventBusV2, 'emit').mockResolvedValue(undefined as any);
    const pool = getPool();
    vi.spyOn(pool, 'execute').mockResolvedValue([[], []] as any);
    conn = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async () => [[]]) };
  });

  async function stubPaymentSettlement(overrides: any) {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({
      id: 5,
      organisation_id: 1,
      settlement_status: 'requested',
      aggregate_version: 1,
      final_amount: 600,
      settlement_direction: 'courtzon_to_org',
      ...overrides,
    });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);
  }

  function paidPayload(): Record<string, any> {
    const calls = vi.mocked(eventBusV2.emit).mock.calls.filter((c: any) => c[0] === 'settlement:paid');
    return calls.length ? (calls[calls.length - 1][1] as Record<string, any>) : null as any;
  }

  it('COURTZON → ORGANIZATION: emits amount=paidAmount=final, lowercase direction, currency, ids', async () => {
    await stubPaymentSettlement({});
    await unifiedSettlementService.recordPayment(5, { paymentMethod: 'bank_transfer', paymentReference: 'REF-1', paidBy: 9 });

    const paidCalls = vi.mocked(eventBusV2.emit).mock.calls.filter((c: any) => c[0] === 'settlement:paid');
    expect(paidCalls).toHaveLength(1);

    const p = paidPayload();
    expect(p.settlementId).toBe(5);
    expect(p.organisationId).toBe(1);
    expect(p.amount).toBe(600);
    expect(p.paidAmount).toBe(600);
    expect(p.direction).toBe('courtzon_to_org');
    expect(p.currency).toBe('EGP');
  });

  it('ORGANIZATION → COURTZON: emits amount=paidAmount=final, lowercase direction, currency', async () => {
    await stubPaymentSettlement({ final_amount: 300, settlement_direction: 'org_to_courtzon' });
    await unifiedSettlementService.recordPayment(5, { paidBy: 9 });

    const p = paidPayload();
    expect(p.amount).toBe(300);
    expect(p.paidAmount).toBe(300);
    expect(p.direction).toBe('org_to_courtzon');
    expect(p.currency).toBe('EGP');
  });

  it('ZERO_BALANCE: emits amount=paidAmount=0 and direction null (listener safely no-ops)', async () => {
    await stubPaymentSettlement({ final_amount: 0, settlement_direction: null });
    await unifiedSettlementService.recordPayment(5, { paidBy: 9 });

    const p = paidPayload();
    expect(p.amount).toBe(0);
    expect(p.paidAmount).toBe(0);
    expect(p.direction).toBeNull();
    // 0 amount → accounting listener `amount <= 0` guard prevents any posting.
  });

  it('backward compatibility: paidAmount retained; no consumer field removed', async () => {
    await stubPaymentSettlement({});
    await unifiedSettlementService.recordPayment(5, { paymentMethod: 'bank_transfer', paidBy: 9 });

    const p = paidPayload();
    // Both the new contract field and the legacy field are present.
    expect(p.amount).toBe(600);
    expect(p.paidAmount).toBe(600);
    expect('amount' in p).toBe(true);
    expect('paidAmount' in p).toBe(true);
    expect(p.paymentMethod).toBe('bank_transfer');
    expect(p.paidBy).toBe(9);
  });
});

// ============================================================================
// Integrity guards: a settlement with no linked entitlements must never be
// finalized or cancelled. Pre-207 such a settlement could be paid (posting GL
// from the stored final_amount) or cancelled (releasing nothing) while the
// reserved entitlements stayed stranded forever.
// ============================================================================
describe('Unified Settlement Service — empty composition guards', () => {
  let conn: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventBusV2, 'emit').mockResolvedValue(undefined as any);
    const pool = getPool();
    vi.spyOn(pool, 'execute').mockResolvedValue([[], []] as any);
    conn = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async () => [[]]) };
  });

  it('recordPayment refuses a settlement with no linked entitlements and changes nothing', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({
      id: 3713,
      organisation_id: 1,
      settlement_status: 'requested',
      aggregate_version: 1,
      final_amount: 630,
      settlement_direction: 'courtzon_to_org',
    });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([]);
    const finalize = vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    const transition = vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await expect(
      unifiedSettlementService.recordPayment(3713, { paymentMethod: 'bank_transfer', paidBy: 9 }),
    ).rejects.toThrow(/no linked entitlements/);

    expect(finalize).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
    expect(
      vi.mocked(eventBusV2.emit).mock.calls.filter((c: any) => c[0] === 'settlement:paid'),
    ).toHaveLength(0);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalled();
  });

  it('cancel refuses a settlement with no linked entitlements and changes nothing', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({
      id: 3713,
      organisation_id: 1,
      settlement_status: 'requested',
      aggregate_version: 1,
    });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([]);
    const release = vi.spyOn(financialEntitlementService, 'releaseFromSettlement').mockResolvedValue(undefined);
    const transition = vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await expect(unifiedSettlementService.cancel(3713, 9, 'no links')).rejects.toThrow(
      /no linked entitlements/,
    );

    expect(release).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
    expect(
      vi.mocked(eventBusV2.emit).mock.calls.filter((c: any) => c[0] === 'settlement:cancelled'),
    ).toHaveLength(0);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalled();
  });

  it('recordPayment still finalizes a normal settlement (guard is not over-broad)', async () => {
    const { getPool } = await import('../../../database/mysql.js');
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockResolvedValue({
      id: 12,
      organisation_id: 1,
      settlement_status: 'requested',
      aggregate_version: 1,
      final_amount: 630,
      settlement_direction: 'courtzon_to_org',
    });
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    const finalize = vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await unifiedSettlementService.recordPayment(12, { paidBy: 9 });

    expect(finalize).toHaveBeenCalledWith([1, 2], 12, 9, conn);
    expect(conn.commit).toHaveBeenCalled();
  });
});

describe('Unified Settlement — transaction lifecycle after COMMIT', () => {
  let conn: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventBusV2, 'emit').mockResolvedValue(undefined as any);
    vi.spyOn(getPool(), 'execute').mockResolvedValue([[], []] as any);
    conn = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async () => [[]]) };
    vi.spyOn(getPool(), 'getConnection').mockResolvedValue(conn);
  });

  it('create: a post-commit detail read failure never rolls back and releases once', async () => {
    vi.spyOn(financialEntitlementService, 'getAvailableForOrganisation').mockResolvedValue([
      mkEnt({ id: 1, entitlementType: 'ORGANIZATION_EARNING', amount: 900, collector: 'courtzon' }),
    ]);
    vi.spyOn(financialEntitlementService, 'reserveForSettlement').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'create').mockResolvedValue(101);
    vi.spyOn(unifiedSettlementRepository, 'linkEntitlements').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId').mockRejectedValue(new Error('detail read failed'));

    await expect(unifiedSettlementService.create({ orgId: 1, requestedBy: 9, requestedByRole: 'admin' }))
      .rejects.toThrow('detail read failed');

    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('recordPayment: a post-commit detail read failure never rolls back and releases once', async () => {
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId')
      .mockResolvedValueOnce({ id: 5, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1, final_amount: 600, settlement_direction: 'courtzon_to_org' } as any)
      .mockRejectedValueOnce(new Error('detail read failed'));
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(financialEntitlementService, 'finalizeSettled').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await expect(unifiedSettlementService.recordPayment(5, { paidBy: 9 }))
      .rejects.toThrow('detail read failed');

    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('recordPayment idempotent path: detail failure does not cause a second rollback or release', async () => {
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId')
      .mockResolvedValueOnce({ id: 5, organisation_id: 1, settlement_status: 'completed', aggregate_version: 1, final_amount: 600, settlement_direction: 'courtzon_to_org' } as any)
      .mockRejectedValueOnce(new Error('detail read failed'));

    await expect(unifiedSettlementService.recordPayment(5, { paidBy: 9 }))
      .rejects.toThrow('detail read failed');

    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('cancel: a post-commit detail read failure never rolls back and releases once', async () => {
    vi.spyOn(unifiedSettlementRepository, 'findBySettlementId')
      .mockResolvedValueOnce({ id: 7, organisation_id: 1, settlement_status: 'requested', aggregate_version: 1 } as any)
      .mockRejectedValueOnce(new Error('detail read failed'));
    vi.spyOn(unifiedSettlementRepository, 'findEntitlementIds').mockResolvedValue([1, 2]);
    vi.spyOn(financialEntitlementService, 'releaseFromSettlement').mockResolvedValue(undefined);
    vi.spyOn(unifiedSettlementRepository, 'persistTransition').mockResolvedValue(undefined);

    await expect(unifiedSettlementService.cancel(7, 9)).rejects.toThrow('detail read failed');

    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});