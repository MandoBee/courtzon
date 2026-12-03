// ============================================================================
// B38-F1-06 — REAL MySQL/InnoDB concurrency verification (GATED, NOT RUN).
//
// Purpose
//   Prove with TWO INDEPENDENT MySQL connections that the F1-05 cross-key
//   booking-prepare guard really serializes competing reservation attempts:
//     * Scenario A: same operation, different idempotency keys
//     * Scenario B: same operation, same key
//     * Scenario C: different operations on the same resource
//     * Scenario D: different resources (no unnecessary cross-resource locking)
//     * Scenario E: rollback leaves no partial reservation
//
// What this exercises (production code, not a re-implementation)
//   bookingDataRepository.lockResourceRow(conn, resourceId)      -> SELECT ... FOR UPDATE
//   paymentRepository.findPrepareAttemptsByOperation(ref, conn)  -> locking guard read
//   paymentRepository.reservePayment(data, conn)                 -> reservation INSERT
//   explicit BEGIN / COMMIT / ROLLBACK on caller-owned connections
// It does NOT call the provider: the only production path that contacts Paymob is
// `executeReservedGatewayOperation`, which is invoked solely when
// `reserved.created === true`. Here we assert on that flag/count instead.
//
// SAFETY / OPT-IN
//   * This file is `*.integration.spec.ts`, so the default `npm test`
//     (vitest.config.ts excludes that glob) never picks it up.
//   * Even if picked up, the suite is skipped unless BOTH:
//       - this dedicated config is used (no setupFiles / no globalSetup):
//           npx vitest run --config vitest.f1-06-concurrency.config.ts
//       - COURTZON_F106_CONCURRENCY_GATE=1 is explicitly set
//   * All app/repository imports are DYNAMIC and only executed when gated, so
//     importing this file without the gate cannot open a socket or read env.
//   * The target is never hard-coded: host/port/user/database must all be
//     supplied explicitly and the database name must be confirmed twice.
//   * Loopback hosts only; `courtzon_v3` is refused unless a second explicit
//     flag (COURTZON_F106_ALLOW_SHARED_DB=1) is set by the owner.
//
// OWNERSHIP / CLEANUP (static-audit remediation)
//   * Every INSERT goes through `paymentRepository.reservePayment`.
//   * The exact primary key and full ownership tuple are staged as a PENDING
//     candidate immediately after a `created === true` reservation result,
//     BEFORE COMMIT. Pending candidates are never deletable.
//   * A candidate is promoted to committed ownership only after COMMIT resolves,
//     or (for an ambiguous COMMIT outcome) only after an exact read-only control-
//     connection lookup proves every ownership field. Any missing/mismatched
//     candidate aborts cleanup with NOTHING deleted.
//   * `created === false` rows are never claimed, and Scenario E's deliberately
//     rolled-back row is never promoted to cleanup ownership.
//   * Before deleting, every tracked id is re-read and compared field-by-field.
//     Any mismatch/missing row aborts cleanup with NOTHING deleted, and the
//     suite fails.
//   * The DELETE matches only those verified ids AND all ownership predicates.
//   * After deletion every owned id is re-checked; leftovers or any cleanup
//     failure fail the suite (no warning-only cleanup).
//   * Forced termination (SIGKILL/OOM/timeout kill) can still leave committed
//     test rows. The next run uses a new run scope and will NOT clean them.
//     Manual cleanup is a separate, explicitly authorized operation (see the
//     recovery note at the bottom of this header). No JavaScript mechanism can
//     guarantee recovery after process termination or OOM.
//
// REQUIRED ENVIRONMENT (future authorized execution only)
//   COURTZON_F106_CONCURRENCY_GATE=1
//   COURTZON_F106_DB_HOST / _PORT / _USER / _PASSWORD / _NAME
//   COURTZON_F106_DB_CONFIRM   (must exactly equal _NAME)
//   COURTZON_F106_RESOURCE_ID / COURTZON_F106_RESOURCE_ID_2  (existing rows)
//   COURTZON_F106_USER_ID      (synthetic user id for the reservation rows)
// Optional:
//   COURTZON_F106_ALLOW_SHARED_DB=1  (only with separate owner authorization)
//
// PREREQUISITES (NOT performed here, NOT authorized by this file)
//   * The existing CourtZon project database with the schema
//     (payment_transactions, resources) and at least two existing resource rows.
//     No database is created; no migration/seed/schema change is performed.
//   * Resource rows are only read and row-locked, never modified.
//
// MANUAL RECOVERY AFTER FORCED TERMINATION (documentation only)
//   Persisted synthetic references and idempotency keys use a non-reversible
//   SHA-256 run-namespace digest; raw RUN_ID is never written to the database.
//   The short fingerprint printed in the startup log
//   ("runFingerprint=<10 hex>") is for safe log identification only. Raw run id
//   and idempotency keys are never printed. Persisted idempotency keys are full
//   64-character lowercase SHA-256 hex digests (fits varchar(64)). Recovery
//   requires a separately authorized read-only investigation (identify
//   candidates by reference_type='booking_prepare', status 'created', NULL
//   gateway_reference, and the 64-hex key shape/time window), followed by
//   owner-approved deletion of only the rows proven to be test rows. Exact
//   post-mortem attribution to one RUN_ID is not possible once the process is
//   gone; this is a documented limitation. This test never scans or deletes
//   rows from previous runs.
// ============================================================================

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import type { Connection } from 'mysql2/promise';

const GATE = process.env.COURTZON_F106_CONCURRENCY_GATE === '1';
const suite = GATE ? describe : describe.skip;

// ---------------------------------------------------------------------------
// Target + fixture configuration (validated only when the suite actually runs).
// ---------------------------------------------------------------------------

interface F106Target {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`[F1-06] Missing required environment variable ${name}. Refusing to run.`);
  }
  return value.trim();
}

function readTargetOrThrow(): F106Target {
  if (process.env.COURTZON_F106_CONCURRENCY_GATE !== '1') {
    throw new Error('[F1-06] Explicit gate COURTZON_F106_CONCURRENCY_GATE=1 is required.');
  }
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('[F1-06] Refusing to run with NODE_ENV=production.');
  }

  const host = required('COURTZON_F106_DB_HOST');
  const port = Number(required('COURTZON_F106_DB_PORT'));
  const user = required('COURTZON_F106_DB_USER');
  const password = process.env.COURTZON_F106_DB_PASSWORD ?? '';
  const database = required('COURTZON_F106_DB_NAME');
  const confirm = required('COURTZON_F106_DB_CONFIRM');

  if (confirm !== database) {
    throw new Error('[F1-06] COURTZON_F106_DB_CONFIRM must exactly match COURTZON_F106_DB_NAME.');
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error(`[F1-06] Refusing non-loopback host "${host}". This test must never reach Live.`);
  }
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('[F1-06] Invalid COURTZON_F106_DB_PORT.');
  }
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('[F1-06] Database name must match /^[A-Za-z0-9_]+$/.');
  }
  // The project database is the intended target, but it is never assumed:
  // a second explicit confirmation flag is required for this exact name.
  if (database.toLowerCase() === 'courtzon_v3' && process.env.COURTZON_F106_ALLOW_SHARED_DB !== '1') {
    throw new Error(
      '[F1-06] Refusing the shared/live-named database courtzon_v3 without COURTZON_F106_ALLOW_SHARED_DB=1 '
      + '(requires separate explicit owner authorization).',
    );
  }

  return { host, port, user, password, database };
}

function positiveIntEnv(name: string): number {
  const value = Number(required(name));
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`[F1-06] ${name} must be a positive integer.`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Test state
// ---------------------------------------------------------------------------

let target: F106Target;
let resourceId1: number;
let resourceId2: number;
let syntheticUserId: number;

let mysql: typeof import('mysql2/promise');
let control: Connection;
let paymentRepository!: (typeof import('../../payment/infrastructure/repositories/payment.repository.js'))['paymentRepository'];
let bookingDataRepository!: (typeof import('../infrastructure/repositories/booking-data.repository.js'))['bookingDataRepository'];
let closePool!: (typeof import('../../../database/mysql.js'))['closePool'];

// Internal-only run nonce. NEVER persist raw RUN_ID in DB rows, logs, or errors.
const RUN_ID = randomUUID().replace(/-/g, '');

/**
 * Non-reversible run namespace derived from RUN_ID (full SHA-256 hex digest).
 * All persisted synthetic references/idempotency keys use this namespace, never RUN_ID.
 */
const RUN_NAMESPACE = createHash('sha256').update(`f1-06:run-namespace:${RUN_ID}`).digest('hex');

/** Non-reversible, short run fingerprint. This is the ONLY run identifier logged. */
const RUN_FINGERPRINT = createHash('sha256').update(RUN_ID).digest('hex').slice(0, 10);

/**
 * A 52-bit (maximum safe-integer width) non-reversible operation reference
 * unique to this run. 13 hex digits = 52 bits; offsets 1..6 stay < 2^53.
 */
const OPERATION_BASE = (() => {
  const hex = createHash('sha256').update(`f1-06:operation-base:${RUN_NAMESPACE}`).digest('hex');
  return parseInt(hex.slice(0, 13), 16);
})();

function operationRef(offset: number): number {
  return OPERATION_BASE + offset;
}

function reservationKey(suffix: string): string {
  // Full 64-char SHA-256 digest; fits `payment_transactions.idempotency_key`
  // varchar(64). Contains RUN_NAMESPACE, never raw RUN_ID.
  return createHash('sha256').update(`f1-06:key:${RUN_NAMESPACE}:${suffix}`).digest('hex');
}

/**
 * B38-F1-06 audit remediation - exact row ownership with staged candidates.
 *
 * A pending candidate is captured from the real INSERT result as soon as
 * `created === true`, BEFORE COMMIT. It is NOT deletable. It is promoted to
 * `ownedReservations` only after COMMIT resolves, or after an exact read-only
 * reconciliation for an ambiguous COMMIT outcome. `created === false` rows and
 * Scenario E's deliberately rolled-back row are never promoted to cleanup
 * ownership.
 */
interface OwnedReservation {
  id: number;
  userId: number;
  operationRef: number;
  key: string;
}

interface PendingReservation extends OwnedReservation {
  /** false for the deliberate rollback probe; such candidates are never promoted. */
  expectCommit: boolean;
}

interface AttemptResult {
  created: boolean;
  blocked: boolean;
  paymentId: number | null;
}

/** Confirmed ownership: the ONLY set eligible for deletion. */
const ownedReservations = new Map<number, OwnedReservation>();
/** Staged candidates: never eligible for deletion until verified/promoted. */
const pendingReservations = new Map<number, PendingReservation>();

function stagePendingReservation(
  id: unknown,
  opRef: number,
  key: string,
  expectCommit = true,
): PendingReservation {
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    throw new Error('[F1-06] reservation INSERT did not return a valid primary key');
  }
  const candidate: PendingReservation = {
    id: numericId,
    userId: syntheticUserId,
    operationRef: opRef,
    key,
    expectCommit,
  };
  pendingReservations.set(numericId, candidate);
  return candidate;
}

/** Confirm a candidate only after COMMIT resolved successfully. */
function confirmCommittedReservation(id: number): void {
  const candidate = pendingReservations.get(id);
  if (!candidate || !candidate.expectCommit) {
    throw new Error('[F1-06] committed reservation has no valid pending ownership candidate');
  }
  ownedReservations.set(candidate.id, {
    id: candidate.id,
    userId: candidate.userId,
    operationRef: candidate.operationRef,
    key: candidate.key,
  });
  pendingReservations.delete(candidate.id);
}

/** Discard a candidate that is intentionally not committed (rollback probe). */
function discardPendingReservation(id: number): void {
  pendingReservations.delete(id);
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

/** Opens two independent connections; the first is closed if the second fails. */
async function connectPair(): Promise<[Connection, Connection]> {
  const first = await connect();
  try {
    const second = await connect();
    return [first, second];
  } catch (err) {
    await first.end().catch(() => undefined);
    throw err;
  }
}

/**
 * Awaits BOTH attempts before propagating a failure, so a rejected `Promise.all`
 * can never leave a still-running attempt (or its committed row) racing cleanup.
 */
async function settleAttempts(attempts: Array<Promise<AttemptResult>>): Promise<AttemptResult[]> {
  const settled = await Promise.allSettled(attempts);
  const failed = settled.find((entry) => entry.status === 'rejected');
  if (failed) throw (failed as PromiseRejectedResult).reason;
  return settled.map((entry) => (entry as PromiseFulfilledResult<AttemptResult>).value);
}

async function countReservations(ref: number): Promise<number> {
  const [rows] = await control.query<any[]>(
    `SELECT COUNT(*) AS c FROM payment_transactions
      WHERE reference_type = 'booking_prepare' AND reference_id = ?`,
    [ref],
  );
  return Number(rows[0]?.c ?? 0);
}

/**
 * Mirrors the production blocking policy from
 * `BookingService.prepareAttemptBlocks()` (status is the deciding factor; a
 * `failed` row only allows a new attempt when it carries no provider reference).
 */
function blocksNewIntent(row: any): boolean {
  const status = String(row?.payment_status ?? '');
  const hasProviderRef = !!String(row?.gateway_reference ?? '').trim();
  if (status === 'failed') return hasProviderRef;
  if (status === 'refunded') return false;
  return true;
}

/**
 * Reproduces the exact F1-05 production sequence on a caller-owned connection:
 *   BEGIN -> lockResourceRow -> findPrepareAttemptsByOperation (FOR UPDATE)
 *         -> reservePayment -> COMMIT
 * The guard runs after the lock, so a committed winner is always visible to a
 * waiter (current read, not the REPEATABLE READ snapshot).
 *
 * Ownership: when `created === true`, the inserted primary key and full tuple
 * are staged as a pending candidate BEFORE COMMIT. The candidate is promoted to
 * committed ownership only after COMMIT resolves. If COMMIT is ambiguous or
 * promotion fails, the candidate stays pending for exact fail-closed
 * reconciliation in afterAll. Any rollback path records no committed ownership.
 */
async function attemptReservation(
  conn: Connection,
  opts: { resourceId: number; operationRef: number; key: string },
): Promise<AttemptResult> {
  await conn.beginTransaction();
  try {
    const locked = await bookingDataRepository.lockResourceRow(conn as any, opts.resourceId);
    if (!locked) throw new Error(`[F1-06] Resource ${opts.resourceId} row could not be locked.`);

    const attempts = await paymentRepository.findPrepareAttemptsByOperation(opts.operationRef, conn as any, true);
    const blocking = (attempts as any[]).find((row) => blocksNewIntent(row));
    if (blocking) {
      // Production returns early from `withTransaction`, which COMMITS the
      // read-only guard transaction. Mirror that here (no write is pending).
      await conn.commit();
      return { created: false, blocked: true, paymentId: Number(blocking.id) };
    }

    const reserved = await paymentRepository.reservePayment({
      userId: syntheticUserId,
      idempotencyKey: opts.key,
      referenceType: 'booking_prepare',
      referenceId: opts.operationRef,
      paymentMethod: 'card',
      gatewayProvider: 'paymob',
      amount: 100,
      currency: 'EGP',
      traceId: randomUUID(),
    }, conn as any);

    let candidate: PendingReservation | undefined = undefined;
    if (reserved.created) {
      // Capture BEFORE COMMIT; not deletable until confirmed/reconciled.
      candidate = stagePendingReservation(reserved.id, opts.operationRef, opts.key, true);
    }

    await conn.commit();
    if (candidate) confirmCommittedReservation(candidate.id);
    return { created: reserved.created, blocked: !reserved.created, paymentId: reserved.id };
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    // Pending candidates are intentionally preserved here for reconciliation.
    throw err;
  }
}

/**
 * Fail-closed reconciliation for pending candidates whose COMMIT outcome was
 * ambiguous or whose promotion failed. Uses an EXACT primary-key read-only
 * lookup through the control connection; never scans by key/prefix and never
 * discovers previous-run rows. Any absent/mismatched candidate aborts cleanup
 * with NOTHING deleted. Only exact, fully matching commit candidates are
 * promoted to cleanup ownership here.
 */
async function reconcilePendingReservations(): Promise<void> {
  const candidates = [...pendingReservations.values()];
  if (candidates.length === 0) return;

  const ids = candidates.map((candidate) => candidate.id);
  const [rows] = await control.query<any[]>(
    `SELECT id, reference_type, user_id, reference_id, idempotency_key
       FROM payment_transactions
      WHERE id IN (?)`,
    [ids],
  );
  const byId = new Map<number, any>();
  for (const row of rows as any[]) byId.set(Number(row.id), row);

  const problems: string[] = [];
  const promotable: PendingReservation[] = [];
  for (const candidate of candidates) {
    const row = byId.get(candidate.id);
    if (!row) {
      problems.push(`id=${candidate.id}: pending candidate row absent`);
      continue;
    }
    if (!candidate.expectCommit) {
      problems.push(`id=${candidate.id}: rollback candidate row still present`);
      continue;
    }

    const mismatches: string[] = [];
    if (Number(row.id) !== candidate.id) mismatches.push('primary_key');
    if (String(row.reference_type) !== 'booking_prepare') mismatches.push('reference_type');
    if (Number(row.user_id) !== candidate.userId) mismatches.push('user_id');
    if (Number(row.reference_id) !== candidate.operationRef) mismatches.push('reference_id');
    if (String(row.idempotency_key) !== candidate.key) mismatches.push('idempotency_key');
    if (mismatches.length > 0) {
      problems.push(`id=${candidate.id}: pending mismatch(${mismatches.join(',')})`);
      continue;
    }
    promotable.push(candidate);
  }

  if (problems.length > 0) {
    throw new Error(
      `[F1-06] pending ownership reconciliation failed; refusing to delete anything: ${problems.join('; ')}`,
    );
  }

  for (const candidate of promotable) {
    ownedReservations.set(candidate.id, {
      id: candidate.id,
      userId: candidate.userId,
      operationRef: candidate.operationRef,
      key: candidate.key,
    });
    pendingReservations.delete(candidate.id);
  }
}

/**
 * Re-reads EVERY tracked id and proves the full ownership tuple before any
 * deletion. Throws (and therefore fails the suite with nothing deleted) on the
 * first discrepancy or a missing row.
 */
async function verifyOwnedReservations(): Promise<OwnedReservation[]> {
  const owned = [...ownedReservations.values()];
  if (owned.length === 0) return owned;

  const ids = owned.map((row) => row.id);
  const [rows] = await control.query<any[]>(
    `SELECT id, reference_type, user_id, reference_id, idempotency_key
       FROM payment_transactions
      WHERE id IN (?)`,
    [ids],
  );
  const byId = new Map<number, any>();
  for (const row of rows as any[]) byId.set(Number(row.id), row);

  const problems: string[] = [];
  for (const expected of owned) {
    const row = byId.get(expected.id);
    if (!row) {
      problems.push(`id=${expected.id}: row not found`);
      continue;
    }
    if (String(row.reference_type) !== 'booking_prepare') {
      problems.push(`id=${expected.id}: unexpected reference_type`);
    }
    if (Number(row.user_id) !== expected.userId) {
      problems.push(`id=${expected.id}: unexpected user_id`);
    }
    if (Number(row.reference_id) !== expected.operationRef) {
      problems.push(`id=${expected.id}: unexpected reference_id`);
    }
    if (String(row.idempotency_key) !== expected.key) {
      problems.push(`id=${expected.id}: unexpected idempotency_key`);
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `[F1-06] ownership verification failed; refusing to delete anything: ${problems.join('; ')}`,
    );
  }
  return owned;
}

/**
 * Deletes ONLY the exact, ownership-verified primary keys, with every ownership
 * predicate repeated in the DELETE. Then proves all owned ids are gone.
 * Any failure (count mismatch or leftover rows) throws.
 */
async function deleteVerifiedReservations(owned: OwnedReservation[]): Promise<void> {
  if (owned.length === 0) return;

  const ids = owned.map((row) => row.id);
  const references = [...new Set(owned.map((row) => row.operationRef))];
  const keys = owned.map((row) => row.key);

  const [deleted] = await control.query<any>(
    `DELETE FROM payment_transactions
      WHERE id IN (?)
        AND reference_type = 'booking_prepare'
        AND user_id = ?
        AND reference_id IN (?)
        AND idempotency_key IN (?)`,
    [ids, syntheticUserId, references, keys],
  );
  const affected = Number((deleted as any).affectedRows ?? 0);
  if (affected !== owned.length) {
    throw new Error(
      `[F1-06] cleanup deleted ${affected} row(s) but owned exactly ${owned.length}; manual review required`,
    );
  }

  const [remaining] = await control.query<any[]>(
    'SELECT id FROM payment_transactions WHERE id IN (?)',
    [ids],
  );
  if ((remaining as any[]).length > 0) {
    throw new Error(
      `[F1-06] cleanup verification failed: ${(remaining as any[]).length} owned row(s) still present`,
    );
  }
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

suite('B38-F1-06 — real InnoDB cross-key booking-prepare serialization', () => {
  beforeAll(async () => {
    target = readTargetOrThrow();
    resourceId1 = positiveIntEnv('COURTZON_F106_RESOURCE_ID');
    resourceId2 = positiveIntEnv('COURTZON_F106_RESOURCE_ID_2');
    syntheticUserId = positiveIntEnv('COURTZON_F106_USER_ID');

    if (resourceId1 === resourceId2) {
      throw new Error('[F1-06] COURTZON_F106_RESOURCE_ID and _RESOURCE_ID_2 must differ.');
    }

    // Point the application env at the SAME explicitly-provided target. No file is
    // read and no default target is assumed. Redis values are placeholders: the
    // imported repositories never open a Redis connection.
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
    ({ paymentRepository } = await import('../../payment/infrastructure/repositories/payment.repository.js'));
    ({ bookingDataRepository } = await import('../infrastructure/repositories/booking-data.repository.js'));
    ({ closePool } = await import('../../../database/mysql.js'));

    control = await connect();

    const [versionRows] = await control.query<any[]>('SELECT VERSION() AS version');
    const version = String(versionRows[0]?.version ?? '');
    if (!/^8\./.test(version)) {
      throw new Error(
        `[F1-06] MySQL 8.0+ is required for SELECT ... FOR UPDATE NOWAIT (found "${version}"). `
        + 'Refusing to run: the deterministic mutual-exclusion probe needs NOWAIT.',
      );
    }

    const [resourceRows] = await control.query<any[]>(
      'SELECT id FROM resources WHERE id IN (?, ?)',
      [resourceId1, resourceId2],
    );
    const found = new Set((resourceRows as any[]).map((row) => Number(row.id)));
    for (const id of [resourceId1, resourceId2]) {
      if (!found.has(id)) {
        throw new Error(`[F1-06] Required existing resource row id=${id} was not found. Read-only prerequisite.`);
      }
    }

    const [isoRows] = await control.query<any[]>('SELECT @@transaction_isolation AS iso');
    console.log(
      `[F1-06] target=${target.host}:${target.port}/${target.database} `
      + `mysql=${version} isolation=${String(isoRows[0]?.iso ?? 'unknown')} runFingerprint=${RUN_FINGERPRINT}`,
    );
  }, 60_000);

  afterAll(async () => {
    let cleanupFailure: unknown = null;
    try {
      // Reconcile any ambiguous COMMIT/promotion candidates before delete eligibility.
      await reconcilePendingReservations();
      const owned = await verifyOwnedReservations();
      await deleteVerifiedReservations(owned);
      if (owned.length > 0) {
        console.log(`[F1-06] cleanup: removed ${owned.length} ownership-verified test reservation row(s).`);
      }
    } catch (err) {
      cleanupFailure = err;
      console.error('[F1-06] cleanup failed:', err instanceof Error ? err.message : String(err));
    } finally {
      if (control) await control.end().catch(() => undefined);
      if (closePool) await closePool().catch(() => undefined);
    }
    if (cleanupFailure) throw cleanupFailure;
  }, 60_000);

  // -------------------------------------------------------------------------
  // Scenario A — same operation, DIFFERENT keys
  // -------------------------------------------------------------------------
  it('A1: parallel different-key attempts create exactly one reservation', async () => {
    const ref = operationRef(1);
    const keyA = reservationKey('a1-a');
    const keyB = reservationKey('a1-b');

    const [c1, c2] = await connectPair();
    try {
      const [r1, r2] = await settleAttempts([
        attemptReservation(c1, { resourceId: resourceId1, operationRef: ref, key: keyA }),
        attemptReservation(c2, { resourceId: resourceId1, operationRef: ref, key: keyB }),
      ]);

      // Only a `created:true` reservation can reach the provider call.
      expect([r1.created, r2.created].filter(Boolean)).toHaveLength(1);
      expect(await countReservations(ref)).toBe(1);
    } finally {
      await c1.end().catch(() => undefined);
      await c2.end().catch(() => undefined);
    }
  }, 60_000);

  it('A2: the resource row lock genuinely excludes a competing transaction (FOR UPDATE NOWAIT)', async () => {
    const ref = operationRef(2);
    const key = reservationKey('a2-holder');

    const holder = await connect();
    let probe: Connection | undefined;
    let committed = false;
    let primaryError: unknown = null;

    let releaseResolve!: () => void;
    const release = new Promise<void>((resolve) => { releaseResolve = resolve; });
    let insertedResolve!: () => void;
    const inserted = new Promise<void>((resolve) => { insertedResolve = resolve; });

    const holderRun = (async () => {
      try {
        await holder.beginTransaction();
        const locked = await bookingDataRepository.lockResourceRow(holder as any, resourceId1);
        if (!locked) throw new Error('[F1-06] holder could not lock the resource row');

        const attempts = await paymentRepository.findPrepareAttemptsByOperation(ref, holder as any, true);
        if ((attempts as any[]).some(blocksNewIntent)) {
          throw new Error('[F1-06] unexpected pre-existing attempt for this operation');
        }

        const reserved = await paymentRepository.reservePayment({
          userId: syntheticUserId,
          idempotencyKey: key,
          referenceType: 'booking_prepare',
          referenceId: ref,
          paymentMethod: 'card',
          gatewayProvider: 'paymob',
          amount: 100,
          currency: 'EGP',
          traceId: randomUUID(),
        }, holder as any);
        if (!reserved.created) {
          throw new Error('[F1-06] expected a fresh reservation for the lock probe');
        }
        // Stage BEFORE COMMIT; not deletable until confirmed/reconciled.
        const candidate = stagePendingReservation(reserved.id, ref, key, true);

        insertedResolve();
        await release;
        await holder.commit();
        committed = true;
        confirmCommittedReservation(candidate.id);
        return reserved;
      } catch (err) {
        // Guarantee the main path cannot hang waiting for this promise.
        insertedResolve();
        releaseResolve();
        if (!committed) await holder.rollback().catch(() => undefined);
        throw err;
      }
    })();

    try {
      await inserted;

      probe = await connect();

      // Deterministic proof (no sleeps): while the holder's transaction is open,
      // the same row cannot be locked by another connection.
      let probeError: any = null;
      try {
        await probe.query('SELECT id FROM resources WHERE id = ? FOR UPDATE NOWAIT', [resourceId1]);
      } catch (err) {
        probeError = err;
      }
      expect(probeError).not.toBeNull();
      expect(Number(probeError?.errno) === 3572 || String(probeError?.code) === 'ER_LOCK_NOWAIT').toBe(true);

      releaseResolve();
      const reserved = await holderRun;
      expect(reserved.created).toBe(true);

      // After commit, the real guard (not the lock) is what blocks a NEW key.
      await probe.beginTransaction();
      try {
        const locked = await bookingDataRepository.lockResourceRow(probe as any, resourceId1);
        expect(locked).toBe(true);
        const attempts = await paymentRepository.findPrepareAttemptsByOperation(ref, probe as any, true);
        expect((attempts as any[]).some(blocksNewIntent)).toBe(true);
        expect(await countReservations(ref)).toBe(1);
      } finally {
        await probe.rollback().catch(() => undefined);
      }
    } catch (err) {
      primaryError = err;
    } finally {
      // Always release, then join the holder so no lock survives this test.
      releaseResolve();
      await holderRun.catch((err) => {
        if (primaryError == null) primaryError = err;
      });
      if (!committed) await holder.rollback().catch(() => undefined);
      await holder.end().catch(() => undefined);
      if (probe) await probe.end().catch(() => undefined);
    }

    if (primaryError) throw primaryError;
  }, 60_000);

  // -------------------------------------------------------------------------
  // Scenario B — same operation, SAME key
  // -------------------------------------------------------------------------
  it('B: parallel same-key attempts keep exactly one reservation', async () => {
    const ref = operationRef(3);
    const key = reservationKey('b-same');

    const [c1, c2] = await connectPair();
    try {
      const [r1, r2] = await settleAttempts([
        attemptReservation(c1, { resourceId: resourceId1, operationRef: ref, key }),
        attemptReservation(c2, { resourceId: resourceId1, operationRef: ref, key }),
      ]);

      expect([r1.created, r2.created].filter(Boolean)).toHaveLength(1);
      expect(await countReservations(ref)).toBe(1);

      const [rows] = await control.query<any[]>(
        `SELECT idempotency_key, payment_status FROM payment_transactions
          WHERE reference_type = 'booking_prepare' AND reference_id = ?`,
        [ref],
      );
      expect((rows as any[])).toHaveLength(1);
      // Boolean form: an assertion failure must not print the idempotency key.
      expect(String((rows as any[])[0].idempotency_key) === key).toBe(true);
      expect(String((rows as any[])[0].payment_status)).toBe('created');
    } finally {
      await c1.end().catch(() => undefined);
      await c2.end().catch(() => undefined);
    }
  }, 60_000);

  // -------------------------------------------------------------------------
  // Scenario C — different operations on the SAME resource
  // -------------------------------------------------------------------------
  it('C: different non-overlapping operations on one resource both complete', async () => {
    const refA = operationRef(4);
    const refB = operationRef(5);
    const keyA = reservationKey('c-a');
    const keyB = reservationKey('c-b');

    const [c1, c2] = await connectPair();
    try {
      const [r1, r2] = await settleAttempts([
        attemptReservation(c1, { resourceId: resourceId1, operationRef: refA, key: keyA }),
        attemptReservation(c2, { resourceId: resourceId1, operationRef: refB, key: keyB }),
      ]);

      // The resource lock serializes them briefly, but both are valid and commit.
      expect(r1.created).toBe(true);
      expect(r2.created).toBe(true);
      expect(await countReservations(refA)).toBe(1);
      expect(await countReservations(refB)).toBe(1);
    } finally {
      await c1.end().catch(() => undefined);
      await c2.end().catch(() => undefined);
    }
  }, 60_000);

  // -------------------------------------------------------------------------
  // Scenario D — different resources are not cross-serialized
  // -------------------------------------------------------------------------
  it('D: locking resource 1 does not block a lock on resource 2', async () => {
    const [c1, c2] = await connectPair();
    try {
      await c1.beginTransaction();
      const locked = await bookingDataRepository.lockResourceRow(c1 as any, resourceId1);
      expect(locked).toBe(true);

      // Must succeed immediately: different parent row, no cross-resource lock.
      const [rows] = await c2.query<any[]>(
        'SELECT id FROM resources WHERE id = ? FOR UPDATE NOWAIT',
        [resourceId2],
      );
      expect((rows as any[])).toHaveLength(1);
      await c2.rollback().catch(() => undefined);
    } finally {
      await c1.rollback().catch(() => undefined);
      await c1.end().catch(() => undefined);
      await c2.end().catch(() => undefined);
    }
  }, 60_000);

  // -------------------------------------------------------------------------
  // Scenario E — rollback leaves no partial reservation
  // -------------------------------------------------------------------------
  it('E: a rolled-back reservation leaves no row and the next attempt proceeds', async () => {
    const ref = operationRef(6);
    const keyRolledBack = reservationKey('e-rollback');
    const keyRetry = reservationKey('e-retry');

    const c1 = await connect();
    try {
      await c1.beginTransaction();
      const locked = await bookingDataRepository.lockResourceRow(c1 as any, resourceId1);
      expect(locked).toBe(true);
      const reserved = await paymentRepository.reservePayment({
        userId: syntheticUserId,
        idempotencyKey: keyRolledBack,
        referenceType: 'booking_prepare',
        referenceId: ref,
        paymentMethod: 'card',
        gatewayProvider: 'paymob',
        amount: 100,
        currency: 'EGP',
        traceId: randomUUID(),
      }, c1 as any);
      expect(reserved.created).toBe(true);
      // Stage for consistency with all INSERT paths, but NEVER promote:
      // this candidate is explicitly rollback-only. Discard only after rollback
      // resolves. If rollback is ambiguous, the candidate stays pending and
      // afterAll reconciliation fails closed (no deletion of any row).
      const rollbackCandidate = stagePendingReservation(reserved.id, ref, keyRolledBack, false);
      await c1.rollback();
      discardPendingReservation(rollbackCandidate.id);
    } finally {
      await c1.end().catch(() => undefined);
    }

    expect(await countReservations(ref)).toBe(0);

    const c2 = await connect();
    try {
      const retry = await attemptReservation(c2, { resourceId: resourceId1, operationRef: ref, key: keyRetry });
      expect(retry.created).toBe(true);
      expect(await countReservations(ref)).toBe(1);
    } finally {
      await c2.end().catch(() => undefined);
    }
  }, 60_000);
});
