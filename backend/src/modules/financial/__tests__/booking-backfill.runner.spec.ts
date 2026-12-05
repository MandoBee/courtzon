import { describe, it, expect, vi } from 'vitest';

/**
 * D-06 — Booking #39 accounting backfill runner (OFFLINE unit tests).
 *
 * These are MOCKED tests: all persistence and the official accounting engine
 * boundary are faked. They verify the runner's guard rails, pre-checks,
 * idempotent-resume orchestration and post-checks. They do NOT touch a real
 * database and do NOT execute the real financial backfill.
 *
 * Real-database behaviour of the official engine (idempotency, unique key,
 * transaction rollback) is covered by the existing accounting integration tests.
 */

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: vi.fn(async () => [[], []]),
    query: vi.fn(async () => [[], []]),
    end: vi.fn(async () => undefined),
  }),
}));

vi.mock('../../../shared/utils/business-date.js', () => ({
  getLocalBusinessDate: vi.fn(async () => '2026-12-05'),
  getLocalToday: vi.fn(async () => '2026-12-05'),
  getPlatformTimezone: vi.fn(async () => 'Africa/Cairo'),
  setPlatformTimezone: vi.fn(),
}));

vi.mock('../application/accounting-event.listener.js', () => ({
  postBookingPaymentAccountingForBackfill: vi.fn(async () => undefined),
}));

vi.mock('../application/accounting-engine.service.js', () => ({
  CONCEPT_ACCOUNT_CODE_DEFAULTS: {
    booking_card_payment: { merchant_payable: '2202' },
    booking_org_receivable: {},
  },
  ORG_MARKETPLACE_ACCOUNT_CODES: {
    marketplace_receivable: {
      code: '1161',
      name: 'Marketplace Receivable',
      type: 'asset',
      normalSide: 'debit',
      parentCode: 'ASSETS-RECEIVABLES',
      description: '',
    },
    commission_expense: {
      code: 'MKT-COMM-EXP',
      name: 'Marketplace Commission Expense',
      type: 'expense',
      normalSide: 'debit',
      parentCode: 'EXPENSES-GENERAL',
      description: '',
    },
    court_rental_revenue: {
      code: 'MKT-COURT-REN',
      name: 'Court Rental Revenue',
      type: 'revenue',
      normalSide: 'credit',
      parentCode: 'REVENUE-COURT',
      description: '',
    },
  },
}));

vi.mock('../application/accounting-concepts.js', () => ({
  getEventConcepts: (eventType: string) => {
    if (eventType === 'booking_card_payment') {
      return [
        { concept: 'payment_clearing', side: 'debit' },
        { concept: 'merchant_payable', side: 'credit' },
        { concept: 'platform_commission', side: 'credit' },
        { concept: 'tax_liability', side: 'credit' },
      ];
    }
    if (eventType === 'booking_org_receivable') {
      return [
        { concept: 'marketplace_receivable', side: 'debit' },
        { concept: 'commission_expense', side: 'debit' },
        { concept: 'court_rental_revenue', side: 'credit' },
      ];
    }
    throw new Error(`Unknown event_type: ${eventType}`);
  },
}));

vi.mock('../application/gl-projection.service.js', () => ({
  glProjectionService: {
    resolvePostingPeriod: vi.fn(async () => ({ id: 5, status: 'open' })),
  },
}));

vi.mock('../application/booking-accounting.service.js', () => ({
  bookingAccounting: {
    resolveBookingEconomics: vi.fn(async () => null),
  },
}));

import {
  runBackfill,
  parseRunnerArgs,
  BACKFILL_EXECUTE_FLAG,
  BACKFILL_CONFIRM_FLAG,
  type BookingSnapshot,
  type DefaultAccount,
  type LedgerRow,
  type MappingRow,
  type PaymentSnapshot,
  type PeriodResolution,
  type RunnerDeps,
  type RunnerIo,
} from '../application/booking-backfill.runner.js';

// ── Fixtures ────────────────────────────────────────────────────────────────

function validBooking(overrides: Partial<BookingSnapshot> = {}): BookingSnapshot {
  return {
    id: 39,
    organisationId: 39,
    paymentMethod: 'card',
    paymentStatus: 'paid',
    bookingStatus: 'completed',
    totalAmount: 100,
    orgAmount: 80,
    commissionAmount: 20,
    taxAmount: 0,
    coachAmount: 0,
    seriesId: null,
    ...overrides,
  };
}

const VALID_PAYMENT: PaymentSnapshot = {
  id: 7,
  currency: 'EGP',
  paymentStatus: 'paid',
  amount: 100,
  paymentMethod: 'card',
};

const MAPPINGS: MappingRow[] = [
  { eventType: 'booking_card_payment', concept: 'payment_clearing', organisationId: null, accountId: 110, accountCode: '1100', accountName: 'Payment Clearing' },
  { eventType: 'booking_card_payment', concept: 'platform_commission', organisationId: null, accountId: 410, accountCode: '4100', accountName: 'Platform Commission' },
  { eventType: 'booking_card_payment', concept: 'tax_liability', organisationId: null, accountId: 230, accountCode: '2300', accountName: 'Tax Liability' },
  { eventType: 'booking_org_receivable', concept: 'marketplace_receivable', organisationId: 39, accountId: 116, accountCode: '1161', accountName: 'Marketplace Receivable' },
  { eventType: 'booking_org_receivable', concept: 'commission_expense', organisationId: 39, accountId: 521, accountCode: 'MKT-COMM-EXP', accountName: 'Commission Expense' },
  { eventType: 'booking_org_receivable', concept: 'court_rental_revenue', organisationId: 39, accountId: 411, accountCode: 'MKT-COURT-REN', accountName: 'Court Rental Revenue' },
];

const DEFAULTS = new Map<string, DefaultAccount>([['2202', { id: 220, code: '2202', name: 'Merchant Payable' }]]);

function row(
  id: number,
  eventType: string,
  side: 'debit' | 'credit',
  amount: number,
  organisationId: number | null,
  accountId: number,
  transactionId: string,
): LedgerRow {
  return {
    id,
    transactionId,
    eventType,
    side,
    amount,
    organisationId,
    periodId: 5,
    accountId,
    accountCode: String(accountId),
    accountName: null,
    glId: id + 1000,
    entryDate: '2026-12-05',
  };
}

function platformRows(startId = 1, tx = 'acct_platform'): LedgerRow[] {
  return [
    row(startId, 'booking_card_payment', 'debit', 100, null, 110, tx),
    row(startId + 1, 'booking_card_payment', 'credit', 80, null, 220, tx),
    row(startId + 2, 'booking_card_payment', 'credit', 20, null, 410, tx),
  ];
}

function orgRows(startId = 4, tx = 'acct_org'): LedgerRow[] {
  return [
    row(startId, 'booking_org_receivable', 'debit', 80, 39, 116, tx),
    row(startId + 1, 'booking_org_receivable', 'debit', 20, 39, 521, tx),
    row(startId + 2, 'booking_org_receivable', 'credit', 100, 39, 411, tx),
  ];
}

const SETTLEMENT_ROWS: LedgerRow[] = [
  row(290, 'settlement_paid', 'debit', 80, null, 220, 'acct_settlement'),
  row(291, 'settlement_paid', 'credit', 80, null, 112, 'acct_settlement'),
  row(292, 'settlement_org_receipt', 'debit', 80, 39, 1161, 'acct_settlement_org'),
  row(293, 'settlement_org_receipt', 'credit', 80, 39, 112, 'acct_settlement_org'),
];

interface FakeState {
  booking: BookingSnapshot | null;
  payment: PaymentSnapshot | null;
  rows: LedgerRow[];
  settlement: LedgerRow[];
  mappings: MappingRow[];
  defaults: Map<string, DefaultAccount>;
  orgAccounts: Map<string, DefaultAccount>;
  periods: PeriodResolution;
  postImpl: (() => Promise<void>) | null;
  calls: { post: number };
}

function openPeriods(): PeriodResolution {
  return {
    businessDate: '2026-12-05',
    platform: { periodId: 5, status: 'open', error: null, source: 'platform' },
    organisation: { periodId: 5, status: 'open', error: null, source: 'platform' },
  };
}

function defaultPostEngine(state: FakeState): Promise<void> {
  const hasPlatform = state.rows.some((r) => r.eventType === 'booking_card_payment');
  const hasOrg = state.rows.some((r) => r.eventType === 'booking_org_receivable');
  const nextId = () => Math.max(0, ...state.rows.map((r) => r.id)) + 1;
  if (!hasPlatform) state.rows.push(...platformRows(nextId(), 'acct_platform_new'));
  if (!hasOrg) state.rows.push(...orgRows(nextId(), 'acct_org_new'));
  return Promise.resolve();
}

function makeState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    booking: validBooking(),
    payment: VALID_PAYMENT,
    rows: [],
    settlement: SETTLEMENT_ROWS,
    mappings: MAPPINGS,
    defaults: DEFAULTS,
    orgAccounts: new Map(),
    periods: openPeriods(),
    postImpl: null,
    calls: { post: 0 },
    ...overrides,
  };
}

function makeDeps(state: FakeState): RunnerDeps {
  return {
    loadBooking: vi.fn(async () => state.booking),
    loadPayment: vi.fn(async () => state.payment),
    loadPostings: vi.fn(async () => {
      const { summarizePostings } = await import('../application/booking-backfill.runner.js');
      // Snapshot the rows so the pre-check and post-check observe separate reads,
      // like the real database queries do.
      return summarizePostings(state.rows.map((r) => ({ ...r })));
    }),
    loadMappings: vi.fn(async () => state.mappings),
    loadDefaultAccounts: vi.fn(async () => state.defaults),
    loadOrgAccounts: vi.fn(async () => state.orgAccounts),
    resolvePeriods: vi.fn(async () => state.periods),
    resolveEconomics: vi.fn(async () =>
      state.booking
        ? {
            bookingId: state.booking.id,
            organisationId: state.booking.organisationId,
            grossAmount: state.booking.totalAmount,
            taxAmount: state.booking.taxAmount,
            commissionAmount: state.booking.commissionAmount,
            coachAmount: state.booking.coachAmount,
            orgAmount: state.booking.orgAmount,
            paymentMethod: state.booking.paymentMethod ?? 'card',
            currency: 'EGP',
            seriesId: state.booking.seriesId,
          }
        : null,
    ),
    loadSettlementJournals: vi.fn(async () => state.settlement),
    postBookingPaymentAccounting: vi.fn(async () => {
      state.calls.post += 1;
      if (state.postImpl) return state.postImpl();
      return defaultPostEngine(state);
    }),
  };
}

function makeIo() {
  const log: string[] = [];
  const error: string[] = [];
  const io: RunnerIo = { log: (m) => log.push(m), error: (m) => error.push(m) };
  return { io, log, error };
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('D-06 booking backfill runner — argument guards', () => {
  it('rejects unknown arguments', () => {
    expect(() => parseRunnerArgs(['--booking', '40'])).toThrow(/Unknown argument/);
  });

  it('defaults to dry-run and requires the booking-specific confirmation for execution', () => {
    expect(parseRunnerArgs([])).toEqual({ execute: false, confirmed: false, help: false });
    expect(parseRunnerArgs(['--execute'])).toEqual({ execute: true, confirmed: false, help: false });
    expect(parseRunnerArgs(['--execute', BACKFILL_CONFIRM_FLAG])).toEqual({ execute: true, confirmed: true, help: false });
    expect(parseRunnerArgs(['--execute', '--dry-run'])).toEqual({ execute: false, confirmed: false, help: false });
  });
});

describe('D-06 booking backfill runner — dry-run safety', () => {
  it('default invocation performs no writes', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    const { io, log } = makeIo();

    const code = await runBackfill([], deps, io);

    expect(code).toBe(0);
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    expect(state.rows).toEqual([]);
    expect(log.join('\n')).toContain('DRY-RUN complete. No writes were performed.');
  });

  it('--execute without the confirmation token refuses to write', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    const { io, error } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG], deps, io);

    expect(code).toBe(2);
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    expect(error.join('\n')).toContain('REFUSED');
  });

  it('reports both groups already posted as an idempotent no-op', async () => {
    const state = makeState({ rows: [...platformRows(), ...orgRows()] });
    const deps = makeDeps(state);
    const { io, log } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    expect(log.join('\n')).toContain('idempotent no-op');
  });
});

describe('D-06 booking backfill runner — precondition rejection', () => {
  const cases: Array<[string, Partial<FakeState>]> = [
    ['missing booking', { booking: null }],
    ['wrong organisation', { booking: validBooking({ organisationId: 38 }) }],
    ['wrong payment method', { booking: validBooking({ paymentMethod: 'wallet' }) }],
    ['unpaid booking', { booking: validBooking({ paymentStatus: 'pending' }) }],
    ['cancelled booking', { booking: validBooking({ bookingStatus: 'cancelled' }) }],
    ['wrong total', { booking: validBooking({ totalAmount: 99 }) }],
    ['wrong organisation amount', { booking: validBooking({ orgAmount: 79 }) }],
    ['wrong commission', { booking: validBooking({ commissionAmount: 19 }) }],
    ['unexpected tax', { booking: validBooking({ taxAmount: 5 }) }],
    ['unexpected coach share', { booking: validBooking({ coachAmount: 10 }) }],
    ['recurring-series occurrence', { booking: validBooking({ seriesId: 7 }) }],
    ['missing paid payment', { payment: null }],
    ['wrong currency', { payment: { ...VALID_PAYMENT, currency: 'USD' } }],
    ['wrong payment amount', { payment: { ...VALID_PAYMENT, amount: 99 } }],
  ];

  for (const [name, override] of cases) {
    it(`rejects ${name} without writing`, async () => {
      const state = makeState(override);
      const deps = makeDeps(state);
      const { io } = makeIo();

      const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

      expect(code).toBe(1);
      expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
      expect(state.rows).toEqual([]);
    });
  }

  it('rejects a closed or missing accounting period', async () => {
    const closed = openPeriods();
    closed.platform = { periodId: 5, status: 'closed', error: null, source: 'platform' };
    const missing = openPeriods();
    missing.organisation = { periodId: null, status: null, error: 'No accounting period found for date 2026-12-05', source: 'none' };

    for (const periods of [closed, missing]) {
      const state = makeState({ periods });
      const deps = makeDeps(state);
      const { io } = makeIo();
      const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);
      expect(code).toBe(1);
      expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    }
  });

  it('rejects unresolved accounting mappings', async () => {
    const state = makeState({ mappings: MAPPINGS.filter((m) => m.concept !== 'court_rental_revenue') });
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(1);
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
  });

  it('falls back to global mapping rows for an organisation event, like the engine', async () => {
    // The engine uses org-scoped rows when present, otherwise the global rows.
    const globalOrgMappings = MAPPINGS.map((m) =>
      m.eventType === 'booking_org_receivable' ? { ...m, organisationId: null } : m,
    );
    const state = makeState({ mappings: globalOrgMappings });
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    expect(state.rows).toHaveLength(6);
  });

  it('resolves merchant_payable from the code default 2202 when no mapping row exists', async () => {
    const state = makeState({
      mappings: MAPPINGS.filter((m) => m.concept !== 'merchant_payable'),
    });
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    const credits = state.rows.filter(
      (r) => r.eventType === 'booking_card_payment' && r.side === 'credit' && r.amount === 80,
    );
    expect(credits).toHaveLength(1);
    expect(credits[0].accountId).toBe(220);
  });

  it('--help exits without touching persistence', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    const { io, log } = makeIo();

    const code = await runBackfill(['--help'], deps, io);

    expect(code).toBe(0);
    expect(deps.loadBooking).not.toHaveBeenCalled();
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    expect(log.join('\n')).toContain('Usage:');
  });
});

describe('D-06 booking backfill runner — org-book provisioning preview', () => {
  const PROVISIONING_DEFAULTS = new Map<string, DefaultAccount>([
    ['2202', { id: 220, code: '2202', name: 'Merchant Payable' }],
    ['ASSETS-RECEIVABLES', { id: 900, code: 'ASSETS-RECEIVABLES', name: 'Receivables' }],
    ['EXPENSES-GENERAL', { id: 901, code: 'EXPENSES-GENERAL', name: 'General Expenses' }],
    ['REVENUE-COURT', { id: 902, code: 'REVENUE-COURT', name: 'Court Revenue' }],
  ]);

  function provisioningState(): FakeState {
    return makeState({
      mappings: MAPPINGS.filter((m) => m.eventType !== 'booking_org_receivable'),
      defaults: PROVISIONING_DEFAULTS,
    });
  }

  it('accepts a dry-run and reports the accounts the engine will provision', async () => {
    const state = provisioningState();
    const deps = makeDeps(state);
    const { io, log } = makeIo();

    const code = await runBackfill([], deps, io);

    expect(code).toBe(0);
    expect(deps.postBookingPaymentAccounting).not.toHaveBeenCalled();
    expect(log.join('\n')).toContain('provisioned on execution');
    expect(log.join('\n')).toContain('idempotently provision');
  });

  it('matches provisioned org lines by account code after execution', async () => {
    const state = provisioningState();
    state.postImpl = async () => {
      state.rows.push(...platformRows(1, 'acct_platform_new'));
      state.rows.push(
        {
          id: 4, transactionId: 'acct_org_new', eventType: 'booking_org_receivable', side: 'debit',
          amount: 80, organisationId: 39, periodId: 5, accountId: 1500, accountCode: '1161',
          accountName: 'Marketplace Receivable', glId: 1004, entryDate: '2026-12-05',
        },
        {
          id: 5, transactionId: 'acct_org_new', eventType: 'booking_org_receivable', side: 'debit',
          amount: 20, organisationId: 39, periodId: 5, accountId: 1501, accountCode: 'MKT-COMM-EXP',
          accountName: 'Marketplace Commission Expense', glId: 1005, entryDate: '2026-12-05',
        },
        {
          id: 6, transactionId: 'acct_org_new', eventType: 'booking_org_receivable', side: 'credit',
          amount: 100, organisationId: 39, periodId: 5, accountId: 1502, accountCode: 'MKT-COURT-REN',
          accountName: 'Court Rental Revenue', glId: 1006, entryDate: '2026-12-05',
        },
      );
    };
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    expect(state.rows).toHaveLength(6);
  });
});

describe('D-06 booking backfill runner — idempotent execution and resume', () => {
  it('posts both groups with balanced, correctly-mapped entries', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    const { io, log } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    expect(deps.postBookingPaymentAccounting).toHaveBeenCalledTimes(1);
    expect(state.rows).toHaveLength(6);

    const platform = state.rows.filter((r) => r.eventType === 'booking_card_payment');
    const org = state.rows.filter((r) => r.eventType === 'booking_org_receivable');
    expect(platform.filter((r) => r.side === 'debit').reduce((s, r) => s + r.amount, 0)).toBe(100);
    expect(platform.filter((r) => r.side === 'credit').reduce((s, r) => s + r.amount, 0)).toBe(100);
    expect(org.filter((r) => r.side === 'debit').reduce((s, r) => s + r.amount, 0)).toBe(100);
    expect(org.filter((r) => r.side === 'credit').reduce((s, r) => s + r.amount, 0)).toBe(100);
    expect(log.join('\n')).toContain('SUCCESS');
  });

  it('does not duplicate an existing platform group', async () => {
    const existing = platformRows();
    const state = makeState({ rows: [...existing] });
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    const platform = state.rows.filter((r) => r.eventType === 'booking_card_payment');
    expect(platform.map((r) => r.id)).toEqual(existing.map((r) => r.id));
    expect(new Set(platform.map((r) => r.transactionId)).size).toBe(1);
    expect(state.rows.filter((r) => r.eventType === 'booking_org_receivable')).toHaveLength(3);
  });

  it('does not duplicate an existing organisation group', async () => {
    const existing = orgRows();
    const state = makeState({ rows: [...existing] });
    const deps = makeDeps(state);
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(0);
    const org = state.rows.filter((r) => r.eventType === 'booking_org_receivable');
    expect(org.map((r) => r.id)).toEqual(existing.map((r) => r.id));
    expect(new Set(org.map((r) => r.transactionId)).size).toBe(1);
    expect(state.rows.filter((r) => r.eventType === 'booking_card_payment')).toHaveLength(3);
  });

  it('is safely resumable when the platform group commits but the organisation group fails', async () => {
    const state = makeState();
    state.postImpl = async () => {
      state.rows.push(...platformRows(1, 'acct_platform_first'));
      throw new Error('organisation posting failed (simulated)');
    };
    const firstDeps = makeDeps(state);
    const firstIo = makeIo();

    const firstCode = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], firstDeps, firstIo.io);

    expect(firstCode).toBe(1);
    expect(state.rows.filter((r) => r.eventType === 'booking_card_payment')).toHaveLength(3);
    expect(state.rows.filter((r) => r.eventType === 'booking_org_receivable')).toHaveLength(0);
    expect(firstIo.error.join('\n')).toContain('POSTING FAILED');

    // Authorized retry: only the missing group is posted, the platform group is
    // never duplicated.
    state.postImpl = null;
    const secondDeps = makeDeps(state);
    const secondIo = makeIo();
    const secondCode = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], secondDeps, secondIo.io);

    expect(secondCode).toBe(0);
    expect(state.rows.filter((r) => r.eventType === 'booking_card_payment')).toHaveLength(3);
    expect(state.rows.filter((r) => r.eventType === 'booking_org_receivable')).toHaveLength(3);
    expect(new Set(state.rows.filter((r) => r.eventType === 'booking_card_payment').map((r) => r.transactionId)).size).toBe(1);
  });
});

describe('D-06 booking backfill runner — post-check protections', () => {
  it('detects a change to settlement #4 journals', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    let reads = 0;
    deps.loadSettlementJournals = vi.fn(async () => {
      reads += 1;
      return reads === 1 ? SETTLEMENT_ROWS : [{ ...SETTLEMENT_ROWS[0], amount: 79 }];
    });
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(1);
  });

  it('detects a booking/payment state change', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    let reads = 0;
    deps.loadBooking = vi.fn(async () => {
      reads += 1;
      return reads === 1 ? validBooking() : validBooking({ bookingStatus: 'cancelled' });
    });
    const { io } = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io);

    expect(code).toBe(1);
  });

  it('keeps booking/payment state and outbox records untouched', async () => {
    const state = makeState();
    const deps = makeDeps(state);
    const io = makeIo();

    const code = await runBackfill([BACKFILL_EXECUTE_FLAG, BACKFILL_CONFIRM_FLAG], deps, io.io);

    expect(code).toBe(0);
    // The runner has no outbox/notification/booking-write dependency at all:
    // the only mutating dependency is the official accounting engine call.
    expect(Object.keys(deps).filter((k) => !k.startsWith('load') && !k.startsWith('resolve'))).toEqual([
      'postBookingPaymentAccounting',
    ]);
    expect(state.booking).toEqual(validBooking());
    expect(state.payment).toEqual(VALID_PAYMENT);
    expect(state.settlement).toEqual(SETTLEMENT_ROWS);
  });
});
