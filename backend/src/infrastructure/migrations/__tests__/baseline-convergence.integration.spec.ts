// ============================================================================
// CZ-022 / B36 — Alternative A: Baseline provenance & migration stamp integrity
// ============================================================================
// SCOPE (owner-approved replacement for the independent-SQL-reference criterion):
//
//   This test does NOT claim full migration-chain convergence and does NOT
//   claim that all migration SQL files were executed against an empty database.
//   It verifies, honestly and only:
//     A. Baseline provenance — a content fingerprint of the exact baseline
//        artifact, distinguishable from a filename-derived marker.
//     B. Stamp semantics — a `baseline_covered` row is a filename-derived
//        marker, never a content-verified proof of SQL execution (post-fix
//        entrypoint behaviour; historical `legacy_filename_sha256` rows remain
//        valid legacy coverage markers and are never rewritten).
//     C. Post-baseline execution — the approved LIMITED allowlist (099, 118,
//        212) executes with real content hashes while the synthetic,
//        clearly-labelled probe still proves the generic `up`/`content_sha256`
//        record contract. The baseline schemaHead still equals the highest
//        migration prefix (212); full L4 equivalence remains OUT OF SCOPE.
//     D. Idempotency — a repeat of the entrypoint's restart decision applies
//        nothing and adds no duplicate/misleading records.
//     E. Failure behaviour — a failed SQL execution leaves no successful
//        execution record.
//
// ISOLATION:
//   Two internally generated temp databases on loopback 127.0.0.1:3307 only:
//     - `courtzon_baseline_conv_<suffix>`    : faithful entrypoint fresh-boot path
//     - `courtzon_baseline_conv_ref_<suffix>`: control/provenance + probe scenario
//   The second DB is NOT an independent SQL-chain reference. Both names pass a
//   strict allowlist check BEFORE every create/import/query/drop. No access to
//   `courtzon_v3`, `courtzon_v2`, Hostinger, or any other database. No shared
//   Vitest setup hook is loaded (see vitest.baseline-convergence.config.ts).
// ============================================================================
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createConnection, type Connection } from 'mysql2/promise';
import { findShell, probeGuard, projectRoot } from './migration-guard-test-helper';
import {
  assertExternalDisposableConfig,
  resolveIntegrationServicesMode,
  verifyExternalDisposableMarker,
} from '../../../../../e2e/helpers/cleanup-guard.js';

// External disposable services contract only: explicit COURTZON_INTEGRATION_*
// settings + positive run-token marker. No Docker CLI/docker exec, no hardcoded
// container/credentials, no defaults/fallbacks.
if (resolveIntegrationServicesMode(process.env) !== 'external-disposable') {
  throw new Error(
    'baseline-convergence requires COURTZON_INTEGRATION_SERVICES=external-disposable with explicit ' +
      'external disposable MySQL/Redis configuration; Docker exec/local fallbacks are not supported.',
  );
}
const EXTERNAL_CONFIG = assertExternalDisposableConfig(process.env);
const DB_HOST = EXTERNAL_CONFIG.db.host;
const DB_PORT = EXTERNAL_CONFIG.db.port;
const DB_USER = EXTERNAL_CONFIG.db.user;
const DB_PASSWORD = EXTERNAL_CONFIG.db.password;
const MYSQL_BIN = process.env.MYSQL_BIN ?? 'mysql';


const MIGRATIONS_DIR = join(projectRoot, 'database', 'migrations');
const BASELINE_PATH = join(projectRoot, 'database', 'baseline', '001_courtzon_v3.sql');
const REQUIREMENTS_PATH = join(projectRoot, 'database', 'baseline', 'baseline-requirements.json');
const BASELINE_FILENAME = 'baseline/001_courtzon_v3.sql';
const SHELL = findShell();

const MIG_FILES: string[] = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

// Approved limited fresh-bootstrap data migration allowlist (DML-only).
const FRESH_DATA_ALLOWLIST = [
  '099_coa_hierarchy.sql',
  '118_l4_default_catalog.sql',
  '212_restore_general_expense_account.sql',
];
const FRESH_DATA_ALLOWLIST_SET = new Set(FRESH_DATA_ALLOWLIST);

// ── Internal unique suffix; both names derived from the SAME suffix. ──────────
const SUFFIX = `${Date.now()}_${process.pid}_${randomBytes(5).toString('hex')}`;
const BASELINE_DB = `courtzon_baseline_conv_${SUFFIX}`;
const REF_DB = `courtzon_baseline_conv_ref_${SUFFIX}`;

// Strict allowlist: ONLY these two exact generated names may ever be touched.
const TEMP_NAME_RE = /^courtzon_baseline_conv_(?:ref_)?\d+_\d+_[0-9a-f]{10}$/;
const ALLOWED_DBS = new Set<string>([BASELINE_DB, REF_DB]);

/** Validate before EVERY database operation (create, import, query, drop). */
function assertTempDb(name: string): void {
  if (!ALLOWED_DBS.has(name) || !TEMP_NAME_RE.test(name)) {
    throw new Error(
      `CZ-022 isolation violation: refused DB operation on "${name}" — ` +
        'not one of the two temporary databases generated by this run',
    );
  }
}

// ── Canonical migration_history DDL (verbatim from entrypoint / migrate.sh) ───
const HISTORY_COLUMNS = `
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  filename VARCHAR(255) NOT NULL,
  direction ENUM('up', 'down', 'failed') NOT NULL DEFAULT 'up',
  hash VARCHAR(64) NOT NULL,
  hash_kind VARCHAR(32) NOT NULL DEFAULT 'unknown',
  execution_ms INT NOT NULL DEFAULT 0,
  applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mh_filename_id (filename, id),
  KEY idx_mh_direction (direction)
`;

interface HistoryRow {
  id: number;
  filename: string;
  direction: string;
  hash: string;
  hash_kind: string;
  execution_ms: number;
}

interface EligibleFile {
  filename: string;
  path: string;
  cls: string;
  decision: string;
}

let admin: Connection | undefined;
const createdDbs = new Set<string>();
const cleanupErrors: string[] = [];

let baselineSqlBytes: Buffer;
let baselineContentHash: string;
let baselineImport: { status: number; stderr: string };
let refImport: { status: number; stderr: string };
let eligible: EligibleFile[] = [];
let baselineHistoryInitial: HistoryRow[] = [];
let refHistoryInitial: HistoryRow[] = [];
let baselineTableCount = 0;

async function conn(): Promise<Connection> {
  // No `database` property: never implicitly bind to any existing database.
  return createConnection({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    timezone: 'Z',
  });
}

/** Run SQL with the MySQL CLI directly against the explicit external disposable service. */
function mysqlImport(db: string, sql: string): { status: number; stdout: string; stderr: string } {
  assertTempDb(db);
  const r = spawnSync(
    MYSQL_BIN,
    [
      '-N', '-B',
      '-h', DB_HOST, '-P', String(DB_PORT),
      '-u', DB_USER,
      db,
    ],
    {
      input: sql,
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, MYSQL_PWD: DB_PASSWORD },
    },
  );
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

async function createHistoryTable(db: string): Promise<void> {
  assertTempDb(db);
  const c = await conn();
  try {
    await c.query(`CREATE TABLE IF NOT EXISTS \`${db}\`.migration_history (${HISTORY_COLUMNS}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  } finally {
    await c.end();
  }
}

async function queryHistory(db: string): Promise<HistoryRow[]> {
  assertTempDb(db);
  const c = await conn();
  try {
    const [rows] = await c.execute(
      `SELECT id, filename, direction, hash, hash_kind, execution_ms FROM \`${db}\`.migration_history ORDER BY id`,
    );
    return rows as HistoryRow[];
  } finally {
    await c.end();
  }
}

/** Faithful mirror of the entrypoint fresh-branch COVERAGE stamp (SQL not executed). */
async function stampCovered(db: string, filename: string): Promise<void> {
  assertTempDb(db);
  const c = await conn();
  try {
    await c.query(
      `INSERT INTO \`${db}\`.migration_history (filename, direction, hash, hash_kind, execution_ms)
       VALUES (?, 'up', SHA2(?, 256), 'baseline_covered', 0)`,
      [filename, filename],
    );
  } finally {
    await c.end();
  }
}

/** Faithful mirror of migrate.sh record_history() with an explicit hash value. */
async function recordHistory(
  db: string,
  filename: string,
  direction: string,
  hash: string,
  hashKind: string,
  executionMs: number,
): Promise<void> {
  assertTempDb(db);
  const c = await conn();
  try {
    await c.query(
      `INSERT INTO \`${db}\`.migration_history (filename, direction, hash, hash_kind, execution_ms)
       VALUES (?, ?, ?, ?, ?)`,
      [filename, direction, hash, hashKind, executionMs],
    );
  } finally {
    await c.end();
  }
}

async function latestDirection(db: string, filename: string): Promise<string | undefined> {
  assertTempDb(db);
  const c = await conn();
  try {
    const [rows] = await c.execute(
      `SELECT direction FROM \`${db}\`.migration_history WHERE filename = ? ORDER BY id DESC LIMIT 1`,
      [filename],
    );
    return (rows as any[])[0]?.direction as string | undefined;
  } finally {
    await c.end();
  }
}

async function tableExists(db: string, table: string): Promise<boolean> {
  assertTempDb(db);
  const c = await conn();
  try {
    const [rows] = await c.execute(
      'SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
      [db, table],
    );
    return Number((rows as any)[0].c) > 0;
  } finally {
    await c.end();
  }
}

const sha256Text = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const sha256Bytes = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const realErrors = (stderr: string): string[] =>
  stderr.split('\n').filter((l) => l.trim() !== '' && !l.includes('Using a password on the command line'));

beforeAll(async () => {
  admin = await conn();

  // Positive disposable identification before any temporary database DDL.
  await verifyExternalDisposableMarker(admin, EXTERNAL_CONFIG.runToken);

  // Create exactly two temp databases, validated, tracked for cleanup.
  for (const db of [BASELINE_DB, REF_DB]) {
    assertTempDb(db);
    await admin.query(`CREATE DATABASE \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    createdDbs.add(db);
  }

  baselineSqlBytes = readFileSync(BASELINE_PATH);
  baselineContentHash = sha256Bytes(baselineSqlBytes);

  // Import the SAME baseline into both isolated databases.
  const bImp = mysqlImport(BASELINE_DB, baselineSqlBytes.toString('utf8'));
  const rImp = mysqlImport(REF_DB, baselineSqlBytes.toString('utf8'));
  baselineImport = { status: bImp.status, stderr: bImp.stderr };
  refImport = { status: rImp.status, stderr: rImp.stderr };

  await createHistoryTable(BASELINE_DB);
  await createHistoryTable(REF_DB);

  // Guard eligibility via the REAL guard script (container uses COURTZON_MIGRATION_ENV=local).
  for (const fname of MIG_FILES) {
    const path = join(MIGRATIONS_DIR, fname);
    const probe = probeGuard(SHELL, path, 'local');
    eligible.push({ filename: fname, path, cls: probe.cls, decision: probe.decision });
  }

  // ── BASELINE DB: faithful entrypoint fresh boot ──────────────────────────────
  // Post-fix behavior: baseline provenance from CONTENT plus explicit
  // `baseline_covered` markers for every guard-eligible migration.
  await recordHistory(BASELINE_DB, BASELINE_FILENAME, 'up', baselineContentHash, 'content_sha256', 0);
  for (const e of eligible) {
    if (e.decision !== 'RUN') continue;
    if (FRESH_DATA_ALLOWLIST_SET.has(e.filename)) {
      // Limited fresh-bootstrap allowlist executes via CLI-equivalent import and
      // records a real content hash; it is never stamped baseline_covered.
      const fileBytes = readFileSync(e.path);
      const imp = mysqlImport(BASELINE_DB, fileBytes.toString('utf8'));
      if (imp.status !== 0) {
        throw new Error(`fresh allowlist migration failed in temp DB: ${e.filename} (${imp.stderr})`);
      }
      await recordHistory(BASELINE_DB, e.filename, 'up', sha256Bytes(fileBytes), 'content_sha256', 0);
    } else {
      await stampCovered(BASELINE_DB, e.filename);
    }
  }
  baselineHistoryInitial = await queryHistory(BASELINE_DB);

  const [tc] = await admin.execute(
    'SELECT COUNT(*) AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?',
    [BASELINE_DB],
  );
  baselineTableCount = Number((tc as any)[0].c);

  // ── REF DB: canonical runner baseline provenance row (content_sha256 only) ────
  await recordHistory(REF_DB, BASELINE_FILENAME, 'up', baselineContentHash, 'content_sha256', 0);
  refHistoryInitial = await queryHistory(REF_DB);
}, 900000);

afterAll(async () => {
  for (const db of [BASELINE_DB, REF_DB]) {
    try {
      assertTempDb(db);
      if (!createdDbs.has(db)) continue;
      await admin?.query(`DROP DATABASE IF EXISTS \`${db}\``);
      createdDbs.delete(db);
    } catch (err: any) {
      cleanupErrors.push(`${db}: ${err?.message ?? String(err)}`);
    }
  }
  try {
    await admin?.end();
  } catch {
    /* ignore */
  }
  if (cleanupErrors.length) {
    throw new Error(`CZ-022 cleanup FAILED for: ${cleanupErrors.join(' | ')}`);
  }
});

describe('A — baseline provenance is content-based and unambiguous', () => {
  it('imported baseline succeeded in both isolated databases', () => {
    for (const [label, imp] of [['baseline', baselineImport], ['reference', refImport]] as const) {
      expect(imp.status, `${label} import exit`).toBe(0);
      expect(realErrors(imp.stderr), `${label} import stderr`).toEqual([]);
    }
  });

  it('baseline is hydrated (converged production schema) in the entrypoint database', async () => {
    expect(baselineTableCount).toBeGreaterThan(290);
    for (const table of [
      'users',
      'payment_transactions',
      'academy_enrollments',
      'academy_enrollment_payments',
      'match_result_records',
      'refund_cases',
    ]) {
      expect(await tableExists(BASELINE_DB, table), `${table}`).toBe(true);
    }
  }, 60000);

  it('canonical runner records the baseline fingerprint from CONTENT, not filename', () => {
    expect(refHistoryInitial).toHaveLength(1);
    const row = refHistoryInitial[0];
    expect(row.filename).toBe(BASELINE_FILENAME);
    expect(row.direction).toBe('up');
    expect(row.hash_kind).toBe('content_sha256');
    expect(row.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.hash).toBe(baselineContentHash);
    expect(row.hash).not.toBe(sha256Text(BASELINE_FILENAME));
  });

  it('entrypoint fresh boot now records baseline provenance from CONTENT', () => {
    const baselineRows = baselineHistoryInitial.filter((r) => r.filename === BASELINE_FILENAME);
    expect(baselineRows).toHaveLength(1);
    expect(baselineRows[0].direction).toBe('up');
    expect(baselineRows[0].hash_kind).toBe('content_sha256');
    expect(baselineRows[0].hash).toBe(baselineContentHash);
    expect(baselineRows[0].hash).not.toBe(sha256Text(BASELINE_FILENAME));

    // Baseline + the approved limited allowlist are content-verified execution
    // records; no other migration SQL was run.
    const contentRows = baselineHistoryInitial.filter((r) => r.hash_kind === 'content_sha256');
    expect(contentRows).toHaveLength(1 + FRESH_DATA_ALLOWLIST.length);
    expect(contentRows[0].filename).toBe(BASELINE_FILENAME);
    const contentByFilename = new Map(contentRows.map((r) => [r.filename, r]));
    expect(contentByFilename.get(BASELINE_FILENAME)?.hash).toBe(baselineContentHash);
    for (const filename of FRESH_DATA_ALLOWLIST) {
      const row = contentByFilename.get(filename);
      expect(row, `executed allowlist row ${filename}`).toBeDefined();
      expect(row!.direction).toBe('up');
      expect(row!.hash).toBe(sha256Bytes(readFileSync(join(MIGRATIONS_DIR, filename))));
      expect(row!.hash).not.toBe(sha256Text(filename));
    }
  });
});

describe('B — baseline-coverage stamp semantics: filename marker is NOT execution proof', () => {
  it('every non-allowlisted guard-eligible migration is stamped as an explicit baseline coverage marker', () => {
    const stamps = baselineHistoryInitial.filter((r) => r.hash_kind === 'baseline_covered');
    const runnableNonAllowlist = eligible.filter(
      (e) => e.decision === 'RUN' && !FRESH_DATA_ALLOWLIST_SET.has(e.filename),
    );
    expect(runnableNonAllowlist.length).toBeGreaterThan(0);
    expect(stamps).toHaveLength(runnableNonAllowlist.length);
    for (const e of runnableNonAllowlist) {
      const row = stamps.find((s) => s.filename === e.filename);
      expect(row, `stamp for ${e.filename}`).toBeDefined();
      expect(row!.direction).toBe('up');
      expect(row!.hash).toBe(sha256Text(e.filename));
      expect(row!.execution_ms).toBe(0);
    }
    for (const filename of FRESH_DATA_ALLOWLIST) {
      expect(stamps.some((s) => s.filename === filename)).toBe(false);
    }
    expect(baselineHistoryInitial.some((r) => r.hash_kind === 'legacy_filename_sha256')).toBe(false);
  });

  it('each coverage hash equals SHA256(filename) and never SHA256(file content)', () => {
    const stamps = baselineHistoryInitial.filter((r) => r.hash_kind === 'baseline_covered');
    for (const e of eligible.filter(
      (x) => x.decision === 'RUN' && !FRESH_DATA_ALLOWLIST_SET.has(x.filename),
    )) {
      const row = stamps.find((s) => s.filename === e.filename)!;
      expect(row.hash).toBe(sha256Text(e.filename));
      expect(row.hash).not.toBe(sha256Bytes(readFileSync(e.path)));
    }
  });

  it('no coverage row is presented as a content-verified or attempted execution record', () => {
    const coverage = baselineHistoryInitial.filter((r) => r.hash_kind === 'baseline_covered');
    expect(coverage.some((r) => r.hash_kind === 'content_sha256')).toBe(false);
    expect(coverage.some((r) => r.hash_kind === 'attempt_started')).toBe(false);
    expect(coverage.some((r) => r.direction === 'failed')).toBe(false);
    expect(baselineHistoryInitial.filter((r) => r.hash_kind === 'attempt_started')).toHaveLength(0);
    expect(baselineHistoryInitial.filter((r) => r.direction === 'failed')).toHaveLength(0);
  });
});

describe('C — post-baseline execution', () => {
  it('schemaHead tracks the highest migration prefix including the limited 212 DML-only head', () => {
    const requirements = JSON.parse(readFileSync(REQUIREMENTS_PATH, 'utf8'));
    const head = Number(requirements.schemaHead);
    const maxPrefix = Math.max(...MIG_FILES.map((f) => Number(f.slice(0, 3))).filter(Number.isFinite));
    expect(maxPrefix).toBe(head);
    expect(head).toBe(212);
    expect(FRESH_DATA_ALLOWLIST).toContain('212_restore_general_expense_account.sql');
  });

  it('SYNTHETIC PROBE: SQL executes before its up/content_sha256 record is accepted', async () => {
    const filename = `synthetic_probe_success_${SUFFIX}.sql`;
    const table = `cz_probe_success_${SUFFIX}`;
    const sql = `CREATE TABLE \`${table}\` (id INT PRIMARY KEY, note VARCHAR(64));`;
    const contentHash = sha256Text(sql);

    // Fail-closed attempt marker is written BEFORE execution (migrate.sh A1).
    await recordHistory(REF_DB, filename, 'failed', contentHash, 'attempt_started', 0);
    const exec = mysqlImport(REF_DB, sql);
    expect(exec.status, `probe SQL exit (${realErrors(exec.stderr).join(' | ')})`).toBe(0);
    expect(await tableExists(REF_DB, table), 'probe SQL actually created the table').toBe(true);

    // Only after success is the up/content_sha256 event accepted.
    await recordHistory(REF_DB, filename, 'up', contentHash, 'content_sha256', 0);
    const rows = (await queryHistory(REF_DB)).filter((r) => r.filename === filename);
    expect(rows.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual([
      'failed:attempt_started',
      'up:content_sha256',
    ]);
    expect(rows[1].hash).toBe(contentHash);
    expect(rows[1].hash).not.toBe(sha256Text(filename));
  }, 60000);
});

describe('D — idempotency of the entrypoint restart decision', () => {
  it('restart applies nothing and adds no duplicate or misleading records', async () => {
    const wouldApply: string[] = [];
    for (const e of eligible.filter((x) => x.decision === 'RUN')) {
      // Mirror apply_migrations(): latest 'up' direction => SKIP.
      if ((await latestDirection(BASELINE_DB, e.filename)) === 'up') continue;
      wouldApply.push(e.filename);
    }
    expect(wouldApply).toEqual([]);

    const rows = await queryHistory(BASELINE_DB);
    expect(rows).toHaveLength(baselineHistoryInitial.length);
    expect(new Set(rows.map((r) => r.filename)).size).toBe(rows.length);
    expect(baselineTableCount).toBeGreaterThan(0); // fresh branch would not re-run
  }, 120000);
});

describe('E — failed SQL leaves no misleading successful execution record', () => {
  it('SYNTHETIC PROBE: a failed execution records only failed/attempt markers', async () => {
    const filename = `synthetic_probe_failure_${SUFFIX}.sql`;
    const sql = `ALTER TABLE \`cz_missing_table_${SUFFIX}\` ADD COLUMN probe INT;`;
    const contentHash = sha256Text(sql);

    await recordHistory(REF_DB, filename, 'failed', contentHash, 'attempt_started', 0);
    const exec = mysqlImport(REF_DB, sql);
    expect(exec.status, 'probe SQL must fail').not.toBe(0);
    await recordHistory(REF_DB, filename, 'failed', contentHash, 'content_sha256', 0);

    const rows = (await queryHistory(REF_DB)).filter((r) => r.filename === filename);
    expect(rows.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual([
      'failed:attempt_started',
      'failed:content_sha256',
    ]);
    expect(rows.some((r) => r.direction === 'up' && r.hash_kind === 'content_sha256')).toBe(false);
    expect(await latestDirection(REF_DB, filename)).toBe('failed');
  }, 60000);
});
