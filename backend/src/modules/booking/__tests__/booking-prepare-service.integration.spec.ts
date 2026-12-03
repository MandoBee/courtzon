// ============================================================================
// B38-F1-05 - REAL MySQL service-level verification (GATED, NOT RUN).
//
// Purpose: exercise the REAL `BookingService.prepareGatewayBooking` against the
// approved local test MySQL target (127.0.0.1:3307 / courtzon_v3) to close the
// remaining service-level evidence gap left after F1-06.
//
// What is REAL:
//   - BookingService.prepareGatewayBooking (operation ref, window guard,
//     availability, Redis-lock call, reservation transaction, commit ordering,
//     provider call and outcome handling);
//   - PaymentService (reserveGatewayOperation / executeReservedGatewayOperation);
//   - Booking + payment repositories;
//   - withTransaction (caller-owned MySQL transaction);
//   - MySQL/InnoDB (locks, current reads, unique idempotency key).
//
// What is DOUBLED (only the approved external boundaries):
//   - the payment gateway factory (no Paymob module is ever evaluated);
//   - the Redis client (in-memory map, no socket, no TTL residue);
//   - the Redis lock (deterministic acquire/release, no socket);
//   - the event bus (no outbox writes, no queue/worker infrastructure).
//
// SAFETY: this suite is skipped unless COURTZON_F105_SERVICE_GATE=1. Without the
// gate it opens no connection and performs no write. The eventual execution is
// a separate, explicitly authorized step.
//
// FUTURE EXECUTION (requires separate explicit owner authorization):
//   cd backend
//   $env:COURTZON_F105_SERVICE_GATE = '1'
//   $env:COURTZON_F105_DB_HOST = '<loopback host>'
//   $env:COURTZON_F105_DB_PORT = '<port>'
//   $env:COURTZON_F105_DB_USER = '<user>'
//   $env:COURTZON_F105_DB_PASSWORD = '<password>'   # never committed
//   $env:COURTZON_F105_DB_NAME = '<test database>'
//   $env:COURTZON_F105_DB_CONFIRM = '<same test database>'
//   $env:COURTZON_F105_ALLOW_SHARED_DB = '1'        # only for courtzon_v3, owner authorized
//   $env:COURTZON_F105_RESOURCE_ID = '<existing active resource id>'
//   $env:COURTZON_F105_USER_ID = '<existing non-deleted user id>'
//   npx vitest run --config vitest.f1-05-service.config.ts
// ============================================================================

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import type { Connection } from 'mysql2/promise';

// ---------------------------------------------------------------------------
// Approved external-boundary doubles. `vi.hoisted` runs before imports, so the
// `vi.mock` factories below can safely reference `doubles`.
// ---------------------------------------------------------------------------

const doubles = vi.hoisted(() => {
  type ChargeMode = 'success' | 'throw' | 'definitive-failure';

  const redisData = new Map<string, string>();
  const redis: any = {
    status: 'ready',
    get: async (key: string) => redisData.get(key) ?? null,
    set: async (key: string, value: string, ...args: unknown[]) => {
      const nx = args.some((arg) => String(arg).toUpperCase() === 'NX');
      if (nx && redisData.has(key)) return null;
      redisData.set(key, String(value));
      return 'OK';
    },
    del: async (key: string) => (redisData.delete(key) ? 1 : 0),
    mget: async (...keys: string[]) => keys.map((key) => redisData.get(key) ?? null),
    exists: async (key: string) => (redisData.has(key) ? 1 : 0),
    expire: async () => 1,
    ttl: async () => -1,
    incr: async (key: string) => {
      const next = Number(redisData.get(key) ?? '0') + 1;
      redisData.set(key, String(next));
      return next;
    },
    keys: async () => [...redisData.keys()],
    ping: async () => 'PONG',
    publish: async () => 0,
    quit: async () => 'OK',
    disconnect: () => undefined,
  };

  const state: {
    mode: ChargeMode;
    chargeCalls: any[];
    onCharge: null | ((request: any) => Promise<void>);
    throwMessage: string;
    failureMessage: string;
    gatewaySeq: number;
  } = {
    mode: 'success',
    chargeCalls: [],
    onCharge: null,
    throwMessage: 'F1-05 simulated provider timeout',
    failureMessage: 'F1-05 simulated definitive decline',
    gatewaySeq: 0,
  };

  const gateway: any = {
    provider: 'f1-05-fake',
    async charge(request: any) {
      state.chargeCalls.push(request);
      // Post-commit observation hook (see S2): the reservation already exists
      // and is visible from an independent connection when this runs.
      if (state.onCharge) await state.onCharge(request);
      if (state.mode === 'throw') {
        throw new Error(state.throwMessage);
      }
      if (state.mode === 'definitive-failure') {
        return {
          success: false,
          outcome: 'failed',
          status: 'failed',
          transactionId: '',
          errorMessage: state.failureMessage,
          rawResponse: { providerCode: 'DECLINED' },
        };
      }
      state.gatewaySeq += 1;
      const seq = state.gatewaySeq;
      return {
        success: true,
        outcome: 'success',
        status: 'pending',
        transactionId: `f1-05-txn-${seq}`,
        gatewayReference: `f1-05-ref-${seq}`,
        clientSecret: `f1-05-secret-${seq}`,
        intentionId: `f1-05-intention-${seq}`,
        rawResponse: { ok: true },
      };
    },
    async refund() {
      return { success: false, refundId: '', status: 'failed', errorMessage: 'unused' };
    },
    async getRefundState() {
      return { outcome: 'unknown', reason: 'unused' };
    },
    async verifyWebhook() {
      return false;
    },
    async getTransactionStatus() {
      return { success: false, status: 'failed', transactionId: '' };
    },
  };

  return { redisData, redis, state, gateway };
});

vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: doubles.gateway,
  createPaymentGateway: () => doubles.gateway,
}));

vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => doubles.redis,
  closeRedisClient: async () => undefined,
}));

vi.mock('../infrastructure/redis/redis-lock.js', () => ({
  redisLock: {
    acquireAllForPrepare: async () => true,
    acquireAll: async () => true,
    releaseAll: async () => undefined,
    acquire: async () => true,
    release: async () => undefined,
  },
  createLockOwner: (scope: string) => `f1-05-owner:${scope}`,
  RedisLock: class {
    async acquireAllForPrepare() {
      return true;
    }
    async acquireAll() {
      return true;
    }
    async releaseAll() {
      return undefined;
    }
  },
}));

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => {
  const noop = async () => undefined;
  return {
    eventBusV2: {
      emit: noop,
      emitBatch: noop,
      emitMany: noop,
      publish: noop,
      subscribe: () => undefined,
      unsubscribe: () => undefined,
      start: noop,
      stop: noop,
      initialize: noop,
    },
    handleOutboxRetry: noop,
    handleOutboxRetryDlqSweep: noop,
    OUTBOX_RETRY_JOB: 'outbox-retry',
  };
});

const GATE = process.env.COURTZON_F105_SERVICE_GATE === '1';
const suite = GATE ? describe : describe.skip;

// ---------------------------------------------------------------------------
// Target + fixture configuration (validated only when the suite actually runs).
// ---------------------------------------------------------------------------

interface Target {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

class BlockedError extends Error {
  constructor(reason: string) {
    super(`[F1-05] BLOCKED: ${reason}`);
    this.name = 'BlockedError';
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BlockedError(`missing required environment variable ${name}`);
  }
  return value.trim();
}

function positiveIntEnv(name: string, label: string): number {
  const value = Number(requiredEnv(name));
  if (!Number.isInteger(value) || value <= 0) {
    throw new BlockedError(`${name} must be a positive integer (${label})`);
  }
  return value;
}

function readTargetOrThrow(): Target {
  if (process.env.COURTZON_F105_SERVICE_GATE !== '1') {
    throw new BlockedError('explicit gate COURTZON_F105_SERVICE_GATE=1 is required');
  }
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new BlockedError('refusing to run with NODE_ENV=production');
  }

  const host = requiredEnv('COURTZON_F105_DB_HOST');
  const port = Number(requiredEnv('COURTZON_F105_DB_PORT'));
  const user = requiredEnv('COURTZON_F105_DB_USER');
  const password = process.env.COURTZON_F105_DB_PASSWORD ?? '';
  const database = requiredEnv('COURTZON_F105_DB_NAME');
  const confirm = requiredEnv('COURTZON_F105_DB_CONFIRM');

  if (confirm !== database) {
    throw new BlockedError('COURTZON_F105_DB_CONFIRM must exactly match COURTZON_F105_DB_NAME');
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new BlockedError(`refusing non-loopback host "${host}"; this probe must never reach Live`);
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new BlockedError('invalid COURTZON_F105_DB_PORT');
  }
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new BlockedError('database name must match /^[A-Za-z0-9_]+$/');
  }
  if (database.toLowerCase() === 'courtzon_v3' && process.env.COURTZON_F105_ALLOW_SHARED_DB !== '1') {
    throw new BlockedError(
      'refusing the shared/live-named database courtzon_v3 without COURTZON_F105_ALLOW_SHARED_DB=1 '
      + '(requires separate explicit owner authorization)',
    );
  }

  return { host, port, user, password, database };
}

// ---------------------------------------------------------------------------
// Deterministic, non-reversible run identity.
// ---------------------------------------------------------------------------

const RUN_ID = randomUUID().replace(/-/g, '');
const RUN_NAMESPACE = createHash('sha256').update(`f1-05-service:run-namespace:${RUN_ID}`).digest('hex');
const RUN_FINGERPRINT = createHash('sha256').update(RUN_ID).digest('hex').slice(0, 10);

/**
 * Client idempotency keys are derived from the per-run namespace only. They are
 * 32 hex chars, so the composed reservation key (`bp_` + key = 35) stays inside
 * `payment_transactions.idempotency_key` varchar(64). Raw RUN_ID is never
 * persisted.
 *
 * `CLIENT_KEYS` are what the service receives as `input.idempotencyKey`;
 * `KEYS` are the PERSISTED reservation keys (`reservationKey = 'bp_' + clientKey`,
 * booking.service.ts:744), which is also the key passed to the provider and the
 * key that owns the row. All row lookups use `KEYS`.
 */
function keyFor(label: string): string {
  return createHash('sha256').update(`f1-05-service:key:${RUN_NAMESPACE}:${label}`).digest('hex').slice(0, 32);
}

const CLIENT_KEYS = {
  s1a: keyFor('s1a'),
  s1b: keyFor('s1b'),
  s2: keyFor('s2'),
  s3: keyFor('s3'),
  s3retry: keyFor('s3retry'),
  s4fail: keyFor('s4fail'),
  s4retry: keyFor('s4retry'),
} as const;

const KEYS = {
  s1a: `bp_${CLIENT_KEYS.s1a}`,
  s1b: `bp_${CLIENT_KEYS.s1b}`,
  s2: `bp_${CLIENT_KEYS.s2}`,
  s3: `bp_${CLIENT_KEYS.s3}`,
  s3retry: `bp_${CLIENT_KEYS.s3retry}`,
  s4fail: `bp_${CLIENT_KEYS.s4fail}`,
  s4retry: `bp_${CLIENT_KEYS.s4retry}`,
} as const;

type ScenarioKey = keyof typeof CLIENT_KEYS;

/** Scenario -> distinct aligned slot (so scenario operation identities differ). */
const SLOT_INDEX: Record<ScenarioKey, number> = {
  s1a: 0,
  s1b: 0,
  s2: 1,
  s3: 2,
  s3retry: 2,
  s4fail: 3,
  s4retry: 3,
};

const PLANNED: Array<{ label: ScenarioKey; op: 's1' | 's2' | 's3' | 's4' }> = [
  { label: 's1a', op: 's1' },
  { label: 's1b', op: 's1' },
  { label: 's2', op: 's2' },
  { label: 's3', op: 's3' },
  { label: 's3retry', op: 's3' },
  { label: 's4fail', op: 's4' },
  { label: 's4retry', op: 's4' },
];

// ---------------------------------------------------------------------------
// Test state
// ---------------------------------------------------------------------------

interface Slot {
  start: string;
  end: string;
}

interface Fixture {
  branchId: number;
  organisationId: number;
  timezone: string | null;
  hourlyPrice: number;
  slotDuration: number;
  openingTime: string | null;
  closingTime: string | null;
}

interface OwnedRow {
  id: number;
  key: string;
  opRef: number;
}

interface Observation {
  key: string;
  opRef: number;
  rowVisible: boolean;
  paymentStatus: string | null;
  gatewayReference: string | null;
  referenceType: string | null;
  referenceId: number | null;
  idempotencyKey: string | null;
  userId: number | null;
  resourceLockFree: boolean;
  lockError: string | null;
  error: string | null;
}

let target: Target;
let resourceId: number;
let userId: number;
let branchId: number;
let fixture: Fixture;
let bookingDate: string;
let clockIso: string;
let slots: Slot[] = [];
let opRefs: { s1: number; s2: number; s3: number; s4: number };

let mysql: typeof import('mysql2/promise');
let control: Connection | undefined;
let observeConn: Connection | undefined;
let bookingService!: (typeof import('../application/booking.service.js'))['bookingService'];
let TimeEngine!: (typeof import('../../time/index.js'))['TimeEngine'];
let FakeClock!: (typeof import('../../time/index.js'))['FakeClock'];
let closePool!: (typeof import('../../../database/mysql.js'))['closePool'];
let fetchSpy: any = null;
let fingerprintBefore: string | null = null;

/** Confirmed ownership: the ONLY set eligible for deletion. */
const ownedRows = new Map<number, OwnedRow>();
/** Post-commit candidates awaiting exact verification/promotion. */
const pendingRows = new Map<number, OwnedRow>();

const observations = new Map<string, Observation>();

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function toMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function hhmm(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function operationRefFor(date: string, slot: Slot): number {
  // Exact mirror of BookingService.computePrepareOperationRef (booking.service.ts:970-980).
  const material = [userId, resourceId, date, slot.start, slot.end].join('|');
  const hex = createHash('sha256').update(material).digest('hex').slice(0, 13);
  return parseInt(hex, 16);
}

function buildInput(label: ScenarioKey): any {
  const slot = slots[SLOT_INDEX[label]] as Slot;
  return {
    branchId,
    resourceId,
    bookingType: 'private_match',
    bookingDate,
    startTime: slot.start,
    endTime: slot.end,
    paymentMethod: 'card',
    returnUrl: 'http://127.0.0.1/f1-05-service-return',
    idempotencyKey: CLIENT_KEYS[label],
    matchmaking: undefined,
  };
}

function callBooking(label: ScenarioKey): Promise<any> {
  return bookingService.prepareGatewayBooking(buildInput(label), userId);
}

function chargeCountFor(opRef: number): number {
  return doubles.state.chargeCalls.filter((request) => Number(request?.referenceId) === opRef).length;
}

async function connect(): Promise<Connection> {
  return mysql.createConnection({
    host: target.host,
    port: target.port,
    user: target.user,
    password: target.password,
    database: target.database,
    charset: 'utf8mb4',
    timezone: '+00:00',
  });
}

// ---------------------------------------------------------------------------
// Read-only fixture validation (fail-closed -> BLOCKED, never a product FAIL).
// ---------------------------------------------------------------------------

async function readFixture(): Promise<Fixture> {
  if (!control) throw new BlockedError('control connection is unavailable');

  const [rows] = await control.query<any[]>(
    `SELECT r.id, r.branch_id, r.hourly_price, r.slot_duration, r.opening_time, r.closing_time,
            r.is_active, r.deleted_at, rt.default_slot_duration,
            b.organisation_id, b.timezone, b.opening_time AS branch_opening, b.closing_time AS branch_closing
       FROM resources r
       JOIN resource_types rt ON rt.id = r.resource_type_id
       JOIN branches b ON b.id = r.branch_id
      WHERE r.id = ?`,
    [resourceId],
  );
  if (!rows.length) {
    throw new BlockedError(`resource id=${resourceId} not found (or resource_type/branch join is incomplete)`);
  }
  const row = rows[0];

  if (Number(row.is_active) !== 1 || row.deleted_at != null) {
    throw new BlockedError(`resource id=${resourceId} is not active/non-deleted`);
  }
  const hourlyPrice = Number(row.hourly_price ?? 0);
  if (!Number.isFinite(hourlyPrice) || hourlyPrice <= 0) {
    throw new BlockedError(`resource id=${resourceId} must have hourly_price > 0`);
  }
  const organisationId = Number(row.organisation_id);
  if (!Number.isInteger(organisationId) || organisationId <= 0) {
    throw new BlockedError(`resource id=${resourceId} branch has no valid organisation_id`);
  }

  const rawSlotDuration = Number(row.slot_duration ?? 0);
  const typeSlotDuration = Number(row.default_slot_duration ?? 0);
  const slotDuration = rawSlotDuration > 0 ? rawSlotDuration : typeSlotDuration > 0 ? typeSlotDuration : 60;
  if (!Number.isInteger(slotDuration) || slotDuration < 15 || slotDuration > 480) {
    throw new BlockedError(`resource id=${resourceId} has an unusable slot duration (${slotDuration})`);
  }

  // The prepare path resolves the booking window and UTC instants through the
  // branch timezone (falling back to Africa/Cairo). An invalid IANA name would
  // turn every scenario into a misleading product failure, so validate it here.
  const timezone = row.timezone == null ? 'Africa/Cairo' : String(row.timezone);
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    throw new BlockedError(`branch id=${row.branch_id} has an invalid IANA timezone "${timezone}"`);
  }

  return {
    branchId: Number(row.branch_id),
    organisationId,
    timezone,
    hourlyPrice,
    slotDuration,
    openingTime: row.opening_time ?? row.branch_opening ?? null,
    closingTime: row.closing_time ?? row.branch_closing ?? null,
  };
}

async function assertUserFixture(): Promise<void> {
  if (!control) throw new BlockedError('control connection is unavailable');
  const [rows] = await control.query<any[]>(
    'SELECT id, account_status, deleted_at FROM users WHERE id = ?',
    [userId],
  );
  if (!rows.length) throw new BlockedError(`user id=${userId} not found`);
  const row = rows[0];
  if (row.deleted_at != null || String(row.account_status) === 'deleted') {
    throw new BlockedError(`user id=${userId} is deleted`);
  }
}

function buildSlots(source: Fixture): Slot[] {
  // The prepare path does not enforce resource operating hours, but keeping the
  // probe inside a conservative daytime window avoids DST midnight transitions
  // (a "00:00" local start can be a gap in some IANA zones) and any overnight
  // special-casing the service applies to cross-midnight ranges.
  const opening = Math.max(toMinutes(source.openingTime) ?? 8 * 60, 8 * 60);
  const closing = Math.min(toMinutes(source.closingTime) ?? 22 * 60, 20 * 60);
  if (closing <= opening) {
    throw new BlockedError(
      `resource id=${resourceId} opening/closing hours do not expose the 08:00-20:00 probe window`,
    );
  }

  const candidates: number[] = [];
  for (let start = opening; start + source.slotDuration <= closing; start += source.slotDuration) {
    candidates.push(start);
  }
  if (candidates.length < 4) {
    throw new BlockedError(
      `resource id=${resourceId} exposes ${candidates.length} aligned slot(s); 4 are required for S1-S4`,
    );
  }

  return candidates.slice(0, 4).map((start) => ({
    start: hhmm(start),
    end: hhmm(start + source.slotDuration),
  }));
}

// ---------------------------------------------------------------------------
// Ownership: stage post-commit, promote only after exact verification.
// ---------------------------------------------------------------------------

function tupleProblems(row: any, expected: OwnedRow): string[] {
  const problems: string[] = [];
  if (String(row?.reference_type) !== 'booking_prepare') problems.push('reference_type');
  if (Number(row?.user_id) !== userId) problems.push('user_id');
  if (Number(row?.reference_id) !== expected.opRef) problems.push('reference_id');
  if (String(row?.idempotency_key) !== expected.key) problems.push('idempotency_key');
  return problems;
}

async function rowByKey(key: string): Promise<any | null> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');
  const [rows] = await control.query<any[]>(
    `SELECT id, reference_type, user_id, reference_id, idempotency_key, payment_status, gateway_reference
       FROM payment_transactions
      WHERE idempotency_key = ?
      LIMIT 2`,
    [key],
  );
  if (rows.length > 1) {
    throw new Error('[F1-05] duplicate payment_transactions.idempotency_key rows for a planned test key');
  }
  return rows[0] ?? null;
}

/**
 * Stage a candidate at the first observable post-commit point.
 *
 * `prepareGatewayBooking` commits its reservation inside `withTransaction`
 * (booking.service.ts:769-778) and only then calls the provider
 * (booking.service.ts:820-822). There is no pre-commit hook exposed by the
 * service, so staging happens inside the provider call: the row is already
 * committed and visible on an independent connection, and a rolled-back insert
 * can never be staged (it is absent).
 */
async function stageRow(key: string, opRef: number): Promise<void> {
  const row = await rowByKey(key);
  if (!row) return;
  const candidate: OwnedRow = { id: Number(row.id), key, opRef };
  const problems = tupleProblems(row, candidate);
  if (problems.length) {
    throw new Error(`[F1-05] ownership mismatch for key ${key}: ${problems.join(', ')}`);
  }
  pendingRows.set(candidate.id, candidate);
}

async function observeCharge(request: any): Promise<void> {
  const key = String(request?.idempotencyKey ?? '');
  const opRef = Number(request?.referenceId);
  const observation: Observation = {
    key,
    opRef,
    rowVisible: false,
    paymentStatus: null,
    gatewayReference: null,
    referenceType: null,
    referenceId: null,
    idempotencyKey: null,
    userId: null,
    resourceLockFree: false,
    lockError: null,
    error: null,
  };

  try {
    await stageRow(key, opRef);

    if (!observeConn) throw new Error('observation connection is unavailable');
    const [rows] = await observeConn.query<any[]>(
      `SELECT id, payment_status, gateway_reference, reference_type, reference_id, idempotency_key, user_id
         FROM payment_transactions
        WHERE idempotency_key = ?`,
      [key],
    );
    const row = rows[0];
    if (row) {
      observation.rowVisible = true;
      observation.paymentStatus = row.payment_status == null ? null : String(row.payment_status);
      observation.gatewayReference = row.gateway_reference == null ? null : String(row.gateway_reference);
      observation.referenceType = row.reference_type == null ? null : String(row.reference_type);
      observation.referenceId = row.reference_id == null ? null : Number(row.reference_id);
      observation.idempotencyKey = row.idempotency_key == null ? null : String(row.idempotency_key);
      observation.userId = row.user_id == null ? null : Number(row.user_id);
    }

    // No transaction may still hold the resource row lock while the provider is
    // being called. A successful NOWAIT proves the reservation transaction (and
    // the checkSlotAvailability statement lock) have already released it.
    try {
      const [lockRows] = await observeConn.query<any[]>(
        'SELECT id FROM resources WHERE id = ? FOR UPDATE NOWAIT',
        [resourceId],
      );
      observation.resourceLockFree = (lockRows as any[]).length === 1;
    } catch (lockErr) {
      observation.resourceLockFree = false;
      observation.lockError = messageOf(lockErr);
    }
  } catch (err) {
    observation.error = messageOf(err);
  }

  observations.set(key, observation);
}

// ---------------------------------------------------------------------------
// Cleanup helpers (fail-closed; exact run keys only, never historical rows).
// ---------------------------------------------------------------------------

async function reconcileOwnership(): Promise<void> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');

  // 1. Exact planned keys cover rows whose provider call was never observed.
  for (const planned of PLANNED) {
    const opRef = opRefs[planned.op];
    const row = await rowByKey(KEYS[planned.label]);
    if (!row) continue;
    const candidate: OwnedRow = { id: Number(row.id), key: KEYS[planned.label], opRef };
    const problems = tupleProblems(row, candidate);
    if (problems.length) {
      throw new Error(
        `[F1-05] reconcile failed for key ${candidate.key}: ${problems.join(', ')}; refusing to delete anything`,
      );
    }
    pendingRows.set(candidate.id, candidate);
  }

  // 2. Promote staged candidates only after an exact primary-key re-read.
  for (const candidate of [...pendingRows.values()]) {
    const [rows] = await control.query<any[]>(
      `SELECT id, reference_type, user_id, reference_id, idempotency_key
         FROM payment_transactions
        WHERE id = ?`,
      [candidate.id],
    );
    const row = rows[0];
    if (!row) {
      pendingRows.delete(candidate.id);
      continue;
    }
    const problems = tupleProblems(row, candidate);
    if (problems.length) {
      throw new Error(
        `[F1-05] pending id=${candidate.id} verified with mismatches (${problems.join(', ')}); refusing to delete`,
      );
    }
    ownedRows.set(candidate.id, candidate);
    pendingRows.delete(candidate.id);
  }
}

async function deleteVerifiedRows(): Promise<number> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');
  const owned = [...ownedRows.values()];
  if (owned.length === 0) return 0;

  const ids = owned.map((row) => row.id);
  const refs = [...new Set(owned.map((row) => row.opRef))];
  const plannedKeys = owned.map((row) => row.key);

  const [result] = await control.query<any>(
    `DELETE FROM payment_transactions
      WHERE id IN (?)
        AND reference_type = 'booking_prepare'
        AND user_id = ?
        AND reference_id IN (?)
        AND idempotency_key IN (?)`,
    [ids, userId, refs, plannedKeys],
  );
  const affected = Number(result?.affectedRows ?? 0);
  if (affected !== owned.length) {
    throw new Error(
      `[F1-05] cleanup deleted ${affected} row(s) but owned exactly ${owned.length}; manual review required`,
    );
  }

  const [remaining] = await control.query<any[]>(
    'SELECT id FROM payment_transactions WHERE id IN (?)',
    [ids],
  );
  if ((remaining as any[]).length > 0) {
    throw new Error(`[F1-05] cleanup verification failed: ${(remaining as any[]).length} owned row(s) remain`);
  }

  return affected;
}

async function residualRowCount(): Promise<number> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');
  const [rows] = await control.query<any[]>(
    `SELECT COUNT(*) AS c
       FROM payment_transactions
      WHERE idempotency_key IN (?)`,
    [Object.values(KEYS)],
  );
  return Number(rows[0]?.c ?? 0);
}

async function bookingPrepareFingerprint(): Promise<string> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');
  const [rows] = await control.query<any[]>(
    `SELECT COUNT(*) AS c,
            COALESCE(MIN(id), 0) AS min_id,
            COALESCE(MAX(id), 0) AS max_id,
            COALESCE(SUM(CRC32(CONCAT_WS('|',
              id,
              COALESCE(idempotency_key, ''),
              COALESCE(user_id, 0),
              COALESCE(reference_id, 0),
              COALESCE(payment_status, '')
            ))), 0) AS checksum
       FROM payment_transactions
      WHERE reference_type = 'booking_prepare'`,
  );
  const row = rows[0] ?? {};
  return `${row.c}:${row.min_id}:${row.max_id}:${row.checksum}`;
}

async function openTransactionCount(): Promise<number | 'UNVERIFIABLE'> {
  if (!control) throw new Error('[F1-05] control connection is unavailable');
  try {
    const [rows] = await control.query<any[]>('SELECT COUNT(*) AS c FROM information_schema.INNODB_TRX');
    return Number(rows[0]?.c ?? 0);
  } catch (err) {
    // Privilege-limited environments cannot read INNODB_TRX. Report honestly
    // (limitation) rather than pretending the check passed.
    console.warn(`[F1-05] INNODB_TRX verification skipped: ${messageOf(err)}`);
    return 'UNVERIFIABLE';
  }
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

suite('B38-F1-05 - real MySQL service-level booking-prepare verification', () => {
  beforeAll(async () => {
    target = readTargetOrThrow();
    resourceId = positiveIntEnv('COURTZON_F105_RESOURCE_ID', 'resource');
    userId = positiveIntEnv('COURTZON_F105_USER_ID', 'user');

    // Point the application env at the SAME explicitly-provided target. No file
    // is read and no default target is assumed. Redis values are placeholders:
    // the Redis client module is mocked, so no socket is opened.
    process.env.NODE_ENV = 'test';
    process.env.PORT = process.env.PORT || '3000';
    process.env.DB_HOST = target.host;
    process.env.DB_PORT = String(target.port);
    process.env.DB_USER = target.user;
    process.env.DB_PASSWORD = target.password;
    process.env.DB_NAME = target.database;
    process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
    process.env.REDIS_PORT = process.env.REDIS_PORT || '6379';
    process.env.REDIS_DB = process.env.REDIS_DB || '0';

    mysql = await import('mysql2/promise');
    ({ bookingService } = await import('../application/booking.service.js'));
    ({ TimeEngine, FakeClock } = await import('../../time/index.js'));
    ({ closePool } = await import('../../../database/mysql.js'));

    control = await connect();
    observeConn = await connect();

    const [versionRows] = await control.query<any[]>('SELECT VERSION() AS version');
    const version = String(versionRows[0]?.version ?? '');
    if (!/^8\./.test(version)) {
      throw new BlockedError(
        `MySQL 8.0+ is required for SELECT ... FOR UPDATE NOWAIT (found "${version}")`,
      );
    }

    fixture = await readFixture();
    branchId = fixture.branchId;
    await assertUserFixture();
    slots = buildSlots(fixture);

    // Random day in 2032: far from real bookings, unique per run, and always
    // inside the 7-day player window relative to the frozen clock (bookingDate
    // is clockDate + 1, so it is "today" or "tomorrow" in any branch timezone).
    const dayOffset = parseInt(RUN_NAMESPACE.slice(0, 8), 16) % 300;
    clockIso = new Date(Date.UTC(2032, 0, 1, 12, 0, 0) + dayOffset * 86_400_000).toISOString();
    bookingDate = new Date(new Date(clockIso).getTime() + 86_400_000).toISOString().slice(0, 10);

    opRefs = {
      s1: operationRefFor(bookingDate, slots[0] as Slot),
      s2: operationRefFor(bookingDate, slots[1] as Slot),
      s3: operationRefFor(bookingDate, slots[2] as Slot),
      s4: operationRefFor(bookingDate, slots[3] as Slot),
    };

    // Collision preflight: no planned key and no planned operation may already
    // exist. Anything found is historical/foreign and is NEVER deleted.
    const [existingKeys] = await control.query<any[]>(
      'SELECT id, idempotency_key FROM payment_transactions WHERE idempotency_key IN (?)',
      [Object.values(KEYS)],
    );
    if ((existingKeys as any[]).length > 0) {
      throw new BlockedError('a planned idempotency key already exists in payment_transactions');
    }
    const opRefValues = Object.values(opRefs);
    const [existingOps] = await control.query<any[]>(
      `SELECT id, reference_id FROM payment_transactions
        WHERE reference_type = 'booking_prepare' AND reference_id IN (?)`,
      [opRefValues],
    );
    if ((existingOps as any[]).length > 0) {
      throw new BlockedError('a planned operation reference already exists in payment_transactions');
    }

    fingerprintBefore = await bookingPrepareFingerprint();

    TimeEngine.setClock(new FakeClock(clockIso));

    if (typeof globalThis.fetch === 'function') {
      fetchSpy = vi.spyOn(globalThis, 'fetch');
    }

    doubles.state.onCharge = observeCharge;

    const [isoRows] = await control.query<any[]>('SELECT @@transaction_isolation AS iso');
    console.log(
      `[F1-05] target=${target.host}:${target.port}/${target.database} mysql=${version} `
      + `isolation=${String(isoRows[0]?.iso ?? 'unknown')} bookingDate=${bookingDate} `
      + `slots=${slots.map((slot) => `${slot.start}-${slot.end}`).join(',')} runFingerprint=${RUN_FINGERPRINT}`,
    );
  }, 60_000);

  afterAll(async () => {
    let cleanupFailure: unknown = null;
    try {
      if (TimeEngine) TimeEngine.resetClock();

      if (control) {
        await reconcileOwnership();
        const removed = await deleteVerifiedRows();
        if (removed > 0) {
          console.log(`[F1-05] cleanup: removed ${removed} ownership-verified test row(s).`);
        }

        const residual = await residualRowCount();
        if (residual !== 0) {
          throw new Error(`[F1-05] residual test rows remain after cleanup: ${residual}`);
        }

        if (fingerprintBefore != null) {
          const after = await bookingPrepareFingerprint();
          if (after !== fingerprintBefore) {
            throw new Error(
              `[F1-05] pre-existing booking_prepare fingerprint changed `
              + `(before=${fingerprintBefore} after=${after})`,
            );
          }
        }

        const openTx = await openTransactionCount();
        if (openTx === 'UNVERIFIABLE') {
          console.warn('[F1-05] WARNING: open InnoDB transaction count could not be verified (privilege).');
        } else if (openTx !== 0) {
          throw new Error(`[F1-05] ${openTx} InnoDB transaction(s) still open after cleanup`);
        }
      }
    } catch (err) {
      cleanupFailure = err;
      console.error('[F1-05] cleanup failed:', messageOf(err));
    } finally {
      if (observeConn) await observeConn.end().catch(() => undefined);
      if (control) await control.end().catch(() => undefined);
      if (closePool) await closePool().catch(() => undefined);
      if (fetchSpy) fetchSpy.mockRestore();
    }
    if (cleanupFailure) throw cleanupFailure;
  }, 60_000);

  // -------------------------------------------------------------------------
  // S1 - concurrent DIFFERENT-key attempts for the same operation
  // -------------------------------------------------------------------------
  it('S1: parallel different-key attempts create exactly one reservation and call the provider once', async () => {
    doubles.state.mode = 'success';

    const before = chargeCountFor(opRefs.s1);
    const settled = await Promise.allSettled([callBooking('s1a'), callBooking('s1b')]);

    const fulfilled = settled.filter((entry) => entry.status === 'fulfilled') as PromiseFulfilledResult<any>[];
    const rejected = settled.filter((entry) => entry.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const blockedError: any = (rejected[0] as PromiseRejectedResult).reason;
    expect(blockedError?.code).toBe('PAYMENT_LOCKED');

    const [rows] = await control!.query<any[]>(
      `SELECT id, idempotency_key, payment_status, gateway_reference
         FROM payment_transactions
        WHERE reference_type = 'booking_prepare' AND reference_id = ?
        ORDER BY id`,
      [opRefs.s1],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].id)).toBe(Number(fulfilled[0]!.value.paymentId));
    expect([KEYS.s1a, KEYS.s1b]).toContain(String(rows[0].idempotency_key));
    expect(String(rows[0].payment_status)).toBe('pending');
    expect(chargeCountFor(opRefs.s1)).toBe(before + 1);
  }, 60_000);

  // -------------------------------------------------------------------------
  // S2 - commit precedes the provider; no lock is held during provider I/O
  // -------------------------------------------------------------------------
  it('S2: reservation is committed and unlocked when charge() runs; status matches production order', async () => {
    doubles.state.mode = 'success';

    const before = chargeCountFor(opRefs.s2);
    const result = await callBooking('s2');

    expect(typeof result.prepareId).toBe('string');
    expect(result.prepareId.length).toBeGreaterThan(0);
    expect(Number(result.paymentId)).toBeGreaterThan(0);
    expect(chargeCountFor(opRefs.s2)).toBe(before + 1);

    const observation = observations.get(KEYS.s2);
    expect(observation).toBeTruthy();
    expect(observation!.error).toBeNull();
    expect(observation!.rowVisible).toBe(true);
    expect(observation!.referenceType).toBe('booking_prepare');
    expect(observation!.referenceId).toBe(opRefs.s2);
    expect(observation!.idempotencyKey).toBe(KEYS.s2);
    expect(observation!.userId).toBe(userId);
    expect(observation!.lockError).toBeNull();
    expect(observation!.resourceLockFree).toBe(true);

    // CORRECTED S2 ASSERTION (verified against the real source order):
    //   payment.service.ts:395  -> `paymentGateway.charge(...)` runs FIRST
    //   payment.service.ts:484  -> `markGatewayInitiated(...)` runs AFTER it
    // Therefore the row observed inside charge() is still the reservation's
    // initial state: payment_status='created', gateway_reference=NULL.
    // The post-call row is the one transitioned to 'pending' by the service.
    expect(observation!.paymentStatus).toBe('created');
    expect(observation!.gatewayReference).toBeNull();

    const row = await rowByKey(KEYS.s2);
    expect(row).not.toBeNull();
    expect(String(row!.payment_status)).toBe('pending');
    expect(String(row!.gateway_reference)).toMatch(/^f1-05-ref-/);
  }, 60_000);

  // -------------------------------------------------------------------------
  // S3 - unknown provider outcome keeps the reservation blocking
  // -------------------------------------------------------------------------
  it('S3: a provider throw is marked processing and blocks a different-key retry without a second charge', async () => {
    const before = chargeCountFor(opRefs.s3);

    doubles.state.mode = 'throw';
    let thrown: any = null;
    try {
      await callBooking('s3');
    } catch (err) {
      thrown = err;
    } finally {
      doubles.state.mode = 'success';
    }

    expect(thrown).not.toBeNull();
    expect(messageOf(thrown)).toContain(doubles.state.throwMessage);

    const row = await rowByKey(KEYS.s3);
    expect(row).not.toBeNull();
    expect(String(row!.payment_status)).toBe('processing');
    expect(row!.gateway_reference).toBeNull();
    expect(chargeCountFor(opRefs.s3)).toBe(before + 1);

    let retryError: any = null;
    try {
      await callBooking('s3retry');
    } catch (err) {
      retryError = err;
    }

    expect(retryError?.code).toBe('PAYMENT_LOCKED');
    expect(chargeCountFor(opRefs.s3)).toBe(before + 1);

    const [rows] = await control!.query<any[]>(
      `SELECT id, idempotency_key, payment_status
         FROM payment_transactions
        WHERE reference_type = 'booking_prepare' AND reference_id = ?
        ORDER BY id`,
      [opRefs.s3],
    );
    expect(rows).toHaveLength(1);
    expect(String(rows[0].idempotency_key)).toBe(KEYS.s3);
  }, 60_000);

  // -------------------------------------------------------------------------
  // S4 - definitive provider rejection is terminal and allows a new key
  // -------------------------------------------------------------------------
  it('S4: a definitive rejection persists failed with no provider reference and permits a new-key retry', async () => {
    const before = chargeCountFor(opRefs.s4);

    doubles.state.mode = 'definitive-failure';
    let rejection: any = null;
    try {
      await callBooking('s4fail');
    } catch (err) {
      rejection = err;
    } finally {
      doubles.state.mode = 'success';
    }

    expect(rejection).not.toBeNull();
    expect(messageOf(rejection)).toContain(doubles.state.failureMessage);

    const failedRow = await rowByKey(KEYS.s4fail);
    expect(failedRow).not.toBeNull();
    expect(String(failedRow!.payment_status)).toBe('failed');
    expect(failedRow!.gateway_reference).toBeNull();

    // The definitive-rejection branch drops the client marker so a fresh attempt
    // with a NEW key is not blocked by a dead operation (booking.service.ts:842).
    expect(doubles.redisData.has(`booking:prepare:key:${CLIENT_KEYS.s4fail}`)).toBe(false);

    const result = await callBooking('s4retry');
    expect(typeof result.prepareId).toBe('string');
    expect(result.prepareId.length).toBeGreaterThan(0);

    const [rows] = await control!.query<any[]>(
      `SELECT id, idempotency_key, payment_status, gateway_reference
         FROM payment_transactions
        WHERE reference_type = 'booking_prepare' AND reference_id = ?
        ORDER BY id`,
      [opRefs.s4],
    );
    expect(rows).toHaveLength(2);
    expect(String(rows[0].idempotency_key)).toBe(KEYS.s4fail);
    expect(String(rows[0].payment_status)).toBe('failed');
    expect(rows[0].gateway_reference).toBeNull();
    expect(String(rows[1].idempotency_key)).toBe(KEYS.s4retry);
    expect(String(rows[1].payment_status)).toBe('pending');
    expect(String(rows[1].gateway_reference)).toMatch(/^f1-05-ref-/);

    expect(chargeCountFor(opRefs.s4)).toBe(before + 2);
  }, 60_000);

  // -------------------------------------------------------------------------
  // Aggregate matrix + provider isolation proof
  // -------------------------------------------------------------------------
  it('S5: persisted rows and provider calls match the approved scenario matrix', async () => {
    const counts: number[] = [];
    for (const opRef of [opRefs.s1, opRefs.s2, opRefs.s3, opRefs.s4]) {
      const [rows] = await control!.query<any[]>(
        `SELECT COUNT(*) AS c
           FROM payment_transactions
          WHERE reference_type = 'booking_prepare' AND reference_id = ?`,
        [opRef],
      );
      counts.push(Number(rows[0]?.c ?? 0));
    }
    expect(counts).toEqual([1, 1, 1, 2]);

    const [allRows] = await control!.query<any[]>(
      'SELECT id FROM payment_transactions WHERE idempotency_key IN (?)',
      [Object.values(KEYS)],
    );
    expect((allRows as any[]).length).toBe(5);

    // 1 (S1) + 1 (S2) + 1 (S3 throw) + 2 (S4 failure + retry) = 5.
    expect(doubles.state.chargeCalls).toHaveLength(5);

    // Defense in depth: the fake gateway is the only provider implementation.
    expect(doubles.gateway.provider).toBe('f1-05-fake');
    const fetchCalls = fetchSpy ? fetchSpy.mock.calls.length : 0;
    expect(fetchCalls).toBe(0);
  }, 60_000);
});
