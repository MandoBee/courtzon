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

// ── External disposable services mode (P10-F04 owner-approved remediation) ──
//
// The approved Production-host isolation environment provisions disposable
// MySQL/Redis services without exposing the Docker socket to the test workload.
// This explicit mode is fail-closed: all connection settings come from
// COURTZON_INTEGRATION_* variables, there are no defaults/fallbacks, only
// loopback hosts are allowed, production markers are rejected, and the
// disposable database must contain the exact per-run token marker.

export const EXTERNAL_INTEGRATION_SERVICES_ENV = 'COURTZON_INTEGRATION_SERVICES';
export const EXTERNAL_INTEGRATION_SERVICES_VALUE = 'external-disposable';
export const EXTERNAL_RUN_TOKEN_ENV = 'COURTZON_INTEGRATION_RUN_TOKEN';
export const DISPOSABLE_GUARD_SCHEMA = 'courtzon_integration_guard';
export const DISPOSABLE_RUN_TOKEN_TABLE = 'disposable_run_token';

export type IntegrationServicesMode = 'testcontainers' | 'external-disposable';

export interface ExternalDisposableConfig {
  db: {
    host: string;
    port: number;
    user: string;
    password: string;
  };
  redis: {
    host: string;
    port: number;
    db: number;
    password: string;
  };
  runToken: string;
}

const RUN_TOKEN_RE = /^[0-9a-f]{64}$/;
const EXTERNAL_REQUIRED_KEYS = [
  'COURTZON_INTEGRATION_DB_HOST',
  'COURTZON_INTEGRATION_DB_PORT',
  'COURTZON_INTEGRATION_DB_USER',
  'COURTZON_INTEGRATION_DB_PASSWORD',
  'COURTZON_INTEGRATION_REDIS_HOST',
  'COURTZON_INTEGRATION_REDIS_PORT',
  'COURTZON_INTEGRATION_REDIS_DB',
  'COURTZON_INTEGRATION_REDIS_PASSWORD',
  EXTERNAL_RUN_TOKEN_ENV,
] as const;

/**
 * Resolve the integration-services transport mode. Unset/empty keeps the
 * existing Testcontainers mode; any unknown non-empty value fails closed rather
 * than silently falling back.
 */
export function resolveIntegrationServicesMode(env: TestEnvironment): IntegrationServicesMode {
  const raw = normalize(env[EXTERNAL_INTEGRATION_SERVICES_ENV]);
  if (!raw) return 'testcontainers';
  if (raw === EXTERNAL_INTEGRATION_SERVICES_VALUE) return 'external-disposable';
  throw new Error(
    `Integration services mode refused: "${raw}" is not a supported value ` +
      `(expected "${EXTERNAL_INTEGRATION_SERVICES_VALUE}" or unset).`,
  );
}

function requireExternalValue(env: TestEnvironment, key: string): string {
  const raw = env[key];
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error(`External disposable services refused: ${key} is required and must be non-empty.`);
  }
  return raw;
}

function requireExternalPort(env: TestEnvironment, key: string): number {
  const raw = requireExternalValue(env, key).trim();
  if (!/^[0-9]+$/.test(raw)) {
    throw new Error(`External disposable services refused: ${key} must be an integer port.`);
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`External disposable services refused: ${key} is outside 1-65535.`);
  }
  return port;
}

function requireExternalInteger(env: TestEnvironment, key: string, min: number, max: number): number {
  const raw = requireExternalValue(env, key).trim();
  if (!/^[0-9]+$/.test(raw)) {
    throw new Error(`External disposable services refused: ${key} must be an integer.`);
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`External disposable services refused: ${key} is outside ${min}-${max}.`);
  }
  return value;
}

/**
 * Validate and return the explicit external disposable services configuration.
 * Must be called before any network access when external mode is selected.
 */
export function assertExternalDisposableConfig(env: TestEnvironment): ExternalDisposableConfig {
  if (!isDisposableIntegrationMode(env)) {
    throw new Error(
      'External disposable services refused: owner policy requires ' +
        `${INTEGRATION_DISPOSABLE_MODE_ENV}=1.`,
    );
  }
  if (envValue(env, 'COURTZON_MIGRATION_ENV') === 'production' || envValue(env, 'NODE_ENV') === 'production') {
    throw new Error(
      'External disposable services refused: production runtime/migration environment detected ' +
        '(COURTZON_MIGRATION_ENV or NODE_ENV is production).',
    );
  }

  for (const key of EXTERNAL_REQUIRED_KEYS) requireExternalValue(env, key);

  const dbHost = requireExternalValue(env, 'COURTZON_INTEGRATION_DB_HOST').trim();
  const redisHost = requireExternalValue(env, 'COURTZON_INTEGRATION_REDIS_HOST').trim();
  if (!isLoopbackHost(dbHost)) {
    throw new Error(
      `External disposable services refused: COURTZON_INTEGRATION_DB_HOST "${dbHost}" is not a loopback host.`,
    );
  }
  if (!isLoopbackHost(redisHost)) {
    throw new Error(
      `External disposable services refused: COURTZON_INTEGRATION_REDIS_HOST "${redisHost}" is not a loopback host.`,
    );
  }

  const dbPort = requireExternalPort(env, 'COURTZON_INTEGRATION_DB_PORT');
  const redisPort = requireExternalPort(env, 'COURTZON_INTEGRATION_REDIS_PORT');
  const redisDb = requireExternalInteger(env, 'COURTZON_INTEGRATION_REDIS_DB', 0, 15);
  const runTokenRaw = requireExternalValue(env, EXTERNAL_RUN_TOKEN_ENV).trim();
  if (!RUN_TOKEN_RE.test(runTokenRaw)) {
    throw new Error(
      `External disposable services refused: ${EXTERNAL_RUN_TOKEN_ENV} must be a 64-character lowercase hex token.`,
    );
  }

  return {
    db: {
      host: dbHost,
      port: dbPort,
      user: requireExternalValue(env, 'COURTZON_INTEGRATION_DB_USER').trim(),
      password: requireExternalValue(env, 'COURTZON_INTEGRATION_DB_PASSWORD'),
    },
    redis: {
      host: redisHost,
      port: redisPort,
      db: redisDb,
      password: requireExternalValue(env, 'COURTZON_INTEGRATION_REDIS_PASSWORD'),
    },
    runToken: runTokenRaw,
  };
}

/** Deterministic safe fixture database names derived from the per-run token. */
export function deriveTestHarnessDatabaseName(runToken: string): string {
  if (!RUN_TOKEN_RE.test(runToken)) throw new Error('Cannot derive database name from invalid run token.');
  return `courtzon_test_${runToken.slice(0, 12)}`;
}

export function deriveSharedFixtureDatabaseName(runToken: string): string {
  if (!RUN_TOKEN_RE.test(runToken)) throw new Error('Cannot derive database name from invalid run token.');
  return `courtzon_shared_${runToken.slice(0, 12)}`;
}

export interface MarkerQueryable {
  query(sql: string, params?: readonly unknown[]): Promise<[unknown, unknown]>;
}

/** Pure validation of the run-token marker query results (unit-testable). */
export function assertDisposableRunTokenMarker(
  markerTableCount: number,
  rows: unknown,
  expectedToken: string,
): void {
  if (Number(markerTableCount) !== 1) {
    throw new Error(
      'External disposable guard refused: required marker table ' +
        `${DISPOSABLE_GUARD_SCHEMA}.${DISPOSABLE_RUN_TOKEN_TABLE} is absent.`,
    );
  }
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw new Error(
      `External disposable guard refused: ${DISPOSABLE_GUARD_SCHEMA}.${DISPOSABLE_RUN_TOKEN_TABLE} ` +
        'must contain exactly one run-token row.',
    );
  }
  const actual = normalize((rows[0] as { run_token?: unknown } | null)?.run_token as string | undefined);
  if (!actual || actual !== expectedToken) {
    throw new Error(
      'External disposable guard refused: run token does not match ' +
        `${DISPOSABLE_GUARD_SCHEMA}.${DISPOSABLE_RUN_TOKEN_TABLE}.`,
    );
  }
}

/**
 * Positively verify the disposable MySQL service via the per-run marker before
 * any destructive or modifying database operation.
 */
export async function verifyExternalDisposableMarker(
  conn: MarkerQueryable,
  expectedToken: string,
): Promise<void> {
  const [tableRows] = await conn.query(
    `SELECT COUNT(*) AS count
       FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
    [DISPOSABLE_GUARD_SCHEMA, DISPOSABLE_RUN_TOKEN_TABLE],
  );
  const count = Number((Array.isArray(tableRows) ? tableRows[0] : undefined)?.count ?? 0);
  if (count !== 1) {
    assertDisposableRunTokenMarker(count, [], expectedToken);
  }
  const [tokenRows] = await conn.query(
    `SELECT run_token FROM \`${DISPOSABLE_GUARD_SCHEMA}\`.\`${DISPOSABLE_RUN_TOKEN_TABLE}\``,
  );
  assertDisposableRunTokenMarker(count, tokenRows, expectedToken);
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
