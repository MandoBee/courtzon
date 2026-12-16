/**
 * Test-database safety gates for the integration and E2E suites.
 *
 * Owner decision 2026-12-16 (OI-09): integration tests run only against an
 * explicitly authorized DISPOSABLE ISOLATED database (for example a fresh
 * per-run container / Testcontainers instance). Amendment A1's persistent
 * `courtzon_v3` strategy is superseded for integration runs. The loopback /
 * port 3307 / `courtzon_v3` address contract is retained as an exact-target
 * allowlist for specs that pin that address inside the disposable environment;
 * it is not by itself permission to target a persistent database.
 *
 * E2E database access remains disabled by owner policy (CZ-033 E1-R,
 * 2026-12-02) and is independent of the integration policy below.
 *
 * Safety is enforced by:
 *  1. An exact address check (database name + loopback host + local port) before
 *     any test connection is opened, so writes cannot drift to another MySQL
 *     instance or database.
 *  2. An explicit disposable-integration mode gate (see
 *     `assertDisposableIntegrationTarget`) required before any integration run.
 *  3. A deliberate destructive-cleanup authorization checked before cleanup can
 *     connect or run SQL; global TRUNCATE cleanup is permanently disabled.
 *
 * This module intentionally has no runtime imports so all gates can be tested
 * without a database driver, network, or environment configuration.
 */

/** The only database name allowed by the legacy address contract. */
export const APPROVED_TEST_DATABASE = 'courtzon_v3';

/** Loopback hosts only — prevents accidental remote/production targeting. */
export const APPROVED_TEST_HOSTS = ['127.0.0.1', 'localhost', '::1'] as const;

/** Local Docker MySQL published port (XAMPP/other instances use 3306). */
export const APPROVED_TEST_PORT = 3307;

/**
 * Fixed confirmation token for the single, deferred final cleanup.
 * This is not a boolean and cannot be produced by an accidental default.
 */
export const DESTRUCTIVE_CLEANUP_CONFIRMATION = 'COURTZON_V3_FINAL_TEST_CLEANUP_APPROVED';

export interface TestDatabaseTarget {
  host: string;
  port: number;
  database: string;
}

export interface DestructiveCleanupAuthorization {
  /** Must match the database the connection actually targets. */
  database: typeof APPROVED_TEST_DATABASE;
  /** Non-empty campaign/run identifier for the audit trail. */
  campaign: string;
  /** Must equal DESTRUCTIVE_CLEANUP_CONFIRMATION. */
  confirmation: typeof DESTRUCTIVE_CLEANUP_CONFIRMATION;
}

export interface CleanupQueryable {
  query(sql: string): Promise<unknown>;
}

const VALID_DATABASE_NAME = /^[A-Za-z0-9_]+$/;

function normalize(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isLoopbackHost(host: string): boolean {
  return (APPROVED_TEST_HOSTS as readonly string[]).includes(host);
}

/** Pure name check: is this the approved local test database? */
export function isApprovedTestDatabase(databaseName: string | null | undefined): boolean {
  return normalize(databaseName) === APPROVED_TEST_DATABASE;
}

/**
 * Fail-closed target validation used before any test connection is opened.
 * Rejects wrong/missing database names, non-loopback hosts, and non-3307 ports.
 * For integration runs this is an address allowlist inside a disposable
 * environment and must be paired with `assertDisposableIntegrationTarget`.
 */
export function assertApprovedTestTarget(target: TestDatabaseTarget): void {
  const database = normalize(target.database);
  const host = normalize(target.host);
  const port = Number(target.port);

  if (!database) {
    throw new Error('Test DB target refused: database name is missing.');
  }
  if (!VALID_DATABASE_NAME.test(database)) {
    throw new Error(`Test DB target refused: invalid database name "${database}".`);
  }
  if (database !== APPROVED_TEST_DATABASE) {
    throw new Error(
      `Test DB target refused: "${database}" is not the approved local test database ` +
        `(${APPROVED_TEST_DATABASE}).`,
    );
  }
  if (!isLoopbackHost(host)) {
    throw new Error(`Test DB target refused: "${host || '(missing)'}" is not a loopback host.`);
  }
  if (!Number.isInteger(port) || port !== APPROVED_TEST_PORT) {
    throw new Error(
      `Test DB target refused: port ${target.port} is not the local test port ${APPROVED_TEST_PORT}.`,
    );
  }
}

/** Pure predicate wrapper around {@link assertApprovedTestTarget}. */
export function isApprovedTestTarget(target: TestDatabaseTarget): boolean {
  try {
    assertApprovedTestTarget(target);
    return true;
  } catch {
    return false;
  }
}

// ── Integration disposable-mode gate (owner decision 2026-12-16, OI-09) ──
//
// Integration runs must explicitly opt in to a disposable isolated database.
// The marker is not a substitute for isolation: it makes an accidental run
// against a persistent development database fail closed, and the documented
// runbook requires the target to live in a fresh isolated container/network.

export const INTEGRATION_DISPOSABLE_MODE_ENV = 'COURTZON_INTEGRATION_DISPOSABLE_DB';

export type TestEnvironment = Record<string, string | undefined>;

function envValue(env: TestEnvironment, key: string): string {
  return normalize(env[key]);
}

/** True only when the explicit disposable-integration opt-in is exactly "1". */
export function isDisposableIntegrationMode(env: TestEnvironment): boolean {
  return env[INTEGRATION_DISPOSABLE_MODE_ENV] === '1';
}

/**
 * Fail-closed policy gate for every integration test run.
 *
 * Requires the explicit disposable-database opt-in, refuses production
 * migration/runtime environments, and then applies the exact address allowlist
 * (`courtzon_v3` on loopback port 3307) inside the disposable environment.
 */
export function assertDisposableIntegrationTarget(
  target: TestDatabaseTarget,
  env: TestEnvironment,
): void {
  if (!isDisposableIntegrationMode(env)) {
    throw new Error(
      'Integration test run refused: owner decision (OI-09, 2026-12-16) requires an explicitly ' +
        `authorized disposable isolated database. Set ${INTEGRATION_DISPOSABLE_MODE_ENV}=1 and run ` +
        'inside a fresh isolated test environment (see docs/operations/INTEGRATION_TEST_RUNBOOK.md).',
    );
  }
  if (envValue(env, 'COURTZON_MIGRATION_ENV') === 'production' || envValue(env, 'NODE_ENV') === 'production') {
    throw new Error(
      'Integration test run refused: production runtime/migration environment detected ' +
        '(COURTZON_MIGRATION_ENV or NODE_ENV is production).',
    );
  }
  assertApprovedTestTarget(target);
}

// ── E2E policy (separate from the Integration policy above) ──────────────
//
// Owner decision (2026-12-02, CZ-033 E1-R): no isolated E2E database is
// approved. E2E database access is therefore DISABLED and every E2E target is
// rejected — including the development database `courtzon_v3`. This policy is
// independent: it never falls back to `assertApprovedTestTarget`, and no
// environment variable, marker, or credential can bypass it.

/** Message used by every E2E rejection. Contains no credentials or DSN values. */
export const E2E_DATABASE_ACCESS_DISABLED_MESSAGE =
  'E2E database access is disabled: no isolated E2E database is approved by the ' +
  'current owner policy. The development database "courtzon_v3" is not, and never ' +
  'becomes, an approved E2E target.';

/** The development database that must never be accepted by the E2E policy. */
export const E2E_PROHIBITED_DATABASE = 'courtzon_v3';

/**
 * E2E target validation — always fail closed.
 *
 * The parameter is accepted only for signature/contract clarity; it is never
 * inspected and can never satisfy the policy.
 */
export function assertE2ETarget(_target: TestDatabaseTarget): never {
  throw new Error(E2E_DATABASE_ACCESS_DISABLED_MESSAGE);
}

/** Predicate form of {@link assertE2ETarget}; always false. */
export function isE2ETarget(_target: TestDatabaseTarget): boolean {
  return false;
}

/**
 * Destructive global cleanup is permanently disabled.
 *
 * CZ-033 E1-R (2026-12-02): the previous confirmation-token + campaign-id
 * contract no longer authorizes a global `TRUNCATE` cleanup. The function
 * signatures are preserved for compatibility, but every call fails closed
 * before any connection is opened or any SQL is executed.
 */
export const GLOBAL_CLEANUP_DISABLED_MESSAGE =
  'Destructive global cleanup is disabled: TRUNCATE-based cleanup is not permitted. ' +
  'Delete only test-owned records by primary key instead.';

export function assertDestructiveCleanupAuthorized(
  databaseName: string | null | undefined,
  authorization: DestructiveCleanupAuthorization | null | undefined,
): asserts authorization is DestructiveCleanupAuthorization {
  void databaseName;
  void authorization;
  throw new Error(GLOBAL_CLEANUP_DISABLED_MESSAGE);
}

/** Predicate form of {@link assertDestructiveCleanupAuthorized}; always false. */
export function isDestructiveCleanupAuthorized(
  databaseName: string | null | undefined,
  authorization: DestructiveCleanupAuthorization | null | undefined,
): boolean {
  void databaseName;
  void authorization;
  return false;
}

/**
 * Kept for API compatibility. It always rejects before `connect()` is invoked,
 * so no connection is opened and no `TRUNCATE` statement can run.
 */
export async function runSafeCleanup(
  databaseName: string | null | undefined,
  authorization: DestructiveCleanupAuthorization | null | undefined,
  connect: () => Promise<CleanupQueryable>,
  tables: readonly string[],
): Promise<void> {
  void databaseName;
  void authorization;
  void connect;
  void tables;
  throw new Error(GLOBAL_CLEANUP_DISABLED_MESSAGE);
}
