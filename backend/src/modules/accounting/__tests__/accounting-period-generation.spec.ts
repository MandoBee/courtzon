import { vi, describe, it, expect, beforeEach } from 'vitest';

/**
 * D-06 — partial accounting period generation.
 *
 * The generator must complete a partially populated fiscal year (Live had only
 * August + September 2026) WITHOUT touching existing periods, and must be
 * idempotent, overlap-safe, scope-isolated and concurrency-safe.
 */

const state = vi.hoisted(() => ({
  rows: [] as any[],
  nextId: 1,
  chain: Promise.resolve() as Promise<void>,
}));

vi.mock('../infrastructure/repositories/accounting-presentation.repository.js', () => ({
  accountingPresentationRepository: {
    // Serialises exactly like the real MySQL advisory lock does.
    withPeriodLock: async (_lockName: string, work: (conn: any) => Promise<any>) => {
      const previous = state.chain;
      let release!: () => void;
      state.chain = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await work({});
      } finally {
        release();
      }
    },
    findPeriodsForFiscalYear: async (fiscalYear: number, organisationId: number | null) =>
      state.rows.filter(
        (row) => row.fiscal_year === fiscalYear && row.organisation_id === organisationId,
      ),
    listPeriodsForScope: async (organisationId: number | null) =>
      state.rows.filter((row) => row.organisation_id === organisationId),
    createAccountingPeriods: async (periods: any[][]) =>
      periods.map(([organisationId, fiscalYear, periodNumber, startDate, endDate]) => {
        const id = state.nextId++;
        state.rows.push({
          id,
          organisation_id: organisationId,
          fiscal_year: fiscalYear,
          period_number: periodNumber,
          start_date: startDate,
          end_date: endDate,
          status: 'open',
        });
        return id;
      }),
  },
}));

import {
  accountingPeriodService,
  buildCalendarPeriods,
  validateFiscalYear,
} from '../application/accounting-period.service.js';

function seed(
  organisationId: number | null,
  fiscalYear: number,
  periodNumber: number,
  startDate: string,
  endDate: string,
  id?: number,
) {
  const row = {
    id: id ?? state.nextId++,
    organisation_id: organisationId,
    fiscal_year: fiscalYear,
    period_number: periodNumber,
    start_date: startDate,
    end_date: endDate,
    status: 'open',
  };
  state.rows.push(row);
  return row;
}

function get(organisationId: number | null, fiscalYear: number, periodNumber: number) {
  return state.rows.find(
    (row) =>
      row.organisation_id === organisationId &&
      row.fiscal_year === fiscalYear &&
      row.period_number === periodNumber,
  );
}

beforeEach(() => {
  state.rows = [];
  state.nextId = 1;
  state.chain = Promise.resolve();
});

describe('accounting period generation', () => {
  it('A. creates ONLY the missing months of a partially populated year', async () => {
    const august = seed(null, 2026, 8, '2026-08-01', '2026-08-31', 1);
    const september = seed(null, 2026, 9, '2026-09-01', '2026-09-30', 2);

    const summary = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: null,
    });

    expect(summary.created).toBe(3);
    expect(summary.existing).toBe(2);
    // Only the accounting window from the first existing period onward is reported.
    expect(summary.periods).toHaveLength(5);
    expect(summary.periods[0].periodNumber).toBe(8);

    // Existing periods are untouched: same row, id, dates, status.
    expect(get(null, 2026, 8)).toBe(august);
    expect(get(null, 2026, 9)).toBe(september);
    expect(get(null, 2026, 8).status).toBe('open');
    expect(get(null, 2026, 8).start_date).toBe('2026-08-01');

    // Exactly October, November, December were created.
    expect(get(null, 2026, 10).start_date).toBe('2026-10-01');
    expect(get(null, 2026, 10).end_date).toBe('2026-10-31');
    expect(get(null, 2026, 11).start_date).toBe('2026-11-01');
    expect(get(null, 2026, 11).end_date).toBe('2026-11-30');
    expect(get(null, 2026, 12).start_date).toBe('2026-12-01');
    expect(get(null, 2026, 12).end_date).toBe('2026-12-31');

    // No January–July periods were created.
    expect(get(null, 2026, 1)).toBeUndefined();
    expect(get(null, 2026, 7)).toBeUndefined();
    expect(state.rows).toHaveLength(5);

    // The created periods are reported as new, the existing ones as existing.
    expect(summary.periods.find((p) => p.periodNumber === 10)?.created).toBe(true);
    expect(summary.periods.find((p) => p.periodNumber === 8)?.created).toBe(false);
  });

  it('B. is idempotent — a repeat request creates zero periods', async () => {
    seed(null, 2026, 8, '2026-08-01', '2026-08-31');
    seed(null, 2026, 9, '2026-09-01', '2026-09-30');

    const first = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: null,
    });
    const second = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: null,
    });

    expect(first.created).toBe(3);
    expect(second.created).toBe(0);
    expect(second.existing).toBe(5);
    expect(state.rows).toHaveLength(5);
    expect(new Set(state.rows.map((row) => row.period_number)).size).toBe(5);
  });

  it('C. a fully populated year is a successful no-op (no duplicates)', async () => {
    for (const period of buildCalendarPeriods(2026)) {
      seed(null, 2026, period.periodNumber, period.startDate, period.endDate);
    }

    const summary = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: null,
    });

    expect(summary.created).toBe(0);
    expect(summary.existing).toBe(12);
    expect(state.rows).toHaveLength(12);
  });

  it('D. rejects a conflicting existing month without partial writes', async () => {
    // Same period number, custom range: must not be replaced or duplicated.
    seed(null, 2026, 10, '2026-10-01', '2026-10-20');

    await expect(
      accountingPeriodService.generateMissingPeriods({ fiscalYear: 2026, organisationId: null }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(state.rows).toHaveLength(1);
    expect(get(null, 2026, 11)).toBeUndefined();
    expect(get(null, 2026, 12)).toBeUndefined();
  });

  it('D2. rejects date overlaps with another fiscal year without partial writes', async () => {
    // A period from FY2027 that starts before FY2026 ends overlaps December.
    seed(null, 2027, 1, '2026-12-15', '2027-01-14');

    await expect(
      accountingPeriodService.generateMissingPeriods({ fiscalYear: 2026, organisationId: null }),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(state.rows).toHaveLength(1);
  });

  it('E. keeps platform and organisation scopes isolated', async () => {
    seed(null, 2026, 8, '2026-08-01', '2026-08-31', 1);
    seed(null, 2026, 9, '2026-09-01', '2026-09-30', 2);

    const orgSummary = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: 39,
    });

    expect(orgSummary.created).toBe(12);
    expect(state.rows.filter((row) => row.organisation_id === 39)).toHaveLength(12);
    // Platform rows are untouched by the organisation generation.
    expect(state.rows.filter((row) => row.organisation_id === null)).toHaveLength(2);
    expect(get(null, 2026, 10)).toBeUndefined();
    expect(get(39, 2026, 10)).toBeDefined();

    const platformSummary = await accountingPeriodService.generateMissingPeriods({
      fiscalYear: 2026,
      organisationId: null,
    });
    expect(platformSummary.created).toBe(3);
    expect(state.rows.filter((row) => row.organisation_id === null)).toHaveLength(5);
    // The organisation book is not modified by platform generation.
    expect(state.rows.filter((row) => row.organisation_id === 39)).toHaveLength(12);
  });

  it('F. concurrent requests cannot create duplicate periods', async () => {
    const [first, second] = await Promise.all([
      accountingPeriodService.generateMissingPeriods({ fiscalYear: 2026, organisationId: null }),
      accountingPeriodService.generateMissingPeriods({ fiscalYear: 2026, organisationId: null }),
    ]);

    expect(state.rows).toHaveLength(12);
    expect(new Set(state.rows.map((row) => row.period_number)).size).toBe(12);
    expect(first.created + second.created).toBe(12);
    expect(Math.min(first.created, second.created)).toBe(0);
  });

  it('G. uses calendar-year boundaries including leap years', () => {
    const periods = buildCalendarPeriods(2026);
    expect(periods).toHaveLength(12);
    expect(periods[0]).toMatchObject({ periodNumber: 1, startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(periods[1]).toMatchObject({ periodNumber: 2, startDate: '2026-02-01', endDate: '2026-02-28' });
    expect(periods[11]).toMatchObject({ periodNumber: 12, startDate: '2026-12-01', endDate: '2026-12-31' });

    const leap = buildCalendarPeriods(2028);
    expect(leap[1]).toMatchObject({ periodNumber: 2, startDate: '2028-02-01', endDate: '2028-02-29' });
    expect(leap[11].endDate).toBe('2028-12-31');
  });

  it('rejects invalid fiscal years', async () => {
    expect(() => validateFiscalYear('not-a-year')).toThrow(/fiscalYear/);
    expect(() => validateFiscalYear(1969)).toThrow(/fiscalYear/);
    expect(() => validateFiscalYear(2101)).toThrow(/fiscalYear/);
    await expect(
      accountingPeriodService.generateMissingPeriods({ fiscalYear: 0, organisationId: null }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
