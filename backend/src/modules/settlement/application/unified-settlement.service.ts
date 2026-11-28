import type mysql from 'mysql2/promise';
import { NotFoundError, ConflictError, ForbiddenError } from '../../../shared/errors/app-error.js';
import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import {
  createTransactionContext,
  discardTransactionHooks,
  flushTransactionHooks,
  runWithTransactionContext,
  type TransactionContextHandle,
} from '../../../database/database.transaction.js';
import { financialEntitlementService } from '../../financial/application/financial-entitlement.service.js';
import { unifiedSettlementRepository } from '../infrastructure/repositories/unified-settlement.repository.js';
import { computeSettlementFinancials, type SettlementDirectionType } from './unified-settlement-calc.js';

const log = createModuleLogger('unified-settlement');

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SettlementDetail {
  settlement: any;
  entitlements: any[];
  financials: ReturnType<typeof computeSettlementFinancials>;
}

/**
 * Caller-owned transaction support. When `connection` is supplied, this service
 * participates in the caller's transaction and NEVER begins, commits, rolls
 * back or releases it. Used by booking settlement so settlement cannot commit
 * independently of the booking it belongs to.
 */
export interface SettlementWriteOptions {
  connection?: mysql.PoolConnection;
}

export const unifiedSettlementService = {
  /**
   * Read-only preview of a settlement for an organization. Loads all eligible
   * AVAILABLE entitlements, optionally excludes specific ones, and computes the
   * two parties' positions + net direction. Does NOT mutate anything.
   */
  async preview(orgId: number, excludeEntitlementIds: number[] = []): Promise<{
    entitlements: any[];
    selectedIds: number[];
    excludedIds: number[];
    financials: ReturnType<typeof computeSettlementFinancials>;
    financialsAll: ReturnType<typeof computeSettlementFinancials>;
  }> {
    const eligible = await financialEntitlementService.getAvailableForOrganisation(orgId);
    const excludedSet = new Set(excludeEntitlementIds.map(Number));
    const selected = eligible.filter((e) => !excludedSet.has(e.id));
    const selectedIds = selected.map((e) => e.id);
    const financials = computeSettlementFinancials(selected.map((e) => ({
      id: e.id,
      organisationId: e.organisation_id,
      entitlementType: e.entitlement_type,
      amount: Number(e.amount),
      collector: e.collector,
    })));
    // Canonical financials over ALL eligible entitlements (ignoring exclusions)
    // so callers can show the full "available to settle" position without
    // independently summing mixed-direction entitlement amounts.
    const financialsAll = computeSettlementFinancials(eligible.map((e) => ({
      id: e.id,
      organisationId: e.organisation_id,
      entitlementType: e.entitlement_type,
      amount: Number(e.amount),
      collector: e.collector,
    })));
    return { entitlements: eligible, selectedIds, excludedIds: [...excludedSet], financials, financialsAll };
  },

  /**
   * Atomically create a settlement: validate + reserve the selected AVAILABLE
   * entitlements (ON_HOLD + settlement_id) and link them. Runs in one DB
   * transaction. The uk_se_entitlement unique constraint + row reservation
   * guarantee an entitlement never enters two settlements.
   */
  async create(data: {
    orgId: number;
    excludeEntitlementIds?: number[];
    selectedEntitlementIds?: number[];
    batchCode?: string;
    requestedBy: number;
    requestedByRole: string;
    notes?: string;
  }, options?: SettlementWriteOptions): Promise<SettlementDetail> {
    const outerConn = options?.connection;
    const ownsTransaction = !outerConn;
    const conn = outerConn ?? await unifiedSettlementRepository.acquireConnection();
    const context: TransactionContextHandle | null = ownsTransaction
      ? createTransactionContext(conn)
      : null;
    let txFinalized = false;

    try {
      if (ownsTransaction) await conn.beginTransaction();

      // A shared connection borrows the caller's ALS context (and its commit);
      // a standalone call owns an explicit context so outbox writes are atomic.
      const runWork = <T>(work: () => Promise<T>): Promise<T> =>
        context ? runWithTransactionContext(context, work) : work();

      const settlementId = await runWork(async () => {
        const eligible = await financialEntitlementService.getAvailableForOrganisation(data.orgId, conn);

        let selectedIds: number[];
        if (data.selectedEntitlementIds && data.selectedEntitlementIds.length > 0) {
          // Explicit selection: verify each belongs to org + is AVAILABLE.
          const idSet = new Set(data.selectedEntitlementIds.map(Number));
          const selected = eligible.filter((e) => idSet.has(e.id));
          if (selected.length !== idSet.size) {
            throw new ConflictError('One or more selected entitlements are not eligible for settlement');
          }
          selectedIds = selected.map((e) => e.id);
        } else {
          // Default: all eligible, minus exclusions.
          const excludedSet = new Set((data.excludeEntitlementIds || []).map(Number));
          selectedIds = eligible.filter((e) => !excludedSet.has(e.id)).map((e) => e.id);
        }

        if (selectedIds.length === 0) {
          throw new ConflictError('No eligible AVAILABLE entitlements selected for settlement');
        }

        const selectedEnts = eligible.filter((e) => selectedIds.includes(e.id));
        const financials = computeSettlementFinancials(selectedEnts.map((e) => ({
          id: e.id,
          organisationId: e.organisation_id,
          entitlementType: e.entitlement_type,
          amount: Number(e.amount),
          collector: e.collector,
        })));

        const batchCode = data.batchCode || generateBatchCode(new Date());

        const newId = await unifiedSettlementRepository.create({
          organisationId: data.orgId,
          branchId: null,
          requestedBy: data.requestedBy,
          requestedByRole: data.requestedByRole,
          batchCode,
          settlementType: 'unified',
          organizationPosition: financials.orgOwedToCourtZon,
          courtzonPosition: financials.courtzonOwedToOrg,
          net: financials.net,
          direction: financials.direction,
          finalAmount: financials.finalAmount,
          commissionAmount: financials.totalCommission,
          grossAmount: round2(financials.totalOrgEarnings + financials.totalCommission),
          courtzonFee: financials.totalCommission,
          organizationNet: financials.totalOrgEarnings,
          onlineNetTotal: financials.courtzonOwedToOrg,
          codFeeTotal: financials.orgOwedToCourtZon,
          notes: data.notes,
        }, conn);

        // Reserve selected entitlements (ON_HOLD + settlement_id) and link them.
        await financialEntitlementService.reserveForSettlement(selectedIds, newId, conn);
        await unifiedSettlementRepository.linkEntitlements(newId, selectedIds, conn);

        // Durable outbox row joins the same transaction; delivery hooks run only
        // after the owning transaction commits (or are discarded on rollback).
        await eventBusV2.emit('settlement:created', {
          settlementId: newId,
          organisationId: data.orgId,
          requestedBy: data.requestedBy,
          batchCode,
          entitlementCount: selectedIds.length,
          courtzonOwedToOrg: financials.courtzonOwedToOrg,
          orgOwedToCourtZon: financials.orgOwedToCourtZon,
          net: financials.net,
          direction: financials.direction,
          finalAmount: financials.finalAmount,
        });

        log.info({ settlementId: newId, orgId: data.orgId, selected: selectedIds.length, batchCode }, 'Unified settlement created');
        return newId;
      });

      if (ownsTransaction) {
        await conn.commit();
        txFinalized = true;
        await flushTransactionHooks(context!, 'unifiedSettlement.create');
      }
      return await this.get(settlementId, conn);
    } catch (err) {
      // Post-commit detail reads must never roll back a completed transaction.
      if (ownsTransaction && !txFinalized) {
        if (context) discardTransactionHooks(context);
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      if (ownsTransaction) conn.release();
    }
  },

  async get(settlementId: number, conn?: mysql.PoolConnection): Promise<SettlementDetail> {
    const settlement = await unifiedSettlementRepository.findBySettlementId(settlementId, conn);
    if (!settlement) throw new NotFoundError('Settlement not found');
    const entitlementIds = await unifiedSettlementRepository.findEntitlementIds(settlementId, conn);
    const ents = await unifiedSettlementRepository.findEntitlementsByIds(entitlementIds, conn);
    const financials = computeSettlementFinancials(ents.map((e) => ({
      id: e.id,
      organisationId: e.organisation_id,
      entitlementType: e.entitlement_type,
      amount: Number(e.amount),
      collector: e.collector,
    })));
    return { settlement, entitlements: ents, financials };
  },

  /**
   * Record the final payment for a settlement and finalize the selected
   * entitlements as SETTLED (immutable). For ZERO_BALANCE, no payment is
   * required but the entitlements are still finalized. Idempotent against
   * duplicate payment calls.
   */
  async recordPayment(settlementId: number, data: {
    paymentMethod?: string;
    paymentReference?: string;
    paidAmount?: number;
    paidBy: number;
  }, options?: SettlementWriteOptions): Promise<SettlementDetail> {
    const outerConn = options?.connection;
    const ownsTransaction = !outerConn;
    const conn = outerConn ?? await unifiedSettlementRepository.acquireConnection();
    const context: TransactionContextHandle | null = ownsTransaction
      ? createTransactionContext(conn)
      : null;
    let txFinalized = false;
    try {
      if (ownsTransaction) await conn.beginTransaction();

      const runWork = <T>(work: () => Promise<T>): Promise<T> =>
        context ? runWithTransactionContext(context, work) : work();

      return await runWork(async () => {
      const settlement = await unifiedSettlementRepository.findBySettlementId(settlementId, conn);
      if (!settlement) throw new NotFoundError('Settlement not found');
      if (settlement.settlement_status === 'completed' || settlement.settlement_status === 'paid') {
        // Idempotent: already finalized, no state change. A standalone call
        // ends its own transaction; a shared call leaves the owner's open.
        if (ownsTransaction) {
          await conn.rollback();
          txFinalized = true;
          if (context) discardTransactionHooks(context);
        }
        return this.get(settlementId, conn);
      }
      if (!['requested', 'pending_approval', 'approved'].includes(settlement.settlement_status)) {
        throw new ConflictError(`Cannot record payment for settlement in status ${settlement.settlement_status}`);
      }

      const direction = settlement.settlement_direction
        ? (settlement.settlement_direction === 'courtzon_to_org' ? 'COURTZON_TO_ORGANIZATION' : 'ORGANIZATION_TO_COURTZON')
        : 'ZERO_BALANCE';
      // FINANCIAL INTEGRITY: the accounting amount is ALWAYS the authoritative
      // server-computed final_amount (0 for ZERO_BALANCE). A client-supplied
      // paidAmount is informational only — it is never persisted and never used
      // for the GL posting, so a caller with settlements.pay cannot post a cash
      // movement that diverges from the entitlement economics.
      const paidAmount = direction === 'ZERO_BALANCE' ? 0 : round2(Number(settlement.final_amount) || 0);
      if (data.paidAmount != null && round2(data.paidAmount) !== paidAmount) {
        log.warn({ settlementId, clientPaidAmount: round2(data.paidAmount), authoritativePaidAmount: paidAmount }, 'Client-supplied settlement paidAmount ignored (informational only)');
      }

      const entitlementIds = await unifiedSettlementRepository.findEntitlementIds(settlementId, conn);

      // FINANCIAL INTEGRITY: a settlement with no linked entitlements must never
      // be finalized. Payment would post from the stored `final_amount` while
      // settling nothing, and the settlement would become terminal (`completed`),
      // leaving the reserved entitlements permanently un-settleable. Fail before
      // any state change, GL event or audit write.
      if (entitlementIds.length === 0) {
        throw new ConflictError(
          `Settlement ${settlementId} has no linked entitlements — refusing to record payment`,
        );
      }

      // Finalize entitlements as SETTLED (atomic).
      await financialEntitlementService.finalizeSettled(entitlementIds, settlementId, data.paidBy, conn);

      await unifiedSettlementRepository.persistTransition(settlementId, 'completed', settlement.aggregate_version, {
        payment_method: data.paymentMethod ?? null,
        payment_reference: data.paymentReference ?? null,
        paid_amount: paidAmount,
        paid_by: data.paidBy,
        paid_at: new Date(),
        completed_at: new Date(),
      }, conn);

      // Durable outbox row joins the transaction; delivery waits for the
      // owner's COMMIT, so listeners never observe an uncommitted payment.
      await eventBusV2.emit('settlement:paid', {
        settlementId,
        organisationId: settlement.organisation_id,
        paidBy: data.paidBy,
        amount: paidAmount,
        direction: settlement.settlement_direction ?? null,
        currency: 'EGP',
        paidAmount,
        paymentMethod: data.paymentMethod ?? null,
        paymentReference: data.paymentReference ?? null,
        // Explicit online (CourtZon-held → owed to org) vs COD (org-held →
        // owed to CourtZon) split, persisted at settlement creation, so the GL
        // settlement:paid handler can clear the FULL merchant payable AND the
        // FULL COD commission receivable against the net cash movement.
        onlineNet: settlement.online_net_total != null ? Number(settlement.online_net_total) : 0,
        codFee: settlement.cod_fee_total != null ? Number(settlement.cod_fee_total) : 0,
      });

      if (ownsTransaction) {
        await conn.commit();
        txFinalized = true;
        await flushTransactionHooks(context!, 'unifiedSettlement.recordPayment');
      }

      log.info({ settlementId, paidAmount, direction }, 'Unified settlement finalized as paid');
      return this.get(settlementId, conn);
      });
    } catch (err) {
      if (ownsTransaction && !txFinalized) {
        if (context) discardTransactionHooks(context);
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      if (ownsTransaction) conn.release();
    }
  },

  /**
   * Cancel a settlement before payment, releasing the reserved entitlements back
   * to AVAILABLE. Only allowed before final payment.
   */
  async cancel(settlementId: number, cancelledBy: number, reason?: string, options?: SettlementWriteOptions): Promise<SettlementDetail> {
    const outerConn = options?.connection;
    const ownsTransaction = !outerConn;
    const conn = outerConn ?? await unifiedSettlementRepository.acquireConnection();
    const context: TransactionContextHandle | null = ownsTransaction
      ? createTransactionContext(conn)
      : null;
    let txFinalized = false;
    try {
      if (ownsTransaction) await conn.beginTransaction();

      const runWork = <T>(work: () => Promise<T>): Promise<T> =>
        context ? runWithTransactionContext(context, work) : work();

      return await runWork(async () => {
      const settlement = await unifiedSettlementRepository.findBySettlementId(settlementId, conn);
      if (!settlement) throw new NotFoundError('Settlement not found');
      if (['completed', 'paid', 'cancelled'].includes(settlement.settlement_status)) {
        throw new ConflictError(`Cannot cancel settlement in status ${settlement.settlement_status}`);
      }

      const entitlementIds = await unifiedSettlementRepository.findEntitlementIds(settlementId, conn);

      // FINANCIAL INTEGRITY: cancelling a settlement with no linked entitlements
      // would release nothing yet mark it `cancelled`, stranding the reserved
      // entitlements (they would stay ON_HOLD with no discovery path). Fail loudly
      // instead of performing a no-op cancellation.
      if (entitlementIds.length === 0) {
        throw new ConflictError(
          `Settlement ${settlementId} has no linked entitlements — refusing to cancel`,
        );
      }

      await financialEntitlementService.releaseFromSettlement(entitlementIds, settlementId, conn);

      await unifiedSettlementRepository.persistTransition(settlementId, 'cancelled', settlement.aggregate_version, {
        rejected_reason: reason ?? null,
      }, conn);

      // Durable outbox row joins the transaction; delivery waits for commit.
      await eventBusV2.emit('settlement:cancelled', {
        settlementId,
        organisationId: settlement.organisation_id,
        cancelledBy,
        reason: reason ?? null,
      });

      if (ownsTransaction) {
        await conn.commit();
        txFinalized = true;
        await flushTransactionHooks(context!, 'unifiedSettlement.cancel');
      }

      log.info({ settlementId, cancelledBy }, 'Unified settlement cancelled');
      return this.get(settlementId, conn);
      });
    } catch (err) {
      if (ownsTransaction && !txFinalized) {
        if (context) discardTransactionHooks(context);
        try { await conn.rollback(); } catch { /* preserve the original error */ }
      }
      throw err;
    } finally {
      if (ownsTransaction) conn.release();
    }
  },

  async list(filters: { status?: string; orgId?: number; orgIds?: number[]; batchCode?: string; page: number; limit: number }) {
    return unifiedSettlementRepository.findSettlements(filters);
  },

  /**
   * Read-only export payload: every settlement matching the filters (all pages,
   * not just the current page) with its canonical financials recomputed from
   * the linked financial_entitlements via computeSettlementFinancials — the SAME
   * authority the detail endpoint uses. Nothing is recalculated independently.
   */
  async listForExport(filters: { status?: string; orgId?: number; orgIds?: number[]; batchCode?: string }): Promise<any[]> {
    const settlements: any[] = [];
    let page = 1;
    const limit = 100;
    // Loop pages until we have fetched every matching settlement.
    for (;;) {
      const result = await unifiedSettlementRepository.findSettlements({ ...filters, page, limit });
      settlements.push(...result.data);
      if (page * limit >= result.total || result.data.length === 0) break;
      page += 1;
    }
    if (!settlements.length) return [];

    // Batch-fetch the settlement → entitlement links + entitlement rows.
    const ids = settlements.map((s: any) => s.id);
    const linkRows = await unifiedSettlementRepository.findSettlementEntitlementLinks(ids);
    const entitlementIds = linkRows.map((r: any) => r.entitlement_id);
    const entitlements = await unifiedSettlementRepository.findEntitlementsByIds(entitlementIds);
    const entById = new Map<number, any>(entitlements.map((e: any) => [e.id, e]));
    const linksBySettlement = new Map<number, number[]>();
    for (const link of linkRows) {
      const list = linksBySettlement.get(Number(link.settlement_id)) || [];
      list.push(Number(link.entitlement_id));
      linksBySettlement.set(Number(link.settlement_id), list);
    }

    return settlements.map((s: any) => {
      const idsForSettlement = linksBySettlement.get(Number(s.id)) || [];
      const ents = idsForSettlement.map((id) => entById.get(id)).filter(Boolean);
      const financials = computeSettlementFinancials(ents.map((e: any) => ({
        id: e.id,
        organisationId: e.organisation_id,
        entitlementType: e.entitlement_type,
        amount: Number(e.amount),
        collector: e.collector,
      })));
      return { settlement: s, entitlements: ents, financials };
    });
  },
};

function generateBatchCode(date: Date): string {
  // UTC getters (container/pool run in UTC) so the batch label is stable and
  // independent of any server-local timezone.
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const seq = Math.floor(Math.random() * 999) + 1;
  return `SET-${y}-${m}-${day}-${String(seq).padStart(3, '0')}`;
}
