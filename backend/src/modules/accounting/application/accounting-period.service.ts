import { ConflictError, ValidationError } from '../../../shared/errors/app-error.js';
import { accountingPresentationRepository } from '../infrastructure/repositories/accounting-presentation.repository.js';
import type { PoolConnection } from 'mysql2/promise';

/**
 * Accounting period generation (platform + organisation scopes).
 *
 * D-06: the previous generator was all-or-nothing — it returned 409 as soon as
 * ANY period existed for the fiscal year, so a partially populated year (the
 * Live case: August + September 2026) could never be completed. This service
 * keeps the existing fiscal-year semantics (12 calendar months, January to
 * December) and creates ONLY the genuinely missing months. Existing periods are
 * never updated, replaced, closed or reordered.
 */

const PERIODS_PER_YEAR = 12;
const MIN_FISCAL_YEAR = 1970;
const MAX_FISCAL_YEAR = 2100;

export interface CalendarPeriod {
  periodNumber: number;
  startDate: string;
  endDate: string;
}

export interface GeneratedPeriod extends CalendarPeriod {
  id: number;
  status: string;
  created: boolean;
}

export interface PeriodGenerationSummary {
  fiscalYear: number;
  organisationId: number | null;
  created: number;
  existing: number;
  periods: GeneratedPeriod[];
}

function isoDate(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

/** Row DATE values are UTC (the pool is configured with timezone '+00:00'). */
function toDateString(value: any): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').slice(0, 10);
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * The application's fiscal-year convention is 12 monthly periods numbered 1–12
 * (year-close requires exactly 12 and expects period_number 12 to be the final
 * month). Dates are computed in UTC so the server's local timezone can never
 * shift a boundary by one day.
 */
export function buildCalendarPeriods(fiscalYear: number): CalendarPeriod[] {
  return Array.from({ length: PERIODS_PER_YEAR }, (_, index) => {
    const periodNumber = index + 1;
    return {
      periodNumber,
      startDate: isoDate(fiscalYear, index, 1),
      endDate: isoDate(fiscalYear, index + 1, 0),
    };
  });
}

export function validateFiscalYear(value: unknown): number {
  const fiscalYear = Number(value);
  if (!Number.isInteger(fiscalYear) || fiscalYear < MIN_FISCAL_YEAR || fiscalYear > MAX_FISCAL_YEAR) {
    throw new ValidationError(
      `fiscalYear must be an integer between ${MIN_FISCAL_YEAR} and ${MAX_FISCAL_YEAR}`,
    );
  }
  return fiscalYear;
}

function validateOrganisationId(organisationId: number | null): void {
  if (organisationId != null && (!Number.isInteger(organisationId) || organisationId <= 0)) {
    throw new ValidationError('organisationId must be a positive integer');
  }
}

export const accountingPeriodService = {
  buildCalendarPeriods,
  validateFiscalYear,

  /**
   * Creates only the missing monthly periods for the requested fiscal year and
   * exact scope. Idempotent: a repeat request creates nothing and reports the
   * existing count. Conflicting/overlapping ranges fail closed with 409 before
   * any insert.
   */
  async generateMissingPeriods(input: {
    fiscalYear: unknown;
    organisationId: number | null;
  }): Promise<PeriodGenerationSummary> {
    const fiscalYear = validateFiscalYear(input.fiscalYear);
    const organisationId = input.organisationId;
    validateOrganisationId(organisationId);

    const lockName = `acct_periods:${organisationId ?? 'platform'}:${fiscalYear}`;

    try {
      return await accountingPresentationRepository.withPeriodLock(lockName, async (conn) => {
        return generateWithinLock(conn, fiscalYear, organisationId);
      });
    } catch (err: any) {
      if (err?.code === 'ACCOUNTING_PERIOD_LOCK_TIMEOUT') {
        throw new ConflictError(
          'Another accounting period generation is in progress for this fiscal year; retry shortly',
        );
      }
      if (err?.code === 'ER_DUP_ENTRY') {
        throw new ConflictError(
          'Concurrent accounting period generation detected; no periods were created — retry',
        );
      }
      throw err;
    }
  },
};

async function generateWithinLock(
  conn: PoolConnection,
  fiscalYear: number,
  organisationId: number | null,
): Promise<PeriodGenerationSummary> {
  const [existingForYear, allForScope] = await Promise.all([
    accountingPresentationRepository.findPeriodsForFiscalYear(fiscalYear, organisationId, conn),
    accountingPresentationRepository.listPeriodsForScope(organisationId, conn),
  ]);

  const expected = buildCalendarPeriods(fiscalYear);
  const existingByNumber = new Map<number, any>();
  for (const row of existingForYear as any[]) {
    existingByNumber.set(Number(row.period_number), row);
  }

  // D-06: a year that is already partially populated starts at its FIRST
  // existing period. Months before that are historical/pre-accounting-start and
  // must never be backfilled (the Live case: Aug + Sep exist, so only Oct–Dec
  // are completed — January–July are not created). A brand-new year gets all 12.
  const firstExistingNumber = existingForYear.length > 0
    ? Math.min(...(existingForYear as any[]).map((row) => Number(row.period_number)))
    : 1;
  const considered = expected.filter((period) => period.periodNumber >= firstExistingNumber);

  const conflicts: string[] = [];
  const missing: CalendarPeriod[] = [];

  for (const expectedPeriod of considered) {
    const existing = existingByNumber.get(expectedPeriod.periodNumber);
    if (existing) {
      const start = toDateString(existing.start_date);
      const end = toDateString(existing.end_date);
      if (start !== expectedPeriod.startDate || end !== expectedPeriod.endDate) {
        conflicts.push(
          `period ${expectedPeriod.periodNumber} already exists with ${start}..${end} ` +
          `(expected ${expectedPeriod.startDate}..${expectedPeriod.endDate})`,
        );
      }
      continue;
    }

    const overlap = (allForScope as any[]).find((row) =>
      rangesOverlap(
        expectedPeriod.startDate,
        expectedPeriod.endDate,
        toDateString(row.start_date),
        toDateString(row.end_date),
      ),
    );
    if (overlap) {
      conflicts.push(
        `expected ${expectedPeriod.startDate}..${expectedPeriod.endDate} overlaps ` +
        `existing period ${overlap.id} (${toDateString(overlap.start_date)}..${toDateString(overlap.end_date)})`,
      );
    } else {
      missing.push(expectedPeriod);
    }
  }

  if (conflicts.length > 0) {
    throw new ConflictError(`Accounting period generation conflict: ${conflicts.join('; ')}`);
  }

  const createdIds = missing.length > 0
    ? await accountingPresentationRepository.createAccountingPeriods(
        missing.map((period) => [
          organisationId,
          fiscalYear,
          period.periodNumber,
          period.startDate,
          period.endDate,
        ]),
        conn,
      )
    : [];

  const createdIdByNumber = new Map<number, number>();
  missing.forEach((period, index) => createdIdByNumber.set(period.periodNumber, createdIds[index]));

  const periods: GeneratedPeriod[] = considered.map((expectedPeriod) => {
    const existing = existingByNumber.get(expectedPeriod.periodNumber);
    if (existing) {
      return {
        ...expectedPeriod,
        id: Number(existing.id),
        status: String(existing.status),
        created: false,
      };
    }
    return {
      ...expectedPeriod,
      id: createdIdByNumber.get(expectedPeriod.periodNumber) as number,
      status: 'open',
      created: true,
    };
  });

  return {
    fiscalYear,
    organisationId,
    created: missing.length,
    existing: (existingForYear as any[]).length,
    periods,
  };
}
