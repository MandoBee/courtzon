import { recordAudit } from '../../audit-log/index.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { accountingEngineService } from '../../financial/application/accounting-engine.service.js';
import { ledgerRepository } from '../../financial/infrastructure/repositories/ledger.repository.js';
import { glProjectionService } from '../../financial/application/gl-projection.service.js';
import { coaValidator } from '../../financial/application/coa-validator.service.js';
import { calculateFiscalYearNetIncome, type FiscalYearBalance } from './year-close.netincome.js';
import { createLedgerLines, validateLedgerBalance, type LedgerLineInput, type EntrySide } from '../../financial/domain/ledger-aggregate.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import {
  yearCloseRepository,
  withYearCloseTransaction,
} from '../infrastructure/repositories/year-close.repository.js';

const log = createModuleLogger('year-closing');

export class YearClosingService {
  async previewClose(fiscalYear: number, organisationId: number | null): Promise<any> {
    const netIncome = await calculateFiscalYearNetIncome(fiscalYear, organisationId);
    const periods = await this.validatePeriods(fiscalYear, organisationId, false);
    const reMapping = await accountingEngineService.resolveMapping('year_close', organisationId);
    const reAccountId = reMapping[0]?.accountId;
    await coaValidator.validatePostable(reAccountId, 'Year Close Preview');

    const reAcct = await this.getAccount(reAccountId);
    return {
      fiscalYear,
      organisationId,
      netIncome: netIncome.netIncome,
      totalRevenue: netIncome.totalRevenue,
      totalExpense: netIncome.totalExpense,
      affectedAccounts: netIncome.accounts.length,
      accountBreakdown: netIncome.accounts,
      retainedEarningsAccount: { id: reAccountId, code: reAcct?.code, name: reAcct?.name },
      periodsStatus: periods,
      estimatedClosingLines: netIncome.accounts.length + 1,
    };
  }

  async closeYear(fiscalYear: number, organisationId: number | null, userId: number): Promise<any> {
    await this.validatePeriods(fiscalYear, organisationId, true);
    const ni = await calculateFiscalYearNetIncome(fiscalYear, organisationId);
    const reMapping = await accountingEngineService.resolveMapping('year_close', organisationId);
    const reAccountId = reMapping[0]?.accountId;
    await coaValidator.validatePostable(reAccountId, 'Year Close');
    const periodId = await this.resolvePeriod12(fiscalYear, organisationId);

    // Build closing lines with cycle ID (placeholder, set after cycle creation)
    const closingLines: LedgerLineInput[] = [];
    let drTotal = 0, crTotal = 0;

    const makeLine = (acctId: number, side: EntrySide, amount: number, desc: string): LedgerLineInput => ({
      transactionId: '', sourceType: 'year_close', sourceId: 0,
      eventType: 'year_close', organisationId, chartAccountId: acctId,
      side, amount, currency: 'EGP', description: desc, periodId,
      referenceId: String(acctId),
    } as LedgerLineInput);

    for (const acct of ni.accounts) {
      await coaValidator.validatePostable(acct.accountId, 'Year Close');
      const absBalance = Math.abs(acct.balance);

      if (acct.type === 'revenue') {
        closingLines.push(makeLine(acct.accountId, 'debit', absBalance, `Close ${acct.code} ${acct.name}`));
        drTotal += absBalance;
      } else if (acct.type === 'contra_revenue') {
        closingLines.push(makeLine(acct.accountId, 'credit', absBalance, `Close ${acct.code} ${acct.name}`));
        crTotal += absBalance;
      } else if (acct.type === 'expense') {
        closingLines.push(makeLine(acct.accountId, 'credit', absBalance, `Close ${acct.code} ${acct.name}`));
        crTotal += absBalance;
      } else if (acct.type === 'contra_expense') {
        closingLines.push(makeLine(acct.accountId, 'debit', absBalance, `Close ${acct.code} ${acct.name}`));
        drTotal += absBalance;
      }
    }

    // Retained Earnings balancing line
    const diff = drTotal - crTotal;
    if (Math.abs(diff) > 0.001) {
      const reSide: 'debit' | 'credit' = diff > 0 ? 'credit' : 'debit';
      closingLines.push(makeLine(reAccountId, reSide, Math.abs(diff), 'Net income → Retained Earnings'));
    }

    return withYearCloseTransaction(async (db) => {
      // Check if year_closings already exists (re-close after reopen)
      const existingYc = await db.findExistingYearClose(fiscalYear, organisationId);
      let ycId: number;

      if ((existingYc as any[]).length > 0) {
        ycId = (existingYc as any[])[0].id;
        await db.updateExistingYearClose(ni.netIncome, ycId);
      } else {
        ycId = await db.insertYearClose(organisationId, fiscalYear, ni.netIncome, reAccountId, userId);
      }

      // Determine next cycle number from existing cycles
      const maxCycle = await db.findMaxCycleNumber(ycId);
      const cycleNumber = Number((maxCycle as any[])[0].max_cycle) + 1;

      // Create close cycle
      const cycleId = await db.insertCloseCycle(ycId, cycleNumber, ni.netIncome, closingLines.length);

      // Update sourceId on all lines to the cycle ID
      for (const line of closingLines) {
        line.sourceId = cycleId;
        line.transactionId = `year_close_${cycleId}_${line.chartAccountId}_${Date.now()}`;
      }

      // Post closing entries if any
      let leIds: number[] = [];
      if (closingLines.length > 0) {
        const entries = createLedgerLines(closingLines);
        if (!validateLedgerBalance(entries)) throw new Error('Closing entries not balanced');
        leIds = await ledgerRepository.createEntries(entries, db.executor);

        const projectable = entries.map((e, i) => ({
          sourceType: 'year_close', sourceId: cycleId, eventType: 'year_close',
          organisationId: e.organisationId ?? null,
          chartAccountId: e.chartAccountId ?? null,
          side: e.side, amount: e.amount,
          description: e.description, recordedAt: e.recordedAt,
          ledgerEntryId: leIds[i],
        }));
        await glProjectionService.projectEntries(projectable, periodId, db.executor);
      }

      // Lock all 12 periods
      await db.lockAllPeriods(fiscalYear, organisationId);

      // Mark completed — close_count tracks total successful close operations
      await db.completeYearClose(ycId);
      await db.completeCycle(leIds.length, cycleId);

      return {
        yearClosingsId: ycId,
        cycleId,
        fiscalYear,
        netIncome: ni.netIncome,
        entryCount: leIds.length,
        periodsLocked: 12,
        status: 'completed',
      };
    }, (result) => {
      // Post-COMMIT realtime signal: closing entries are durable — every
      // affected accounting view (Super Admin + organisation, scoped) may
      // refetch immediately. Routed to the organisation room by the socket
      // mapper when organisationId is set.
      eventBusV2.emit('accounting:entry-recorded', {
        eventType: 'year_close',
        sourceType: 'year_close',
        sourceId: result.cycleId,
        organisationId,
      });

      recordAudit({
        actorId: userId, action: 'ACCOUNTING.YEAR_CLOSE',
        entityType: 'year_closings', entityId: result.yearClosingsId,
        afterState: { fiscalYear, organisationId, netIncome: ni.netIncome, entryCount: result.entryCount },
      });
    });
  }

  async reopenYear(fiscalYear: number, organisationId: number | null, userId: number, reason: string): Promise<any> {
    const existing = await yearCloseRepository.findCompletedYearClose(fiscalYear, organisationId);
    if (!existing.length) throw new Error('No completed year close found for this fiscal year');

    const yc = (existing as any[])[0];

    // Get the last completed close cycle
    const cycles = await yearCloseRepository.findLastCompletedCycle(yc.id);
    if (!cycles.length) throw new Error('No completed close cycle found');

    const lastCycle = (cycles as any[])[0];

    // Get original closing entries
    const entries = await yearCloseRepository.findClosingEntries(lastCycle.id);

    if (!entries.length) throw new Error('No closing ledger entries found');

    // Build reversal lines
    const reversalLines: LedgerLineInput[] = [];
    const periodId = await this.resolvePeriod12(fiscalYear, organisationId);

    for (const e of entries as any[]) {
      const reverseSide = (e.side === 'debit' ? 'credit' : 'debit') as EntrySide;
      reversalLines.push({
        transactionId: `reopen_${yc.id}_${Date.now()}`,
        sourceType: 'year_close_reopen',
        sourceId: 0,
        eventType: 'year_close_reopen',
        organisationId: yc.organisation_id ?? null,
        chartAccountId: e.chart_account_id,
        side: reverseSide,
        amount: Number(e.amount),
        currency: 'EGP',
        description: `REVERSAL: ${e.description || ''}`,
        periodId,
        referenceId: String(e.chart_account_id),
      } as LedgerLineInput);
    }

    return withYearCloseTransaction(async (db) => {
      // Open period 12
      await db.openPeriod12(fiscalYear, organisationId);

      // Create reversal cycle
      const nextCycle = Number(lastCycle.cycle_number) + 1;
      const cycleId = await db.insertReversalCycle(yc.id, nextCycle, reversalLines.length);

      // Update sourceId on reversal lines
      for (const line of reversalLines) {
        line.sourceId = cycleId;
        line.transactionId = `reopen_${cycleId}_${Date.now()}`;
      }

      // Post reversal entries
      const revEntries = createLedgerLines(reversalLines);
      const leIds = await ledgerRepository.createEntries(revEntries, db.executor);

      const recordedAt = revEntries[0]?.recordedAt || new Date().toISOString().slice(0, 19).replace('T', ' ');
      const projectable = revEntries.map((re, i) => ({
        sourceType: 'year_close_reopen', sourceId: cycleId, eventType: 'year_close_reopen',
        organisationId: re.organisationId ?? null,
        chartAccountId: re.chartAccountId ?? null,
        side: re.side, amount: re.amount,
        description: re.description, recordedAt: re.recordedAt,
        ledgerEntryId: leIds[i],
      }));
      await glProjectionService.projectEntries(projectable, periodId, db.executor);

      // Mark last cycle reversed
      await db.markCycleReversed(lastCycle.id);
      await db.completeCycle(leIds.length, cycleId);

      // Mark year_closings reopened
      await db.markYearCloseReopened(userId, reason, leIds.length, yc.id);

      return { yearClosingsId: yc.id, cycleId, reversalEntryCount: leIds.length, status: 'reopened' };
    }, (result) => {
      // Post-COMMIT realtime signal: the reversal (opening) entries are
      // durable — accounting views may refetch immediately.
      eventBusV2.emit('accounting:entry-recorded', {
        eventType: 'year_close_reopen',
        sourceType: 'year_close_reopen',
        sourceId: result.cycleId,
        organisationId: yc.organisation_id ?? null,
      });

      recordAudit({
        actorId: userId, action: 'ACCOUNTING.YEAR_CLOSE.REOPEN',
        entityType: 'year_closings', entityId: yc.id,
        afterState: { fiscalYear, organisationId, reason, reversalEntryCount: result.reversalEntryCount },
      });
    });
  }

  async getHistory(organisationId: number | null): Promise<any[]> {
    return yearCloseRepository.getHistory(organisationId);
  }

  private async validatePeriods(fiscalYear: number, organisationId: number | null, requireOpen12: boolean): Promise<string> {
    const periods = await yearCloseRepository.findPeriods(fiscalYear, organisationId);

    if ((periods as any[]).length !== 12) throw new Error(`Fiscal year ${fiscalYear} has ${(periods as any[]).length} periods (expected 12)`);

    for (const p of periods as any[]) {
      if (p.period_number <= 11 && p.status !== 'closed' && p.status !== 'locked') {
        throw new Error(`Period ${p.period_number} must be closed (current: ${p.status})`);
      }
      if (p.period_number === 12 && requireOpen12 && p.status !== 'open') {
        throw new Error(`Period 12 must be open for year close (current: ${p.status})`);
      }
    }

    return (periods as any[]).map((p: any) => `P${p.period_number}:${p.status}`).join(', ');
  }

  private async resolvePeriod12(fiscalYear: number, organisationId: number | null): Promise<number> {
    const periods = await yearCloseRepository.findPeriod12(fiscalYear, organisationId);
    if (!periods.length) throw new Error(`Period 12 not found for fiscal year ${fiscalYear}`);
    return (periods as any[])[0].id;
  }

  private async getAccount(accountId: number): Promise<any> {
    const rows = await yearCloseRepository.findAccount(accountId);
    return rows.length ? (rows as any[])[0] : null;
  }

  private makeLine(periodId: number, orgId: number | null, accountId: number, side: EntrySide, amount: number, description: string): LedgerLineInput {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    return {
      transactionId: `year_close_${periodId}_${accountId}_${Date.now()}`,
      sourceType: 'year_close',
      sourceId: 0, // filled by createLedgerLines
      eventType: 'year_close',
      organisationId: orgId,
      chartAccountId: accountId,
      side,
      amount,
      currency: 'EGP',
      description,
      periodId,
      referenceId: String(accountId),
      recordedAt: now,
    } as any;
  }
}

export const yearClosingService = new YearClosingService();
