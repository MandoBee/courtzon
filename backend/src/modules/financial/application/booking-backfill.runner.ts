import { getPool } from '../../../database/mysql.js';
import { getLocalBusinessDate } from '../../../shared/utils/business-date.js';
import { getEventConcepts } from './accounting-concepts.js';
import { CONCEPT_ACCOUNT_CODE_DEFAULTS, ORG_MARKETPLACE_ACCOUNT_CODES } from './accounting-engine.service.js';
import { glProjectionService } from './gl-projection.service.js';
import { bookingAccounting, type BookingEconomics } from './booking-accounting.service.js';
import { postBookingPaymentAccountingForBackfill } from './accounting-event.listener.js';
import { bookingBackfillRepository } from '../infrastructure/repositories/booking-backfill.repository.js';

/**
 * D-06 — Booking #39 accounting backfill runner.
 *
 * SAFETY MODEL
 * - Dry-run by default: without `--execute` the runner performs SELECTs only.
 * - Actual posting requires BOTH `--execute` AND `--confirm-booking-39`.
 * - The booking ID and organisation ID are hard-coded; there is no id argument
 *   and no environment-variable override.
 * - All accounting is produced by the official engine via
 *   `postBookingPaymentAccountingForBackfill` (the canonical
 *   `postBookingPaymentAccounting` implementation). This runner NEVER writes a
 *   journal line, ledger row, balance, booking/payment state or outbox record.
 * - The runner is resumable: the official engine's `hasPosting` guard + the
 *   ledger `uk_dedup` key mean a re-run only posts the group that is missing and
 *   never duplicates a group that already committed.
 */

export const BACKFILL_BOOKING_ID = 39;
export const BACKFILL_ORGANISATION_ID = 39;
export const BACKFILL_SETTLEMENT_ID = 4;
export const BACKFILL_EXECUTE_FLAG = '--execute';
export const BACKFILL_CONFIRM_FLAG = '--confirm-booking-39';

export const BACKFILL_EXPECTED = Object.freeze({
  paymentMethod: 'card',
  currency: 'EGP',
  totalAmount: 100,
  orgAmount: 80,
  commissionAmount: 20,
  taxAmount: 0,
  coachAmount: 0,
});

const CENT = 0.01;
const PLATFORM_EVENT = 'booking_card_payment';
const ORG_EVENT = 'booking_org_receivable';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function sameMoney(a: number, b: number): boolean {
  return Math.abs(round2(a) - round2(b)) < CENT;
}

function money(value: number): string {
  return round2(value).toFixed(2);
}

// ── Types ───────────────────────────────────────────────────────────────────

export interface BookingSnapshot {
  id: number;
  organisationId: number | null;
  paymentMethod: string | null;
  paymentStatus: string | null;
  bookingStatus: string | null;
  totalAmount: number;
  orgAmount: number;
  commissionAmount: number;
  taxAmount: number;
  coachAmount: number;
  seriesId: number | null;
}

export interface PaymentSnapshot {
  id: number;
  currency: string;
  paymentStatus: string;
  amount: number;
  paymentMethod: string;
}

export interface LedgerRow {
  id: number;
  transactionId: string | null;
  eventType: string | null;
  side: string;
  amount: number;
  organisationId: number | null;
  periodId: number | null;
  accountId: number | null;
  accountCode: string | null;
  accountName: string | null;
  glId: number | null;
  entryDate: string | null;
}

export interface PostingSummary {
  rows: LedgerRow[];
  platformPosted: boolean;
  orgPosted: boolean;
  platformTransactions: number;
  orgTransactions: number;
}

export interface MappingRow {
  eventType: string;
  concept: string;
  organisationId: number | null;
  accountId: number | null;
  accountCode: string | null;
  accountName: string | null;
}

export interface DefaultAccount {
  id: number;
  code: string;
  name: string;
}

export interface PeriodScopeResolution {
  periodId: number | null;
  status: string | null;
  error: string | null;
  source: 'organisation' | 'platform' | 'none';
}

export interface PeriodResolution {
  businessDate: string;
  platform: PeriodScopeResolution;
  organisation: PeriodScopeResolution;
}

export interface ExpectedLine {
  scope: 'platform' | 'organisation';
  eventType: string;
  concept: string;
  side: 'debit' | 'credit';
  /** Null when the account will be created by the engine's idempotent org-book provisioning. */
  accountId: number | null;
  accountCode: string;
  accountName: string;
  amount: number;
  /** True when the official engine will create this org-book account on execution. */
  provisioned: boolean;
}

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface PrecheckResult {
  ok: boolean;
  checks: Check[];
  mappingErrors: string[];
  booking: BookingSnapshot | null;
  payment: PaymentSnapshot | null;
  postings: PostingSummary | null;
  periods: PeriodResolution | null;
  mappings: MappingRow[];
  expectedLines: ExpectedLine[];
  /** Org-book account codes the official engine will create during execution. */
  provisionPlan: string[];
  settlementBaseline: LedgerRow[];
}

export interface PostcheckResult {
  ok: boolean;
  checks: Check[];
  createdRows: LedgerRow[];
  platform: { debit: number; credit: number; rows: LedgerRow[] };
  organisation: { debit: number; credit: number; rows: LedgerRow[] };
}

export interface RunnerDeps {
  loadBooking(bookingId: number): Promise<BookingSnapshot | null>;
  loadPayment(bookingId: number): Promise<PaymentSnapshot | null>;
  loadPostings(bookingId: number): Promise<PostingSummary>;
  loadMappings(organisationId: number): Promise<MappingRow[]>;
  loadDefaultAccounts(codes: string[]): Promise<Map<string, DefaultAccount>>;
  /** Org-scoped accounts that already exist (by code) for the organisation. */
  loadOrgAccounts(organisationId: number, codes: string[]): Promise<Map<string, DefaultAccount>>;
  resolvePeriods(organisationId: number): Promise<PeriodResolution>;
  resolveEconomics(bookingId: number): Promise<BookingEconomics | null>;
  loadSettlementJournals(settlementId: number): Promise<LedgerRow[]>;
  postBookingPaymentAccounting(bookingId: number): Promise<void>;
}

export interface RunnerIo {
  log(message: string): void;
  error(message: string): void;
}

export interface RunnerArgs {
  execute: boolean;
  confirmed: boolean;
  help: boolean;
}

// ── Argument parsing ────────────────────────────────────────────────────────

export function parseRunnerArgs(argv: string[]): RunnerArgs {
  const args: RunnerArgs = { execute: false, confirmed: false, help: false };
  for (const raw of argv) {
    const arg = raw.trim();
    if (arg === '--help' || arg === '-h') {
      args.help = true;
      continue;
    }
    if (arg === BACKFILL_EXECUTE_FLAG) {
      args.execute = true;
      continue;
    }
    if (arg === '--dry-run') {
      args.execute = false;
      continue;
    }
    if (arg === BACKFILL_CONFIRM_FLAG) {
      args.confirmed = true;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}. Only ${BACKFILL_EXECUTE_FLAG}, --dry-run, ${BACKFILL_CONFIRM_FLAG}, --help are accepted.`);
  }
  return args;
}

export function printHelp(io: RunnerIo): void {
  io.log('CourtZon D-06 — Booking #39 accounting backfill runner');
  io.log('');
  io.log('Usage:');
  io.log('  node scripts/backfill-booking-39-accounting.mjs                      # dry-run (read-only, default)');
  io.log(`  node scripts/backfill-booking-39-accounting.mjs ${BACKFILL_EXECUTE_FLAG} ${BACKFILL_CONFIRM_FLAG}   # execute (authorized)`);
  io.log('');
  io.log('The runner is hard-restricted to booking #39 / organisation #39 / card / EGP / 100.00.');
  io.log('It uses the official accounting engine, never writes journals directly, and is idempotent.');
}

// ── Default dependencies (production DB) ────────────────────────────────────

function mapLedgerRow(row: Record<string, unknown>): LedgerRow {
  return {
    id: Number(row.id),
    transactionId: row.transaction_id == null ? null : String(row.transaction_id),
    eventType: row.event_type == null ? null : String(row.event_type),
    side: String(row.side),
    amount: Number(row.amount),
    organisationId: row.organisation_id == null ? null : Number(row.organisation_id),
    periodId: row.period_id == null ? null : Number(row.period_id),
    accountId: row.chart_account_id == null ? null : Number(row.chart_account_id),
    accountCode: row.account_code == null ? null : String(row.account_code),
    accountName: row.account_name == null ? null : String(row.account_name),
    glId: row.gl_id == null ? null : Number(row.gl_id),
    entryDate: row.entry_date == null ? null : String(row.entry_date),
  };
}

export function summarizePostings(rows: LedgerRow[]): PostingSummary {
  const platformRows = rows.filter((r) => r.eventType === PLATFORM_EVENT);
  const orgRows = rows.filter((r) => r.eventType === ORG_EVENT);
  return {
    rows,
    platformPosted: platformRows.length > 0,
    orgPosted: orgRows.length > 0,
    platformTransactions: new Set(platformRows.map((r) => r.transactionId)).size,
    orgTransactions: new Set(orgRows.map((r) => r.transactionId)).size,
  };
}

export function createDefaultRunnerDeps(): RunnerDeps {
  return {
    async loadBooking(bookingId: number): Promise<BookingSnapshot | null> {
      const rows = await bookingBackfillRepository.findBooking(bookingId);
      const row = rows[0] as Record<string, unknown> | undefined;
      if (!row) return null;
      return {
        id: Number(row.id),
        organisationId: row.organisation_id == null ? null : Number(row.organisation_id),
        paymentMethod: row.payment_method == null ? null : String(row.payment_method),
        paymentStatus: row.payment_status == null ? null : String(row.payment_status),
        bookingStatus: row.booking_status == null ? null : String(row.booking_status),
        totalAmount: Number(row.total_amount ?? 0),
        orgAmount: Number(row.club_amount ?? 0),
        commissionAmount: Number(row.commission_amount ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        coachAmount: Number(row.coach_amount ?? 0),
        seriesId: row.series_id == null ? null : Number(row.series_id),
      };
    },

    async loadPayment(bookingId: number): Promise<PaymentSnapshot | null> {
      const rows = await bookingBackfillRepository.findPaidPayment(bookingId);
      const row = rows[0] as Record<string, unknown> | undefined;
      if (!row) return null;
      return {
        id: Number(row.id),
        currency: String(row.currency),
        paymentStatus: String(row.payment_status),
        amount: Number(row.amount),
        paymentMethod: String(row.payment_method),
      };
    },

    async loadPostings(bookingId: number): Promise<PostingSummary> {
      const rows = await bookingBackfillRepository.findBookingLedgerRows(bookingId);
      return summarizePostings(rows.map((row) => mapLedgerRow(row as Record<string, unknown>)));
    },

    async loadMappings(organisationId: number): Promise<MappingRow[]> {
      const rows = await bookingBackfillRepository.findMappings([PLATFORM_EVENT, ORG_EVENT], organisationId);
      return rows.map((raw) => {
        const row = raw as Record<string, unknown>;
        return {
          eventType: String(row.event_type),
          concept: String(row.concept),
          organisationId: row.organisation_id == null ? null : Number(row.organisation_id),
          accountId: row.account_id == null ? null : Number(row.account_id),
          accountCode: row.account_code == null ? null : String(row.account_code),
          accountName: row.account_name == null ? null : String(row.account_name),
        };
      });
    },

    async loadDefaultAccounts(codes: string[]): Promise<Map<string, DefaultAccount>> {
      const rows = await bookingBackfillRepository.findGlobalAccountsByCode(codes);
      const map = new Map<string, DefaultAccount>();
      for (const raw of rows) {
        const row = raw as Record<string, unknown>;
        map.set(String(row.code), { id: Number(row.id), code: String(row.code), name: String(row.name) });
      }
      return map;
    },

    async loadOrgAccounts(organisationId: number, codes: string[]): Promise<Map<string, DefaultAccount>> {
      const rows = await bookingBackfillRepository.findOrgAccountsByCode(organisationId, codes);
      const map = new Map<string, DefaultAccount>();
      for (const raw of rows) {
        const row = raw as Record<string, unknown>;
        map.set(String(row.code), { id: Number(row.id), code: String(row.code), name: String(row.name) });
      }
      return map;
    },

    async resolvePeriods(organisationId: number): Promise<PeriodResolution> {
      const businessDate = await getLocalBusinessDate(new Date());
      const resolve = async (
        scopeOrg: number | null,
      ): Promise<PeriodScopeResolution> => {
        try {
          const period = await glProjectionService.resolvePostingPeriod(businessDate, scopeOrg);
          return {
            periodId: period.id,
            status: period.status,
            error: null,
            source: scopeOrg != null ? 'organisation' : 'platform',
          };
        } catch (err) {
          return {
            periodId: null,
            status: null,
            error: err instanceof Error ? err.message : String(err),
            source: 'none',
          };
        }
      };
      return {
        businessDate,
        platform: await resolve(null),
        organisation: await resolve(organisationId),
      };
    },

    async resolveEconomics(bookingId: number): Promise<BookingEconomics | null> {
      return bookingAccounting.resolveBookingEconomics(bookingId);
    },

    async loadSettlementJournals(settlementId: number): Promise<LedgerRow[]> {
      const rows = await bookingBackfillRepository.findSettlementLedgerRows(settlementId);
      return rows.map((row) => mapLedgerRow(row as Record<string, unknown>));
    },

    async postBookingPaymentAccounting(bookingId: number): Promise<void> {
      return postBookingPaymentAccountingForBackfill(bookingId);
    },
  };
}

// ── Expected mapping / lines ────────────────────────────────────────────────

interface ResolvedMapping {
  concept: string;
  side: 'debit' | 'credit';
  accountId: number | null;
  accountCode: string | null;
  accountName: string | null;
  provisioned: boolean;
}

interface MappingResolution {
  lines: ResolvedMapping[];
  errors: string[];
  provisionPlan: string[];
}

/**
 * Mirrors `accountingEngineService.resolveMapping` WITHOUT its provisioning side
 * effects:
 *   - organisation-scoped rows win when the event is posted into an org book;
 *   - otherwise the global (organisation_id IS NULL) rows are used;
 *   - any still-missing concept falls back to `CONCEPT_ACCOUNT_CODE_DEFAULTS`;
 *   - for an org-book event, a concept with no row/default is resolved through
 *     the engine's idempotent org-book provisioning: the org account is used if
 *     it already exists, otherwise it is reported as "to be provisioned" —
 *     provided its global parent account exists (the only thing provisioning
 *     needs). Nothing is written by this function.
 */
function pickMappingRows(eventType: string, organisationId: number | null, mappings: MappingRow[]): MappingRow[] {
  const forEvent = mappings.filter((m) => m.eventType === eventType);
  if (organisationId != null) {
    const scoped = forEvent.filter((m) => (m.organisationId ?? null) === organisationId);
    if (scoped.length > 0) return scoped;
  }
  return forEvent.filter((m) => (m.organisationId ?? null) === null);
}

export function resolveExpectedMappings(
  eventType: string,
  organisationId: number | null,
  mappings: MappingRow[],
  defaultAccounts: Map<string, DefaultAccount>,
  orgAccounts: Map<string, DefaultAccount> = new Map(),
): MappingResolution {
  const concepts = getEventConcepts(eventType);
  const codeDefaults = CONCEPT_ACCOUNT_CODE_DEFAULTS[eventType] ?? {};
  const scoped = pickMappingRows(eventType, organisationId, mappings);

  const lines: ResolvedMapping[] = [];
  const errors: string[] = [];
  const provisionPlan: string[] = [];

  for (const concept of concepts) {
    const row = scoped.find((m) => m.concept === concept.concept);
    let accountId = row?.accountId ?? null;
    let accountCode = row?.accountCode ?? null;
    let accountName = row?.accountName ?? null;
    let provisioned = false;

    if (accountId == null && codeDefaults[concept.concept]) {
      const fallback = defaultAccounts.get(codeDefaults[concept.concept]);
      if (fallback) {
        accountId = fallback.id;
        accountCode = fallback.code;
        accountName = fallback.name;
      }
    }

    // Org-book concepts are provisioned by the official engine on execution.
    if (accountId == null && organisationId != null) {
      const def = ORG_MARKETPLACE_ACCOUNT_CODES[concept.concept];
      if (def) {
        const existing = orgAccounts.get(def.code);
        if (existing) {
          accountId = existing.id;
          accountCode = existing.code;
          accountName = existing.name;
        } else if (defaultAccounts.has(def.parentCode)) {
          // Parent exists → the engine's INSERT of this org account will succeed.
          accountCode = def.code;
          accountName = def.name;
          provisioned = true;
          provisionPlan.push(`${def.code} (parent ${def.parentCode})`);
        } else {
          errors.push(
            `${eventType}: org account '${def.code}' missing and its parent '${def.parentCode}' is not an active global account`,
          );
        }
      }
    }

    if (accountCode == null) {
      const fallbackHint = codeDefaults[concept.concept]
        ? ` (default code ${codeDefaults[concept.concept]} not found)`
        : organisationId != null
          ? ' (no organisation/global mapping row and no org-book provisioning definition)'
          : ' (no global mapping row)';
      errors.push(`${eventType}: unresolved concept '${concept.concept}'${fallbackHint}`);
    } else if (accountId == null && !provisioned) {
      errors.push(`${eventType}: unresolved account for concept '${concept.concept}'`);
    }

    lines.push({
      concept: concept.concept,
      side: concept.side,
      accountId,
      accountCode,
      accountName,
      provisioned,
    });
  }

  return { lines, errors, provisionPlan };
}

/**
 * Mirrors the concept amounts supplied by `postBookingPaymentAccountingInner`
 * (accounting-event.listener.ts). Used ONLY to display the expected posting and
 * to verify the result after execution — the actual posting is performed by the
 * official engine, never by this runner.
 */
export function buildExpectedLines(
  booking: BookingSnapshot,
  mappings: MappingRow[],
  defaultAccounts: Map<string, DefaultAccount>,
  orgAccounts: Map<string, DefaultAccount> = new Map(),
): { lines: ExpectedLine[]; errors: string[]; provisionPlan: string[] } {
  const grossPayable = round2(booking.orgAmount + booking.commissionAmount + booking.taxAmount);
  const platformAmounts: Record<string, number> = {
    payment_clearing: grossPayable,
    merchant_payable: booking.orgAmount,
    platform_commission: booking.commissionAmount,
    tax_liability: booking.taxAmount,
  };
  const orgAmounts: Record<string, number> = {
    marketplace_receivable: booking.orgAmount,
    commission_expense: booking.commissionAmount,
    court_rental_revenue: round2(booking.orgAmount + booking.commissionAmount),
  };

  const errors: string[] = [];
  const lines: ExpectedLine[] = [];
  const provisionPlan: string[] = [];

  const build = (
    scope: 'platform' | 'organisation',
    eventType: string,
    organisationId: number | null,
    amounts: Record<string, number>,
  ) => {
    const resolved = resolveExpectedMappings(eventType, organisationId, mappings, defaultAccounts, orgAccounts);
    errors.push(...resolved.errors);
    provisionPlan.push(...resolved.provisionPlan);
    for (const line of resolved.lines) {
      const amount = round2(amounts[line.concept] ?? 0);
      if (amount === 0) continue;
      if (line.accountCode == null) continue;
      lines.push({
        scope,
        eventType,
        concept: line.concept,
        side: line.side,
        accountId: line.accountId,
        accountCode: line.accountCode,
        accountName: line.accountName ?? '',
        amount,
        provisioned: line.provisioned,
      });
    }
  };

  build('platform', PLATFORM_EVENT, null, platformAmounts);
  build('organisation', ORG_EVENT, booking.organisationId, orgAmounts);

  return { lines, errors, provisionPlan };
}

// ── Pre-checks ──────────────────────────────────────────────────────────────

const RECOGNITION_BOOKING_STATUSES = ['completed', 'confirmed', 'checked_in', 'in_progress'];

function push(checks: Check[], name: string, ok: boolean, detail: string): void {
  checks.push({ name, ok, detail });
}

export async function checkPreconditions(deps: RunnerDeps): Promise<PrecheckResult> {
  const checks: Check[] = [];
  const booking = await deps.loadBooking(BACKFILL_BOOKING_ID);

  push(checks, 'Booking exists and matches target ID', booking != null && booking.id === BACKFILL_BOOKING_ID, booking ? `booking #${booking.id}` : 'not found');

  if (!booking) {
    return {
      ok: false,
      checks,
      mappingErrors: [],
      booking: null,
      payment: null,
      postings: null,
      periods: null,
      mappings: [],
      expectedLines: [],
      provisionPlan: [],
      settlementBaseline: [],
    };
  }

  push(checks, 'Organisation matches target', booking.organisationId === BACKFILL_ORGANISATION_ID, String(booking.organisationId));
  push(checks, 'Payment method is card', booking.paymentMethod === BACKFILL_EXPECTED.paymentMethod, String(booking.paymentMethod));
  push(checks, 'Booking payment status is paid', booking.paymentStatus === 'paid', String(booking.paymentStatus));
  push(checks, 'Booking status allows recognition', RECOGNITION_BOOKING_STATUSES.includes(String(booking.bookingStatus)), String(booking.bookingStatus));
  push(checks, 'Booking total is 100.00', sameMoney(booking.totalAmount, BACKFILL_EXPECTED.totalAmount), money(booking.totalAmount));
  push(checks, 'Organisation amount is 80.00', sameMoney(booking.orgAmount, BACKFILL_EXPECTED.orgAmount), money(booking.orgAmount));
  push(checks, 'Commission is 20.00', sameMoney(booking.commissionAmount, BACKFILL_EXPECTED.commissionAmount), money(booking.commissionAmount));
  push(checks, 'Tax is 0.00', sameMoney(booking.taxAmount, BACKFILL_EXPECTED.taxAmount), money(booking.taxAmount));
  push(checks, 'No coach share on booking', sameMoney(booking.coachAmount, BACKFILL_EXPECTED.coachAmount), money(booking.coachAmount));
  push(checks, 'Booking is not a recurring-series occurrence', booking.seriesId == null, booking.seriesId == null ? 'standalone' : `series #${booking.seriesId}`);

  const payment = await deps.loadPayment(BACKFILL_BOOKING_ID);
  push(checks, 'Paid payment transaction exists', payment != null, payment ? `payment #${payment.id}` : 'not found');
  if (payment) {
    push(checks, 'Payment currency is EGP', payment.currency === BACKFILL_EXPECTED.currency, payment.currency);
    push(checks, 'Payment method is card', payment.paymentMethod === BACKFILL_EXPECTED.paymentMethod, payment.paymentMethod);
    push(checks, 'Payment amount is 100.00', sameMoney(payment.amount, BACKFILL_EXPECTED.totalAmount), money(payment.amount));
  }

  const postings = await deps.loadPostings(BACKFILL_BOOKING_ID);
  push(checks, 'No duplicate platform posting group', postings.platformTransactions <= 1, `${postings.platformTransactions} transaction(s)`);
  push(checks, 'No duplicate organisation posting group', postings.orgTransactions <= 1, `${postings.orgTransactions} transaction(s)`);

  const periods = await deps.resolvePeriods(BACKFILL_ORGANISATION_ID);
  push(
    checks,
    'Platform accounting period is open',
    periods.platform.status === 'open' && periods.platform.error == null,
    periods.platform.error ?? `period #${periods.platform.periodId} (${periods.platform.status})`,
  );
  push(
    checks,
    'Organisation accounting period is open',
    periods.organisation.status === 'open' && periods.organisation.error == null,
    periods.organisation.error ?? `period #${periods.organisation.periodId} (${periods.organisation.status})`,
  );

  const mappings = await deps.loadMappings(BACKFILL_ORGANISATION_ID);
  const defaultCodes = [
    ...Object.values(CONCEPT_ACCOUNT_CODE_DEFAULTS[PLATFORM_EVENT] ?? {}),
    ...Object.values(CONCEPT_ACCOUNT_CODE_DEFAULTS[ORG_EVENT] ?? {}),
    ...Object.values(ORG_MARKETPLACE_ACCOUNT_CODES).map((def) => def.parentCode),
  ];
  const orgAccountCodes = Object.values(ORG_MARKETPLACE_ACCOUNT_CODES).map((def) => def.code);
  const defaultAccounts = await deps.loadDefaultAccounts(defaultCodes);
  const orgAccounts = await deps.loadOrgAccounts(BACKFILL_ORGANISATION_ID, orgAccountCodes);
  const expected = buildExpectedLines(booking, mappings, defaultAccounts, orgAccounts);
  push(
    checks,
    'Required accounting mappings resolve',
    expected.errors.length === 0,
    expected.errors.length === 0
      ? expected.provisionPlan.length === 0
        ? 'all concepts resolved from existing accounts'
        : `resolved; engine will idempotently provision: ${[...new Set(expected.provisionPlan)].join(', ')}`
      : expected.errors.join('; '),
  );

  const economics = await deps.resolveEconomics(BACKFILL_BOOKING_ID);
  push(
    checks,
    'Authoritative booking economics resolve',
    economics != null && sameMoney(economics.orgAmount, booking.orgAmount) && sameMoney(economics.commissionAmount, booking.commissionAmount),
    economics ? `org=${money(economics.orgAmount)} commission=${money(economics.commissionAmount)}` : 'not resolvable',
  );

  const settlementBaseline = await deps.loadSettlementJournals(BACKFILL_SETTLEMENT_ID);
  push(checks, 'Settlement #4 journals present (baseline captured)', settlementBaseline.length > 0, `${settlementBaseline.length} row(s)`);

  const ok = checks.every((c) => c.ok);
  return {
    ok,
    checks,
    mappingErrors: expected.errors,
    booking,
    payment,
    postings,
    periods,
    mappings,
    expectedLines: expected.lines,
    provisionPlan: expected.provisionPlan,
    settlementBaseline,
  };
}

// ── Post-checks ─────────────────────────────────────────────────────────────

interface ComparableLine {
  side: string;
  accountId: number | null;
  accountCode: string | null;
  amount: number;
}

/**
 * Matches actual ledger lines against expected lines. Expected lines with a
 * concrete accountId are matched by id (strongest check); expected lines that
 * the engine will provision are matched by account code.
 */
function linesMatch(actual: ComparableLine[], expected: ComparableLine[]): boolean {
  if (actual.length !== expected.length) return false;
  const remaining = [...actual];
  for (const exp of expected) {
    const idx = remaining.findIndex(
      (row) =>
        row.side === exp.side &&
        money(row.amount) === money(exp.amount) &&
        (exp.accountId != null
          ? row.accountId === exp.accountId
          : (row.accountCode ?? null) === exp.accountCode),
    );
    if (idx < 0) return false;
    remaining.splice(idx, 1);
  }
  return remaining.length === 0;
}

export function evaluatePostState(
  pre: PrecheckResult,
  after: PostingSummary,
  bookingAfter: BookingSnapshot | null,
  paymentAfter: PaymentSnapshot | null,
  settlementAfter: LedgerRow[],
): PostcheckResult {
  const checks: Check[] = [];
  const beforeIds = new Set(pre.postings?.rows.map((r) => r.id) ?? []);
  const createdRows = after.rows.filter((r) => !beforeIds.has(r.id));

  const platformRows = after.rows.filter((r) => r.eventType === PLATFORM_EVENT);
  const orgRows = after.rows.filter((r) => r.eventType === ORG_EVENT);

  const sum = (rows: LedgerRow[], side: string) =>
    round2(rows.filter((r) => r.side === side).reduce((acc, r) => acc + r.amount, 0));

  const platform = { debit: sum(platformRows, 'debit'), credit: sum(platformRows, 'credit'), rows: platformRows };
  const organisation = { debit: sum(orgRows, 'debit'), credit: sum(orgRows, 'credit'), rows: orgRows };

  push(checks, 'Platform recognition group posted', after.platformPosted, `${platformRows.length} line(s)`);
  push(checks, 'Organisation recognition group posted', after.orgPosted, `${orgRows.length} line(s)`);
  push(checks, 'Platform group transaction count is exactly one', after.platformTransactions === 1, `${after.platformTransactions}`);
  push(checks, 'Organisation group transaction count is exactly one', after.orgTransactions === 1, `${after.orgTransactions}`);
  push(checks, 'Platform group is balanced', sameMoney(platform.debit, platform.credit), `Dr ${money(platform.debit)} / Cr ${money(platform.credit)}`);
  push(checks, 'Organisation group is balanced', sameMoney(organisation.debit, organisation.credit), `Dr ${money(organisation.debit)} / Cr ${money(organisation.credit)}`);

  const expectedPlatform = pre.expectedLines.filter((l) => l.scope === 'platform');
  const expectedOrg = pre.expectedLines.filter((l) => l.scope === 'organisation');
  push(
    checks,
    'Platform lines match expected mapping and amounts',
    linesMatch(platformRows, expectedPlatform),
    `expected ${expectedPlatform.length} line(s)`,
  );
  push(
    checks,
    'Organisation lines match expected mapping and amounts',
    linesMatch(orgRows, expectedOrg),
    `expected ${expectedOrg.length} line(s)`,
  );

  push(
    checks,
    'Every created ledger line is projected to the general ledger',
    createdRows.length > 0 && createdRows.every((r) => r.glId != null),
    `${createdRows.filter((r) => r.glId != null).length}/${createdRows.length} projected`,
  );

  const bookingUnchanged =
    bookingAfter != null &&
    pre.booking != null &&
    bookingAfter.paymentStatus === pre.booking.paymentStatus &&
    bookingAfter.bookingStatus === pre.booking.bookingStatus &&
    sameMoney(bookingAfter.totalAmount, pre.booking.totalAmount) &&
    sameMoney(bookingAfter.orgAmount, pre.booking.orgAmount) &&
    sameMoney(bookingAfter.commissionAmount, pre.booking.commissionAmount);
  push(checks, 'Booking state unchanged', bookingUnchanged, bookingAfter ? `status ${bookingAfter.bookingStatus}/${bookingAfter.paymentStatus}` : 'booking disappeared');

  const paymentUnchanged =
    (paymentAfter == null && pre.payment == null) ||
    (paymentAfter != null &&
      pre.payment != null &&
      paymentAfter.id === pre.payment.id &&
      paymentAfter.paymentStatus === pre.payment.paymentStatus &&
      paymentAfter.currency === pre.payment.currency &&
      sameMoney(paymentAfter.amount, pre.payment.amount));
  push(checks, 'Payment state unchanged', paymentUnchanged, paymentAfter ? `payment #${paymentAfter.id} ${paymentAfter.paymentStatus}` : 'no payment');

  const settlementKeys = (rows: LedgerRow[]) => rows.map((r) => `${r.id}:${r.eventType}:${r.side}:${money(r.amount)}:${r.organisationId}`).sort().join('|');
  push(
    checks,
    'Settlement #4 journals unchanged',
    settlementKeys(settlementAfter) === settlementKeys(pre.settlementBaseline),
    `${settlementAfter.length} row(s)`,
  );

  return {
    ok: checks.every((c) => c.ok),
    checks,
    createdRows,
    platform,
    organisation,
  };
}

// ── Output ──────────────────────────────────────────────────────────────────

function printChecks(checks: Check[], io: RunnerIo): void {
  for (const check of checks) {
    io.log(`  ${check.ok ? 'PASS' : 'FAIL'}  ${check.name} — ${check.detail}`);
  }
}

function printExpectedLines(lines: ExpectedLine[], io: RunnerIo): void {
  if (lines.length === 0) {
    io.log('  (none)');
    return;
  }
  for (const line of lines) {
    const scope = line.scope === 'platform' ? 'platform' : `org ${BACKFILL_ORGANISATION_ID}`;
    const suffix = line.provisioned ? ' (provisioned on execution)' : '';
    io.log(
      `  [${scope}] ${line.side.padEnd(6)} ${line.accountCode} ${line.accountName} = ${money(line.amount)}${suffix}`,
    );
  }
}

export function printPrecheck(pre: PrecheckResult, io: RunnerIo): void {
  io.log('');
  io.log('PRE-CHECK (read-only)');
  printChecks(pre.checks, io);
  io.log('');
  io.log(`Expected recognition for booking #${BACKFILL_BOOKING_ID} (derived from the official engine + booking economics):`);
  printExpectedLines(pre.expectedLines, io);
  if (pre.postings) {
    io.log('');
    io.log(`Existing booking ledger groups: platform=${pre.postings.platformPosted ? 'posted' : 'missing'} (${pre.postings.platformTransactions} tx), organisation=${pre.postings.orgPosted ? 'posted' : 'missing'} (${pre.postings.orgTransactions} tx).`);
  }
}

export function printPostcheck(post: PostcheckResult, io: RunnerIo): void {
  io.log('');
  io.log('POST-CHECK (read-only)');
  printChecks(post.checks, io);
  io.log('');
  io.log(`Newly created ledger IDs: ${post.createdRows.length ? post.createdRows.map((r) => r.id).join(', ') : 'none'}`);
  for (const line of post.createdRows) {
    const scope = line.organisationId == null ? 'platform' : `org ${line.organisationId}`;
    io.log(`  #${line.id} [${scope}] ${line.eventType} ${line.side} ${line.amount.toFixed(2)} (account ${line.accountCode ?? line.accountId}, period ${line.periodId ?? '?'})`);
  }
  io.log('');
  io.log(`Platform totals:     Dr ${money(post.platform.debit)} / Cr ${money(post.platform.credit)}`);
  io.log(`Organisation totals: Dr ${money(post.organisation.debit)} / Cr ${money(post.organisation.credit)}`);
}

// ── Orchestration ───────────────────────────────────────────────────────────

export async function runBackfill(
  argv: string[],
  deps: RunnerDeps = createDefaultRunnerDeps(),
  io: RunnerIo = console,
): Promise<number> {
  let args: RunnerArgs;
  try {
    args = parseRunnerArgs(argv);
  } catch (err) {
    io.error(`USAGE ERROR: ${err instanceof Error ? err.message : String(err)}`);
    io.error('No writes performed.');
    return 2;
  }

  if (args.help) {
    printHelp(io);
    return 0;
  }

  if (args.execute && !args.confirmed) {
    io.error(`REFUSED: ${BACKFILL_EXECUTE_FLAG} requires the booking-specific confirmation flag ${BACKFILL_CONFIRM_FLAG}. No writes performed.`);
    return 2;
  }

  io.log('CourtZon D-06 — Booking #39 accounting backfill runner');
  io.log(`Mode: ${args.execute ? 'EXECUTE (authorized)' : 'DRY-RUN (default, read-only)'}`);

  const pre = await checkPreconditions(deps);
  printPrecheck(pre, io);

  if (!pre.ok) {
    io.error('');
    io.error('PRECHECK FAILED — no accounting was posted.');
    return 1;
  }

  const before = pre.postings!;
  if (before.platformPosted && before.orgPosted) {
    io.log('');
    io.log('Both recognition groups already exist — idempotent no-op. Nothing written.');
    return 0;
  }

  if (!args.execute) {
    io.log('');
    io.log('DRY-RUN complete. No writes were performed.');
    io.log(`To execute (requires separate authorization): node scripts/backfill-booking-39-accounting.mjs ${BACKFILL_EXECUTE_FLAG} ${BACKFILL_CONFIRM_FLAG}`);
    return 0;
  }

  io.log('');
  io.log('EXECUTING official accounting engine for booking #39 (idempotent per group)…');

  let postError: Error | null = null;
  try {
    await deps.postBookingPaymentAccounting(BACKFILL_BOOKING_ID);
  } catch (err) {
    postError = err instanceof Error ? err : new Error(String(err));
  }

  const after = await deps.loadPostings(BACKFILL_BOOKING_ID);
  const bookingAfter = await deps.loadBooking(BACKFILL_BOOKING_ID);
  const paymentAfter = await deps.loadPayment(BACKFILL_BOOKING_ID);
  const settlementAfter = await deps.loadSettlementJournals(BACKFILL_SETTLEMENT_ID);

  const post = evaluatePostState(pre, after, bookingAfter, paymentAfter, settlementAfter);
  printPostcheck(post, io);

  if (postError) {
    io.error('');
    io.error(`POSTING FAILED: ${postError.message}`);
    io.error('Re-run the same command to safely resume the missing group; already-committed groups are never duplicated.');
    return 1;
  }

  if (!post.ok) {
    io.error('');
    io.error('POSTCHECK FAILED — inspect the items above. No further writes were attempted.');
    return 1;
  }

  io.log('');
  io.log('SUCCESS: both recognition groups are present, balanced and match the expected mapping.');
  return 0;
}

/** Close the shared MySQL pool so the process can exit cleanly. */
export async function shutdownRunner(): Promise<void> {
  try {
    await getPool().end();
  } catch {
    /* pool already closed */
  }
}
