import { createModuleLogger } from '../../../shared/utils/logger.js';
import { postAccountingEvent } from './accounting-event.listener.js';
import { financialEntitlementService } from './financial-entitlement.service.js';
import { unifiedSettlementService } from '../../settlement/application/unified-settlement.service.js';
import { computeSettlementFinancials } from '../../settlement/application/unified-settlement-calc.js';
import { bookingSettlementRepository } from '../infrastructure/repositories/booking-settlement.repository.js';
import { withFinancialTransaction, committed, rolledBack } from '../infrastructure/repositories/financial-transaction.repository.js';
import type { FinancialExecutor } from '../infrastructure/repositories/financial-transaction.repository.js';

const log = createModuleLogger('booking-settlement');

const round2 = (n: number) => Math.round(n * 100) / 100;

export type EligibilityStatus = 'NOT_ELIGIBLE' | 'ELIGIBLE' | 'PARTIALLY_SETTLED' | 'SETTLED';

export interface BookingEconomics {
  bookingId: number;
  organisationId: number | null;
  bookingStatus: string;
  paymentStatus: string;
  bookingDate: string;
  startTime: string;
  bookingType: string;
  paymentMethod: string;
  orgName: string;
  coachAmount: number;
  orgAmount: number;
  refundedAmount: number;
  coachSettled: number;
  orgSettled: number;
  coachRecovered: number;
  orgRecovered: number;
  coachCollected: number;
  orgCollected: number;
  coachSettleable: number;
  orgSettleable: number;
  coachOutstandingRecovery: number;
  orgOutstandingRecovery: number;
  // Entitlement-driven Card vs COD split (authoritative settlement model).
  cardOnlineNet: number; // Σ ORGANIZATION_EARNING collected by CourtZon (owed to org)
  codFee: number;        // Σ COURTZON_COMMISSION collected by the org (owed to CourtZon)
  gross: number;         // Σ booking entitlements (org earning + commission)
  eligibility: EligibilityStatus;
  eligibilityReason: string;
}

export interface BookingSettlementPreview {
  gross: number;          // Σ booking entitlements (org earnings + commissions)
  onlineNet: number;      // card/online net held by CourtZon → owed to the org
  codGross: number;       // cash/COD gross collected by the organisation
  codFee: number;         // COD commission receivable from the organisation
  courtzonOwedToOrg: number;
  orgOwedToCourtZon: number;
  commission: number;     // Σ CourtZon commission (all collectors)
  direction: 'COURTZON_TO_ORGANIZATION' | 'ORGANIZATION_TO_COURTZON' | 'ZERO_BALANCE';
  finalAmount: number;    // |net|
  eligibleBookings: number;
}

/**
 * Booking settlement + recovery collection service.
 *
 * Reuses the EXISTING canonical accounting engine (postAccountingEvent →
 * AccountingEngineService → ledger_entries → general_ledger). Does NOT create
 * a second settlement engine and does NOT write to financial_journal_entries.
 *
 * Eligibility: a booking is settlement-eligible when its service obligation
 * has been fulfilled (booking_status = 'completed' or 'checked_in') and its
 * payment has been collected (payment_status = 'paid' or 'partially_refunded').
 * Future bookings, cancelled, expired, and no_show bookings are NOT eligible.
 */
class BookingSettlementService {
  /**
   * Determine a booking's settlement eligibility + full economics.
   * Eligibility is DERIVED, not persisted (single source of truth).
   */
  async getEconomics(bookingId: number): Promise<BookingEconomics | null> {
    const rows = await bookingSettlementRepository.findEconomics(bookingId);
    if (!rows.length) return null;
    const b = rows[0] as any;

    const coachAmount = Number(b.coach_amount || 0);
    const orgAmount = Number(b.club_amount || 0);
    const refunded = Number(b.refunded_amount || 0);
    const grossPayable = Number(b.total_amount || 0) + Number(b.tax_amount || 0);
    const coachSettled = Number(b.coach_settled_amount || 0);
    const orgSettled = Number(b.org_settled_amount || 0);
    const coachRecovered = Number(b.coach_recovered_amount || 0);
    const orgRecovered = Number(b.org_recovered_amount || 0);
    const coachCollected = Number(b.coach_recovery_collected || 0);
    const orgCollected = Number(b.org_recovery_collected || 0);

    const ratio = grossPayable > 0 ? Math.min(refunded / grossPayable, 1) : 0;
    const coachRefunded = Math.round(coachAmount * ratio * 100) / 100;
    const orgRefunded = Math.round(orgAmount * ratio * 100) / 100;

    const coachSettleable = Math.max(0, Math.round((coachAmount - coachSettled - coachRefunded) * 100) / 100);
    const orgSettleable = Math.max(0, Math.round((orgAmount - orgSettled - orgRefunded) * 100) / 100);
    const coachOutstandingRecovery = Math.max(0, Math.round((coachRecovered - coachCollected) * 100) / 100);
    const orgOutstandingRecovery = Math.max(0, Math.round((orgRecovered - orgCollected) * 100) / 100);

    const ents = await financialEntitlementService.getEntitlementsBySource('booking', bookingId);
    const available = ents.filter((e) => e.status === 'AVAILABLE' && e.settlement_id == null);
    const cardOnlineNet = round2(available
      .filter((e) => e.entitlement_type === 'ORGANIZATION_EARNING' && e.collector === 'courtzon')
      .reduce((s, e) => s + Number(e.amount), 0));
    const codFee = round2(available
      .filter((e) => e.entitlement_type === 'COURTZON_COMMISSION' && e.collector === 'org')
      .reduce((s, e) => s + Number(e.amount), 0));
    const gross = round2(available.reduce((s, e) => s + Number(e.amount), 0));

    const { status, reason } = this.deriveEligibility(b, coachSettleable, orgSettleable);

    return {
      bookingId,
      organisationId: b.organisation_id ?? null,
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status || '',
      bookingDate: String(b.booking_date || ''),
      startTime: String(b.start_time || ''),
      bookingType: b.booking_type || '',
      paymentMethod: b.payment_method || '',
      orgName: b.org_name || '',
      coachAmount, orgAmount, refundedAmount: refunded,
      coachSettled, orgSettled, coachRecovered, orgRecovered, coachCollected, orgCollected,
      coachSettleable, orgSettleable, coachOutstandingRecovery, orgOutstandingRecovery,
      cardOnlineNet, codFee, gross,
      eligibility: status,
      eligibilityReason: reason,
    };
  }

  /**
   * List eligible (and partially settled) bookings for settlement review.
   *
   * A booking is settlement-eligible ONLY when BOTH hold:
   *   1. The booking is FULFILLED: booking_status = 'completed' OR 'checked_in'
   *      AND payment_status = 'paid' OR 'partially_refunded' (the service
   *      obligation has been delivered and payment collected). Future /
   *      unfulfilled bookings are NEVER eligible, even if an entitlement is
   *      AVAILABLE ahead of the session.
   *   2. It has AVAILABLE booking entitlements (ORGANIZATION_EARNING /
   *      COURTZON_COMMISSION) not yet consumed by a settlement.
   * Card/online bookings → ORGANIZATION_EARNING with collector='courtzon':
   *   CourtZon holds the money and owes the organisation the org net.
   * Cash/COD bookings → COURTZON_COMMISSION with collector='org': the org
   *   already holds the gross and owes CourtZon the commission.
   * Both sides are netted in the returned `preview` via the SAME pure
   * computeSettlementFinancials the unified settlement engine uses.
   *
   * A booking drops out of this list automatically once ALL of its booking
   * entitlements have been consumed (reserved → SETTLED) by a settlement, so a
   * settled booking can never be settled twice.
   */
  async listEligible(organisationId: number | null, page: number, limit: number): Promise<{ data: BookingEconomics[]; total: number; preview: BookingSettlementPreview }> {
    // Preview over the FULL filtered set (not truncated by pagination), using
    // the SAME pure calc the unified settlement engine uses. Eligibility filters
    // (fulfilment + payment + AVAILABLE entitlement) are owned by the repository.
    const previewRows = await bookingSettlementRepository.listAvailableEntitlementLines(organisationId);
    const preview = computeSettlementFinancials((previewRows as any[]).map((r) => ({
      id: 0,
      organisationId: r.organisation_id ?? 0,
      entitlementType: r.entitlement_type,
      amount: Number(r.amount),
      collector: r.collector,
    })));
    const codGross = round2((previewRows as any[])
      .filter((r) => r.collector === 'org')
      .reduce((s, r) => s + Number(r.amount), 0));
    const commission = round2((previewRows as any[])
      .filter((r) => r.entitlement_type === 'COURTZON_COMMISSION')
      .reduce((s, r) => s + Number(r.amount), 0));
    const settledPreview: BookingSettlementPreview = {
      gross: round2(preview.totalOrgEarnings + preview.totalCommission),
      onlineNet: preview.courtzonOwedToOrg,
      codGross,
      codFee: preview.orgOwedToCourtZon,
      courtzonOwedToOrg: preview.courtzonOwedToOrg,
      orgOwedToCourtZon: preview.orgOwedToCourtZon,
      commission,
      direction: preview.direction,
      finalAmount: preview.finalAmount,
      eligibleBookings: 0,
    };

    const countRows = await bookingSettlementRepository.countAvailableSources(organisationId);
    const total = Number((countRows[0] as any).cnt || 0);
    settledPreview.eligibleBookings = total;

    const offset = (page - 1) * limit;
    const safeLimit = Math.max(1, Math.floor(Number(limit) || 20));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const idRows = await bookingSettlementRepository.listAvailableSourceIds(organisationId, safeLimit, safeOffset);

    const data: BookingEconomics[] = [];
    for (const r of idRows as any[]) {
      const econ = await this.getBookingEconomics(Number(r.bookingId));
      if (econ) data.push(econ);
    }
    return { data, total, preview: settledPreview };
  }

  /**
   * Entitlement-driven economics for a single booking (Card vs COD split).
   * Used by the eligible list; the Card/COD amounts come from AVAILABLE
   * financial entitlements (the authoritative position), coach mechanics stay
   * on the bookings table (coaches are providers, not organisations).
   */
  private async getBookingEconomics(bookingId: number): Promise<BookingEconomics | null> {
    const rows = await bookingSettlementRepository.findEconomics(bookingId);
    if (!rows.length) return null;
    const b = rows[0] as any;

    const coachAmount = Number(b.coach_amount || 0);
    const orgAmount = Number(b.club_amount || 0);
    const refunded = Number(b.refunded_amount || 0);
    const grossPayable = Number(b.total_amount || 0) + Number(b.tax_amount || 0);
    const coachSettled = Number(b.coach_settled_amount || 0);
    const orgSettled = Number(b.org_settled_amount || 0);
    const coachRecovered = Number(b.coach_recovered_amount || 0);
    const orgRecovered = Number(b.org_recovered_amount || 0);
    const coachCollected = Number(b.coach_recovery_collected || 0);
    const orgCollected = Number(b.org_recovery_collected || 0);

    const ratio = grossPayable > 0 ? Math.min(refunded / grossPayable, 1) : 0;
    const coachRefunded = Math.round(coachAmount * ratio * 100) / 100;
    const orgRefunded = Math.round(orgAmount * ratio * 100) / 100;

    const coachSettleable = Math.max(0, Math.round((coachAmount - coachSettled - coachRefunded) * 100) / 100);
    const coachOutstandingRecovery = Math.max(0, Math.round((coachRecovered - coachCollected) * 100) / 100);
    const orgOutstandingRecovery = Math.max(0, Math.round((orgRecovered - orgCollected) * 100) / 100);

    const ents = await financialEntitlementService.getEntitlementsBySource('booking', bookingId);
    const available = ents.filter((e) => e.status === 'AVAILABLE' && e.settlement_id == null);
    const settledCount = ents.filter((e) => e.status === 'SETTLED').length;
    const cardOnlineNet = round2(available
      .filter((e) => e.entitlement_type === 'ORGANIZATION_EARNING' && e.collector === 'courtzon')
      .reduce((s, e) => s + Number(e.amount), 0));
    const codFee = round2(available
      .filter((e) => e.entitlement_type === 'COURTZON_COMMISSION' && e.collector === 'org')
      .reduce((s, e) => s + Number(e.amount), 0));
    const gross = round2(available.reduce((s, e) => s + Number(e.amount), 0));
    // The org's CourtZon-payable is exactly the card/online net held by CourtZon.
    const orgSettleable = round2(Math.max(0, cardOnlineNet - orgSettled));

    const eligibility = this.deriveEntitlementEligibility(available.length, settledCount, ents.length);

    return {
      bookingId,
      organisationId: b.organisation_id ?? null,
      bookingStatus: b.booking_status,
      paymentStatus: b.payment_status || '',
      bookingDate: String(b.booking_date || ''),
      startTime: String(b.start_time || ''),
      bookingType: b.booking_type || '',
      paymentMethod: b.payment_method || '',
      orgName: b.org_name || '',
      coachAmount, orgAmount, refundedAmount: refunded,
      coachSettled, orgSettled, coachRecovered, orgRecovered, coachCollected, orgCollected,
      coachSettleable, orgSettleable, coachOutstandingRecovery, orgOutstandingRecovery,
      cardOnlineNet, codFee, gross,
      eligibility: eligibility.status,
      eligibilityReason: eligibility.reason,
    };
  }

  private deriveEntitlementEligibility(availableCount: number, settledCount: number, totalCount: number): { status: EligibilityStatus; reason: string } {
    if (availableCount === 0 && totalCount > 0 && settledCount > 0) {
      return { status: 'SETTLED', reason: 'all booking entitlements already settled' };
    }
    if (availableCount === 0) {
      return { status: 'NOT_ELIGIBLE', reason: 'no AVAILABLE booking entitlements' };
    }
    if (settledCount > 0) {
      return { status: 'PARTIALLY_SETTLED', reason: 'partially settled; remaining entitlements available' };
    }
    return { status: 'ELIGIBLE', reason: 'AVAILABLE booking entitlements' };
  }

  /**
   * Settle eligible booking economics (coach + org) atomically, auto-offsetting
   * any outstanding recovery receivable for the SAME party.
   *
   * MODEL B (Phase 2 Step 2): the ORG leg consumes AVAILABLE
   * financial_entitlements through the unified settlement engine — the single
   * authoritative position subledger. `bookings.org_settled_amount` is a
   * READ-THROUGH PROJECTION written only here, after entitlements are SETTLED.
   * Complaint-held (ON_HOLD, dispute) and reserved entitlements can never be
   * consumed; CASH/COD bookings (collector='org') have no cross-party payable.
   * The COACH leg keeps its operational mechanics (coaches are providers, not
   * organisations — no entitlement type exists for them yet).
   */
  async settleBookingEconomics(
    bookingId: number,
    coachAmount: number,
    orgAmount: number,
    actorId: number,
  ): Promise<{
    coachSettled: number; orgSettled: number; coachOffset: number; orgOffset: number; coachCash: number; orgCash: number;
    settlementId?: number; batchCode?: string;
  }> {
    return withFinancialTransaction(async (conn) => {
      const rows = await bookingSettlementRepository.lockBookingForSettlement(conn, bookingId);
      if (!rows.length) {
        throw new Error(`Booking ${bookingId} not found`);
      }
      const b = rows[0] as any;
      const organisationId = b.organisation_id ?? null;

      const settleable = this.computeSettleableLocked(b);
      const coachSettle = Math.min(Math.max(coachAmount, 0), settleable.coachSettleable);

      // ── ORG leg (Model B): consume AVAILABLE payable entitlements ──
      let orgSettle = 0;
      let orgOffset = 0;
      let orgCash = 0;
      let settlementId: number | undefined;
      let batchCode: string | undefined;
      if (organisationId != null && orgAmount > 0) {
        const sourceEnts = await financialEntitlementService.getEntitlementsBySourceIds('booking', [bookingId], conn);
        const payable = sourceEnts
          .filter((e: any) => e.status === 'AVAILABLE'
            && e.collector === 'courtzon'
            && (e.entitlement_type === 'ORGANIZATION_EARNING' || e.entitlement_type === 'ORGANIZATION_ADJUSTMENT'))
          .sort((x: any, y: any) => Number(y.amount) - Number(x.amount)); // largest-first

        let available = 0;
        for (const p of payable) available = Math.round((available + Number(p.amount)) * 100) / 100;

        const legacyCap = settleable.orgSettleable;
        const target = round2(Math.min(Math.max(orgAmount, 0), legacyCap, available));

        // Greedy full-row selection ≤ target (partial consumption impossible —
        // an entitlement settles whole or stays open).
        const selectedIds: number[] = [];
        let running = 0;
        for (const p of payable) {
          const amt = Number(p.amount);
          if (round2(running + amt) <= target + 1e-9) {
            selectedIds.push(p.id);
            running = round2(running + amt);
          }
        }

        if (selectedIds.length > 0) {
          // Recovery offset preserved: collect outstanding org recovery first,
          // so net cash equals the legacy combined entry.
          const orgRecovered = Number(b.org_recovered_amount || 0);
          const orgCollected = Number(b.org_recovery_collected || 0);
          const orgOutstanding = Math.max(0, Math.round((orgRecovered - orgCollected) * 100) / 100);
          orgOffset = Math.min(running, orgOutstanding);
          orgCash = round2(running - orgOffset);

          // Join the booking transaction: the settlement must never COMMIT
          // independently of the booking it settles.
          const settlement = await unifiedSettlementService.create({
            orgId: organisationId,
            selectedEntitlementIds: selectedIds,
            requestedBy: actorId,
            requestedByRole: 'admin',
            notes: `Booking #${bookingId} org settlement`,
          }, { connection: conn });

          await unifiedSettlementService.recordPayment(settlement.settlement.id, {
            paidBy: actorId,
            paymentMethod: 'settlement',
            paymentReference: `booking:${bookingId}`,
          }, { connection: conn });

          if (orgOffset > 0) {
            const posted = await postAccountingEvent(
              'booking_recovery_collection', 'booking', bookingId, organisationId,
              { cash_bank: orgOffset, recovery_receivable: orgOffset },
              'EGP',
              `Booking #${bookingId} org recovery offset collection`,
              conn,
            );
            // B35-2: the collected projection must follow the journal, not the
            // calculated offset. An idempotent skip means this money was
            // already posted/collected; advancing again would drift the book.
            if (posted) {
              await bookingSettlementRepository.updateOrgRecoveryCollected(conn, bookingId, orgOffset);
            }
          }

          // Read-through projection of the authoritative settled position.
          await bookingSettlementRepository.updateOrgSettledProjection(conn, bookingId, running);

          // Traceability audit row referencing the unified batch.
          await bookingSettlementRepository.insertOrgSettlementRecord(conn, {
            bookingId,
            organisationId,
            amount: running,
            batchReference: settlement.settlement.batch_code ?? `unified_${settlement.settlement.id}`,
            createdBy: actorId,
            createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
          });

          orgSettle = running;
          settlementId = settlement.settlement.id;
          batchCode = (settlement.settlement as any).batch_code ?? undefined;
        }
      }
      

      // Recovery offsets for the COACH party (legacy mechanics).
      const coachRecovered = Number(b.coach_recovered_amount || 0);
      const coachCollected = Number(b.coach_recovery_collected || 0);
      const coachOutstanding = Math.max(0, Math.round((coachRecovered - coachCollected) * 100) / 100);
      const coachOffset = Math.min(coachSettle, coachOutstanding);
      const coachCash = round2(coachSettle - coachOffset);

      if (coachSettle <= 0 && orgSettle <= 0) {
        return rolledBack({ coachSettled: 0, orgSettled: 0, coachOffset: 0, orgOffset: 0, coachCash: 0, orgCash: 0 });
      }

      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const batchRef = `bs_${bookingId}_${Date.now()}`;

      // Coach settlement accounting (with or without recovery offset).
      if (coachSettle > 0) {
        if (coachOffset > 0) {
          await postAccountingEvent(
            'booking_coach_settlement_offset', 'booking', bookingId, organisationId,
            { coach_payable: coachSettle, cash_bank: coachCash, coach_recovery_receivable: coachOffset },
            'EGP',
            `Booking #${bookingId} coach settlement (recovery offset ${coachOffset})`,
            conn,
          );
        } else {
          await postAccountingEvent(
            'booking_coach_settlement', 'booking', bookingId, organisationId,
            { coach_payable: coachSettle, cash_bank: coachSettle },
            'EGP',
            `Booking #${bookingId} coach settlement`,
            conn,
          );
        }
      }

      // Org settlement accounting is handled by the unified settlement engine
      // above (settlement:paid → GL settlement_paid clearing entry). No direct
      // booking_org_settlement posting anymore — single authority.

      // Update settled amounts (bounded).
      if (coachSettle > 0) {
        await bookingSettlementRepository.updateCoachSettled(conn, bookingId, coachSettle);
      }
      // org_settled_amount projection already synced inside the Model B org leg.
      // Update recovery collected when offset applied (bounded).
      if (coachOffset > 0) {
        await bookingSettlementRepository.updateCoachRecoveryCollected(conn, bookingId, coachOffset);
      }

      // Traceability records.
      if (coachSettle > 0) {
        await bookingSettlementRepository.insertCoachSettlementRecord(conn, {
          bookingId,
          organisationId,
          amount: coachSettle,
          batchReference: batchRef,
          createdBy: actorId,
          createdAt: now,
        });
      }

      return committed({ coachSettled: coachSettle, orgSettled: orgSettle, coachOffset, orgOffset, coachCash, orgCash, settlementId, batchCode });
    });
  }

  /**
   * Collect outstanding recovery against a booking party (coach/org).
   * Bounded by outstanding = recovered - collected.
   */
  async collectBookingRecovery(
    bookingId: number,
    party: 'coach' | 'org',
    amount: number,
    actorId: number,
  ): Promise<{ collected: number }> {
    return withFinancialTransaction(async (conn) => {
      const rows = await bookingSettlementRepository.lockBookingForRecovery(conn, bookingId);
      if (!rows.length) {
        throw new Error(`Booking ${bookingId} not found`);
      }
      const b = rows[0] as any;
      const organisationId = b.organisation_id ?? null;

      const recovered = party === 'coach' ? Number(b.coach_recovered_amount || 0) : Number(b.org_recovered_amount || 0);
      const collected = party === 'coach' ? Number(b.coach_recovery_collected || 0) : Number(b.org_recovery_collected || 0);
      const outstanding = Math.max(0, Math.round((recovered - collected) * 100) / 100);
      const collectAmount = Math.min(Math.max(amount, 0), outstanding);

      if (collectAmount <= 0) {
        return rolledBack({ collected: 0 });
      }

      const posted = await postAccountingEvent(
        'booking_recovery_collection', 'booking', bookingId, organisationId,
        { cash_bank: collectAmount, recovery_receivable: collectAmount },
        'EGP',
        `Booking #${bookingId} ${party} recovery collection`,
        conn,
      );

      // Same B35-2 guard as the org settlement path: never advance the
      // collected counter without a journal entry for this collection.
      if (posted) {
        await bookingSettlementRepository.updateRecoveryCollected(conn, party, bookingId, collectAmount);
      } else {
        return rolledBack({ collected: 0 });
      }

      return committed({ collected: collectAmount });
    });
  }

  private deriveEligibility(b: any, coachSettleable: number, orgSettleable: number): { status: EligibilityStatus; reason: string } {
    const status = b.booking_status;
    const payment = b.payment_status || '';

    if (status === 'cancelled' || status === 'expired' || status === 'no_show') {
      return { status: 'NOT_ELIGIBLE', reason: `booking_status is ${status}` };
    }
    if (status !== 'completed' && status !== 'checked_in') {
      return { status: 'NOT_ELIGIBLE', reason: `booking not yet fulfilled (status ${status})` };
    }
    if (payment !== 'paid' && payment !== 'partially_refunded') {
      return { status: 'NOT_ELIGIBLE', reason: `payment not collected (status ${payment})` };
    }

    const hasSettleable = coachSettleable > 0 || orgSettleable > 0;
    const hasSettled = Number(b.coach_settled_amount || 0) > 0 || Number(b.org_settled_amount || 0) > 0;

    if (!hasSettleable && hasSettled) {
      return { status: 'SETTLED', reason: 'all settleable economics already settled' };
    }
    if (!hasSettleable && !hasSettled) {
      return { status: 'NOT_ELIGIBLE', reason: 'no settleable economics (fully refunded)' };
    }
    if (hasSettled) {
      return { status: 'PARTIALLY_SETTLED', reason: 'partially settled; remaining settleable exists' };
    }
    return { status: 'ELIGIBLE', reason: 'settleable economics available' };
  }

  private computeSettleableLocked(b: any): { coachSettleable: number; orgSettleable: number } {
    const coachAmount = Number(b.coach_amount || 0);
    const orgAmount = Number(b.club_amount || 0);
    const refunded = Number(b.refunded_amount || 0);
    const grossPayable = Number(b.total_amount || 0) + Number(b.tax_amount || 0);
    const coachSettled = Number(b.coach_settled_amount || 0);
    const orgSettled = Number(b.org_settled_amount || 0);

    const ratio = grossPayable > 0 ? Math.min(refunded / grossPayable, 1) : 0;
    const coachRefunded = Math.round(coachAmount * ratio * 100) / 100;
    const orgRefunded = Math.round(orgAmount * ratio * 100) / 100;

    return {
      coachSettleable: Math.max(0, Math.round((coachAmount - coachSettled - coachRefunded) * 100) / 100),
      orgSettleable: Math.max(0, Math.round((orgAmount - orgSettled - orgRefunded) * 100) / 100),
    };
  }
}

export const bookingSettlementService = new BookingSettlementService();
