import type mysql from 'mysql2/promise';
import { getPool } from '../../../database/mysql.js';
import { financialEntitlementRepository } from '../infrastructure/repositories/financial-entitlement.repository.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { ConflictError } from '../../../shared/errors/app-error.js';
import {
  validateEntitlementAmount,
  isTerminal,
  planTransition,
  type CreateEntitlementInput,
  type EntitlementRecord,
  type EntitlementStatus,
} from '../domain/financial-entitlement-aggregate.js';

const log = createModuleLogger('financial-entitlement');
type RowData = mysql.RowDataPacket[];

export class FinancialEntitlementService {

  // ── Create entitlements (called by domain listeners) ──

  async createEntitlement(input: CreateEntitlementInput): Promise<number> {
    validateEntitlementAmount(input.entitlementType, input.amount);
    const id = await financialEntitlementRepository.create(input);
    log.info({ id, orgId: input.organisationId, type: input.entitlementType, source: input.sourceType, amount: input.amount }, 'Entitlement created');
    return id;
  }

  async createEntitlements(inputs: CreateEntitlementInput[], conn?: mysql.PoolConnection): Promise<number[]> {
    const ids: number[] = [];
    for (const input of inputs) {
      validateEntitlementAmount(input.entitlementType, input.amount);
      const id = await financialEntitlementRepository.create(input, conn);
      ids.push(id);
    }
    return ids;
  }

  // ── Activation (called by BullMQ worker or directly) ──

  async activateEntitlements(batchSize: number = 200): Promise<number> {
    const pending = await financialEntitlementRepository.findPendingForActivation(batchSize);
    if (!pending.length) return 0;

    const ids = pending.map(e => e.id);
    const activated = await financialEntitlementRepository.batchActivate(ids);

    for (const e of pending) {
      eventBusV2.emit('entitlement:activated', {
        entitlementId: e.id,
        publicId: e.public_id,
        organisationId: e.organisation_id,
        entitlementType: e.entitlement_type,
        sourceType: e.source_type,
        sourceId: e.source_id,
        amount: e.amount,
        currency: e.currency,
      } as any);
    }

    log.info({ activated }, 'Batch activated entitlements');
    return activated;
  }

  // ── Hold / Release ──

  async holdEntitlement(id: number, reason: string): Promise<void> {
    const entitlement = await financialEntitlementRepository.findById(id);
    if (!entitlement) throw new ConflictError('Entitlement not found');
    if (isTerminal(entitlement.status)) throw new ConflictError(`Cannot hold entitlement in ${entitlement.status} status`);

    const { newVersion } = planTransition({
      fromStatus: entitlement.status,
      toStatus: 'ON_HOLD',
      currentVersion: entitlement.aggregate_version,
    });

    await financialEntitlementRepository.persistTransition(id, 'ON_HOLD', entitlement.aggregate_version, {
      hold_reason: reason,
    });

    eventBusV2.emit('entitlement:on-hold', {
      entitlementId: id,
      publicId: entitlement.public_id,
      organisationId: entitlement.organisation_id,
      reason,
    } as any);

    log.info({ id, reason }, 'Entitlement held');
  }

  async releaseEntitlement(id: number): Promise<void> {
    const entitlement = await financialEntitlementRepository.findById(id);
    if (!entitlement) throw new ConflictError('Entitlement not found');
    if (entitlement.status !== 'ON_HOLD') throw new ConflictError(`Cannot release entitlement in ${entitlement.status} status`);
    // LOW-1: a settlement reservation is not a generic hold. Releasing it here
    // would orphan the settlement — its settlement_entitlements link stays
    // active while the reservation disappears — and would bypass the settlement
    // transaction/version guards. The only valid path is settlement cancellation
    // (releaseFromSettlement), which runs inside that transaction.
    if (entitlement.settlement_id != null) {
      throw new ConflictError(
        `Entitlement ${id} is reserved by settlement ${entitlement.settlement_id}; release it through the settlement cancellation workflow`,
      );
    }

    await this.applyRelease(entitlement);

    eventBusV2.emit('entitlement:released', {
      entitlementId: id,
      publicId: entitlement.public_id,
      organisationId: entitlement.organisation_id,
    } as any);

    log.info({ id }, 'Entitlement released');
  }

  /**
   * The pure ON_HOLD -> AVAILABLE write (optimistic version guard), with no
   * logging or event emission. Callers own the transaction boundary and the
   * after-commit side effects, so a rolled-back bulk operation can never emit a
   * release event.
   */
  private async applyRelease(entitlement: EntitlementRecord, conn?: mysql.PoolConnection): Promise<void> {
    planTransition({
      fromStatus: 'ON_HOLD',
      toStatus: 'AVAILABLE',
      currentVersion: entitlement.aggregate_version,
    });

    await financialEntitlementRepository.persistTransition(
      entitlement.id,
      'AVAILABLE',
      entitlement.aggregate_version,
      {
        hold_reason: null,
        // Defensive: validation proves settlement_id is NULL; keeping the field
        // explicit preserves the active-reservation invariant.
        settlement_id: null,
      },
      conn,
    );
  }

  // ── Cancel ──

  async cancelEntitlement(id: number, reason: string): Promise<void> {
    const entitlement = await financialEntitlementRepository.findById(id);
    if (!entitlement) throw new ConflictError('Entitlement not found');
    if (isTerminal(entitlement.status)) throw new ConflictError(`Cannot cancel entitlement in ${entitlement.status} status`);

    // ALWAYS-BLOCK: a settlement reservation is not a generic hold. Cancelling
    // it would strand the settlement — finalizeSettled() and
    // releaseFromSettlement() both require ON_HOLD + settlement_id — leaving the
    // settlement unpayable and uncancellable. The ONLY approved release path is
    // official settlement cancellation (releaseFromSettlement).
    if (entitlement.settlement_id != null) {
      throw new ConflictError(
        `Entitlement ${id} is reserved by settlement ${entitlement.settlement_id}; ` +
          `cancel the settlement through the settlement cancellation workflow before cancelling the entitlement`,
      );
    }

    const { newVersion } = planTransition({
      fromStatus: entitlement.status,
      toStatus: 'CANCELLED',
      currentVersion: entitlement.aggregate_version,
    });

    await financialEntitlementRepository.persistTransition(id, 'CANCELLED', entitlement.aggregate_version, {
      cancelled_reason: reason,
    });

    eventBusV2.emit('entitlement:cancelled', {
      entitlementId: id,
      publicId: entitlement.public_id,
      organisationId: entitlement.organisation_id,
      sourceType: entitlement.source_type,
      sourceId: entitlement.source_id,
      amount: entitlement.amount,
      reason,
    } as any);

    log.info({ id, reason }, 'Entitlement cancelled');
  }

  // ── Cancel by source (used for booking refunds) ──

  async cancelBySource(sourceType: string, sourceId: number, reason: string): Promise<number> {
    return this.cancelBySourceIds(sourceType, [sourceId], reason);
  }

  /**
   * Cancel all non-terminal entitlements for a set of source IDs (e.g. all
   * order_items of a cancelled/refunded marketplace order). Skips SETTLED and
   * already-CANCELLED records; optimistic-lock conflicts are logged and skipped.
   */
  async cancelBySourceIds(sourceType: string, sourceIds: number[], reason: string): Promise<number> {
    const entitlements = await financialEntitlementRepository.findBySourceIds(sourceType as any, sourceIds);

    // Batch preflight: fail the WHOLE batch BEFORE the first mutation when any
    // non-terminal target is settlement-reserved. The loop below is intentionally
    // per-record (autocommit) — it is NOT made atomic here — so a mid-loop throw
    // would leave earlier rows cancelled. Validating up-front keeps the existing
    // transaction semantics while guaranteeing no partial cross-state write.
    const reserved = entitlements.filter((e) => !isTerminal(e.status) && e.settlement_id != null);
    if (reserved.length) {
      const settlementIds = [...new Set(reserved.map((e) => Number(e.settlement_id)))].sort((a, b) => a - b);
      throw new ConflictError(
        `Refund/cancellation blocked: entitlement(s) ${reserved.map((e) => e.id).join(', ')} of ${sourceType} source(s) ` +
          `${sourceIds.join(', ')} are reserved by settlement(s) ${settlementIds.join(', ')}. ` +
          'Cancel the settlement through the settlement cancellation workflow so its reservations are released, then retry.',
      );
    }

    let cancelled = 0;
    for (const e of entitlements) {
      if (isTerminal(e.status)) continue;
      try {
        await this.cancelEntitlement(e.id, reason);
        cancelled++;
      } catch (err: any) {
        if (err?.message?.includes('version conflict')) {
          log.warn({ entitlementId: e.id, err: err.message }, 'Optimistic lock conflict during cancelBySourceIds — skipping');
          continue;
        }
        throw err;
      }
    }
    return cancelled;
  }

  /**
   * Hold all non-terminal entitlements for a set of source IDs (e.g. disputed
   * order_items). Used by the complaint system to freeze disputed funds.
   */
  async holdBySourceIds(sourceType: string, sourceIds: number[], reason: string): Promise<number> {
    const entitlements = await financialEntitlementRepository.findBySourceIds(sourceType as any, sourceIds);
    let held = 0;
    for (const e of entitlements) {
      if (isTerminal(e.status) || e.status === 'ON_HOLD') continue;
      try {
        await this.holdEntitlement(e.id, reason);
        held++;
      } catch (err: any) {
        if (err?.message?.includes('version conflict')) {
          log.warn({ entitlementId: e.id, err: err.message }, 'Optimistic lock conflict during holdBySourceIds — skipping');
          continue;
        }
        throw err;
      }
    }
    return held;
  }

  /**
   * Release ALL ON_HOLD entitlements for a set of source IDs, atomically.
   *
   * The previous implementation looped over `releaseEntitlement()` (one implicit
   * transaction per row), so a later 409 — e.g. a settlement-reserved
   * entitlement — left earlier releases committed. This version:
   *   1. opens ONE transaction on the caller-side connection;
   *   2. locks the whole target set with `SELECT ... FOR UPDATE` (deterministic
   *      `ORDER BY id`) so no reservation can appear between validate and write;
   *   3. validates every ON_HOLD target before the first write;
   *   4. writes every transition with the optimistic version guard on that same
   *      connection;
   *   5. commits, and only then emits `entitlement:released`.
   * Any validation or write error rolls the entire operation back.
   *
   * Eligibility is unchanged: only ON_HOLD rows are released; other statuses are
   * untouched. Settlement reservations are never released through this path.
   */
  async releaseBySourceIds(sourceType: string, sourceIds: number[]): Promise<number> {
    if (!sourceIds.length) return 0;

    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const entitlements = await financialEntitlementRepository.findBySourceIds(
        sourceType as any,
        sourceIds,
        conn,
        true,
      );
      const targets = entitlements.filter((e) => e.status === 'ON_HOLD');

      // Validate the complete set BEFORE the first write.
      for (const e of targets) {
        if (e.settlement_id != null) {
          throw new ConflictError(
            `Entitlement ${e.id} is reserved by settlement ${e.settlement_id}; release it through the settlement cancellation workflow`,
          );
        }
      }

      // Every write uses the same transaction connection (optimistic version
      // guard inside persistTransition).
      for (const e of targets) {
        await this.applyRelease(e, conn);
      }

      await conn.commit();

      // After-commit side effects only: a rolled-back operation emits nothing.
      for (const e of targets) {
        eventBusV2.emit('entitlement:released', {
          entitlementId: e.id,
          publicId: e.public_id,
          organisationId: e.organisation_id,
        } as any);
        log.info({ id: e.id }, 'Entitlement released');
      }

      return targets.length;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Activate marketplace entitlements whose delivery complaint window has passed.
   * Called by the scheduled complaint-period worker. Idempotent (only PENDING rows
   * are activated). Returns the number activated.
   */
  async activateMarketplaceEligible(periodDays: number, batchSize: number = 200): Promise<number> {
    const pending = await financialEntitlementRepository.findPendingMarketplaceDueForActivation(periodDays, batchSize);
    if (!pending.length) return 0;

    const ids = pending.map(e => e.id);
    const activated = await financialEntitlementRepository.batchActivate(ids);

    for (const e of pending) {
      eventBusV2.emit('entitlement:activated', {
        entitlementId: e.id,
        publicId: e.public_id,
        organisationId: e.organisation_id,
        entitlementType: e.entitlement_type,
        sourceType: e.source_type,
        sourceId: e.source_id,
        amount: e.amount,
        currency: e.currency,
      } as any);
    }

    log.info({ activated, periodDays }, 'Activated marketplace entitlements past complaint window');
    return activated;
  }

  // ── G11.4 — tournament activation ──

  /**
   * Activate TOURNAMENT entitlements whose business release condition is already
   * met. Called by the scheduled tournament activation worker.
   *
   *   CARD → only after the backing payment owns an ACTIVE gateway settlement
   *   CASH → only after the tournament's current draw is LOCKED
   *
   * Idempotent and concurrency-safe: only PENDING rows are matched and the bulk
   * activation is a guarded "WHERE status = 'PENDING'" UPDATE, so two concurrent
   * worker runs (or a worker run racing the refund-cancellation path) can never
   * double-activate, and a replay is a no-op. Returns the number of entitlements
   * that actually transitioned.
   */
  async activateTournamentEligible(
    paymentMethod: 'card' | 'cash',
    batchSize: number = 200,
  ): Promise<number> {
    const pending = await financialEntitlementRepository.findPendingTournamentDueForActivation(paymentMethod, batchSize);
    if (!pending.length) return 0;

    const activated = await financialEntitlementRepository.batchActivate(pending.map(e => e.id));

    if (activated > 0) {
      for (const e of pending) {
        try {
          eventBusV2.emit('entitlement:activated', {
            entitlementId: e.id,
            publicId: e.public_id,
            organisationId: e.organisation_id,
            entitlementType: e.entitlement_type,
            sourceType: e.source_type,
            sourceId: e.source_id,
            amount: e.amount,
            currency: e.currency,
            // Release reason, so the realtime/UI layer can explain WHY a
            // tournament position became available without re-deriving it.
            activationReason: paymentMethod === 'cash' ? 'tournament_draw_locked' : 'gateway_settlement_received',
          } as any);
        } catch (err) {
          log.error({ err, entitlementId: e.id }, 'Failed to emit entitlement:activated (tournament)');
        }
      }
    }

    log.info({ activated, paymentMethod, candidates: pending.length }, 'Activated tournament entitlements');
    return activated;
  }

  // ── Read ──

  async getEntitlement(id: number) {
    return financialEntitlementRepository.findById(id);
  }

  async getEntitlementByPublicId(publicId: string) {
    return financialEntitlementRepository.findByPublicId(publicId);
  }

  async getOrganisationEntitlements(orgId: number, filters: {
    status?: EntitlementStatus;
    entitlementType?: string;
    page: number;
    limit: number;
  }) {
    return financialEntitlementRepository.findByOrganisation({
      orgId,
      status: filters.status,
      entitlementType: filters.entitlementType as any,
      page: filters.page,
      limit: filters.limit,
    });
  }

  async getOrganisationBalance(orgId: number, status: EntitlementStatus): Promise<number> {
    return financialEntitlementRepository.sumByOrganisation(orgId, status);
  }

  async getEntitlementsBySource(sourceType: string, sourceId: number, conn?: mysql.PoolConnection) {
    return financialEntitlementRepository.findBySource(sourceType as any, sourceId, conn);
  }

  async getEntitlementsBySourceIds(sourceType: string, sourceIds: number[], conn?: mysql.PoolConnection) {
    return financialEntitlementRepository.findBySourceIds(sourceType as any, sourceIds, conn);
  }

  // ── Settlement linkage ──

  async getSettlementEntitlements(settlementId: number) {
    return financialEntitlementRepository.findBySettlement(settlementId);
  }

  async getAvailableForOrganisation(orgId: number, conn?: mysql.PoolConnection) {
    return financialEntitlementRepository.findAvailableForOrganisation(orgId, conn);
  }

  /**
   * Settlement-reservation preflight shared by every refund entry point
   * (Layer B of the settlement-cancellation integrity remediation).
   *
   * A refund MUST NOT run while an entitlement of the refunded source is still
   * reserved by an ACTIVE settlement: the reservation is `settlement_id` on a
   * non-terminal row (`reserveForSettlement`), and mutating it outside the
   * settlement workflow strands `finalizeSettled` / `releaseFromSettlement`.
   * The approved business sequence is: cancel the settlement through the
   * official settlement cancellation workflow (which releases the reservation),
   * then retry the refund.
   *
   * "Active reservation" = non-terminal row with a non-null `settlement_id`.
   * SETTLED rows intentionally KEEP `settlement_id` (finalizeSettled writes it)
   * and are NOT reservations — blocking them would forbid every legitimate
   * post-settlement refund. CANCELLED rows are terminal and never mutated by the
   * cancel paths anyway.
   *
   * Call this BEFORE any irreversible financial side effect (gateway refund,
   * wallet credit, payment refund, COD/detach reversal). Safe for internal
   * callers: it needs no HTTP context.
   */
  async assertNoActiveSettlementReservation(sourceType: string, sourceIds: number[]): Promise<void> {
    const ids = [...new Set((sourceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return;

    const entitlements = await financialEntitlementRepository.findBySourceIds(sourceType as any, ids);
    const reserved = entitlements.filter((e) => e.settlement_id != null && !isTerminal(e.status));
    if (!reserved.length) return;

    const settlementIds = [...new Set(reserved.map((e) => Number(e.settlement_id)))].sort((a, b) => a - b);
    throw new ConflictError(
      `Refund blocked: entitlement(s) ${reserved.map((e) => e.id).join(', ')} of ${sourceType} source(s) ` +
        `${ids.join(', ')} are reserved by settlement(s) ${settlementIds.join(', ')}. ` +
        'Cancel the settlement through the settlement cancellation workflow so its reservations are released, then retry the refund.',
    );
  }

  /**
   * Reserve AVAILABLE entitlements for a settlement: transition to ON_HOLD and
   * attach settlement_id, so they cannot enter another settlement. Runs on the
   * caller's transaction connector (atomic with settlement creation).
   */
  async reserveForSettlement(ids: number[], settlementId: number, conn: mysql.PoolConnection): Promise<void> {
    for (const id of ids) {
      const ent = await financialEntitlementRepository.findById(id, conn);
      if (!ent) throw new ConflictError(`Entitlement ${id} not found`);
      if (ent.status === 'ON_HOLD' && ent.settlement_id === settlementId) continue; // already reserved for this settlement
      if (ent.status !== 'AVAILABLE') {
        throw new ConflictError(`Entitlement ${id} is not AVAILABLE (status ${ent.status})`);
      }
      planTransition({ fromStatus: ent.status, toStatus: 'ON_HOLD', currentVersion: ent.aggregate_version });
      await financialEntitlementRepository.persistTransition(id, 'ON_HOLD', ent.aggregate_version, {
        hold_reason: `Settlement reserved (${settlementId})`,
        settlement_id: settlementId,
      }, conn);
    }
  }

  /**
   * Finalize ON_HOLD entitlements of a settlement as SETTLED (immutable).
   * Runs on the caller's transaction connector (atomic with payment recording).
   */
  async finalizeSettled(ids: number[], settlementId: number, paidBy: number | null, conn: mysql.PoolConnection): Promise<void> {
    for (const id of ids) {
      const ent = await financialEntitlementRepository.findById(id, conn);
      if (!ent) throw new ConflictError(`Entitlement ${id} not found`);
      if (ent.status === 'SETTLED') continue; // already settled — idempotent
      if (ent.status !== 'ON_HOLD' || ent.settlement_id !== settlementId) {
        throw new ConflictError(`Entitlement ${id} is not reserved for this settlement (status ${ent.status})`);
      }
      planTransition({ fromStatus: ent.status, toStatus: 'SETTLED', currentVersion: ent.aggregate_version });
      await financialEntitlementRepository.persistTransition(id, 'SETTLED', ent.aggregate_version, {
        settled_by: paidBy,
        settlement_id: settlementId,
        hold_reason: null,
      }, conn);
    }
  }

  /**
   * Release ON_HOLD entitlements back to AVAILABLE when a settlement is
   * cancelled before payment. Clears the settlement reservation. Runs on the
   * caller's transaction connector (atomic with settlement cancellation).
   */
  async releaseFromSettlement(ids: number[], settlementId: number, conn: mysql.PoolConnection): Promise<void> {
    for (const id of ids) {
      const ent = await financialEntitlementRepository.findById(id, conn);
      if (!ent) throw new ConflictError(`Entitlement ${id} not found`);
      if (ent.status === 'AVAILABLE') continue; // already released
      if (ent.status !== 'ON_HOLD' || ent.settlement_id !== settlementId) {
        throw new ConflictError(`Entitlement ${id} is not reserved for this settlement (status ${ent.status})`);
      }
      planTransition({ fromStatus: ent.status, toStatus: 'AVAILABLE', currentVersion: ent.aggregate_version });
      await financialEntitlementRepository.persistTransition(id, 'AVAILABLE', ent.aggregate_version, {
        hold_reason: null,
        settlement_id: null,
      }, conn);
    }
  }
}

export const financialEntitlementService = new FinancialEntitlementService();
