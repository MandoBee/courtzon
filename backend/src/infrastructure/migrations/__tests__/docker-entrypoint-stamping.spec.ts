// ============================================================================
// CZ-022 / B36 — Docker entrypoint fresh-boot stamping (NO DATABASE).
//
// Executes the REAL stamping block extracted from backend/docker-entrypoint.sh
// between its CZ-022 sentinels, against a mocked `_MIGRATION_MYSQL` client and
// the REAL migration-guard.sh. No DB connection, no SQL operation, no Docker command.
//
// The mock records every SQL statement the entrypoint would send and returns
// canned `COUNT(*)` / provenance values, which makes provenance, coverage vs
// execution, guard filtering, idempotency, legacy preservation and fail-closed
// behaviour directly observable without touching any database.
// ============================================================================
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findShell, projectRoot, GUARD_SCRIPT } from './migration-guard-test-helper.js';

const ENTRYPOINT = join(projectRoot, 'backend', 'docker-entrypoint.sh');
const MIGRATE_SH = join(projectRoot, 'scripts', 'migrate.sh');
const BEGIN = '# CZ-022:FRESH_STAMP_BEGIN';
const END = '# CZ-022:FRESH_STAMP_END';
const DATA_BEGIN = '# CZ-FRESH_DATA_MIGRATIONS_BEGIN';
const DATA_END = '# CZ-FRESH_DATA_MIGRATIONS_END';
const FRESH_DATA_ALLOWLIST = [
  '099_coa_hierarchy.sql',
  '118_l4_default_catalog.sql',
  '212_restore_general_expense_account.sql',
];

const BASELINE_SQL = '-- fixture baseline (content fingerprint is computed from these bytes)\nCREATE TABLE fixture (id INT);\n';
const SAFE_MIGRATION = '-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE\nSELECT 1;\n';
const LOCAL_MIGRATION = '-- COURTZON_MIGRATION_ENV: LOCAL_DOCKER_ONLY\nSELECT 2;\n';

const bashPath = (p: string): string => p.replace(/\\/g, '/');
const shell = findShell();

let source: string;
let block: string;
let dataBlock: string;
let workRoot: string;
let fixtureBaseline: string;
let fixtureMigrations: string;
let baselineContentHash: string;

// Mock mariadb client. Logs every invocation, then answers only the two read
// queries the entrypoint issues; writes (INSERT/CREATE) are recorded, never run.
const MYSQL_STUB = String.raw`
cz_mock_mysql() {
  printf '%s\n' "$*" >> "$CZ_CALL_LOG"
  _cz_sql=''
  _cz_prev=''
  for _cz_arg in "$@"; do
    if [ "$_cz_prev" = '-e' ]; then _cz_sql="$_cz_arg"; fi
    _cz_prev="$_cz_arg"
  done
  case "$_cz_sql" in
    'SELECT COUNT(*) FROM migration_history WHERE filename='*)
      _cz_name=$(printf '%s' "$_cz_sql" | sed -n "s/.*filename='\([^']*\)'.*/\1/p")
      _cz_count=$(grep -F "$_cz_name" "$CZ_COUNTS" 2>/dev/null | head -n 1 | cut -f2)
      [ -n "$_cz_count" ] || _cz_count=0
      printf '%s\n' "$_cz_count"
      ;;
    'SELECT CONCAT(hash,'*)
      printf '%s\n' "$CZ_PROVENANCE"
      ;;
  esac
  return 0
}
`;

interface RunOptions {
  env?: 'local' | 'production' | 'unknown';
  counts?: Record<string, number>;
  provenance?: string;
  baselineFile?: string;
  migrationsDir?: string;
}

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
  calls: string;
}

function runBlock(options: RunOptions = {}): RunResult {
  const runDir = mkdtempSync(join(tmpdir(), 'cz-cz022-run-'));
  try {
    const callLog = join(runDir, 'calls.log');
    const countsFile = join(runDir, 'counts.tsv');
    const counts = options.counts ?? {};
    writeFileSync(
      countsFile,
      Object.entries(counts).map(([name, count]) => `${name}\t${count}`).join('\n') + '\n',
      'utf8',
    );

    // Only the two hardcoded container paths are substituted; all other source
    // lines are executed exactly as shipped.
    const localBlock = block
      .replace(/\/app\/database\/baseline\/001_courtzon_v3\.sql/g, bashPath(options.baselineFile ?? fixtureBaseline))
      .replace(/\/app\/database\/migrations/g, bashPath(options.migrationsDir ?? fixtureMigrations));

    const scriptPath = join(runDir, 'block.sh');
    writeFileSync(
      scriptPath,
      [
        'set -e',
        `source "${bashPath(GUARD_SCRIPT)}"`,
        'DB_NAME=cz022_stub',
        `CZ_CALL_LOG="${bashPath(callLog)}"`,
        `CZ_COUNTS="${bashPath(countsFile)}"`,
        `CZ_PROVENANCE="${options.provenance ?? `${baselineContentHash}|content_sha256`}"`,
        MYSQL_STUB,
        '_MYSQL() { cz_mock_mysql "$@"; }',
        '_MIGRATION_MYSQL() { cz_mock_mysql "$@"; }',
        localBlock,
        '',
      ].join('\n'),
      'utf8',
    );

    const env = { ...process.env };
    if (options.env === 'unknown') delete env.COURTZON_MIGRATION_ENV;
    else env.COURTZON_MIGRATION_ENV = options.env ?? 'local';

    const r = spawnSync(shell, [bashPath(scriptPath)], {
      env,
      encoding: 'utf8',
      timeout: 60000,
    });
    return {
      status: r.status ?? -1,
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
      calls: existsSync(callLog) ? readFileSync(callLog, 'utf8') : '',
    };
  } finally {
    rmSync(runDir, { recursive: true, force: true });
  }
}

function inserts(calls: string): string[] {
  return calls.split('\n').filter((line) => line.includes('INSERT IGNORE INTO migration_history'));
}

beforeAll(() => {
  source = readFileSync(ENTRYPOINT, 'utf8');
  const beginIdx = source.indexOf(BEGIN);
  const endIdx = source.indexOf(END);
  if (beginIdx < 0 || endIdx < beginIdx) {
    throw new Error('CZ-022 sentinels missing from backend/docker-entrypoint.sh');
  }
  block = source.slice(beginIdx + BEGIN.length, endIdx);

  const dataBeginIdx = source.indexOf(DATA_BEGIN);
  const dataEndIdx = source.indexOf(DATA_END);
  if (dataBeginIdx < 0 || dataEndIdx < dataBeginIdx) {
    throw new Error('CZ-FRESH_DATA_MIGRATIONS sentinels missing from backend/docker-entrypoint.sh');
  }
  dataBlock = source.slice(dataBeginIdx + DATA_BEGIN.length, dataEndIdx);

  workRoot = mkdtempSync(join(tmpdir(), 'cz-cz022-ep-'));
  fixtureBaseline = join(workRoot, '001_courtzon_v3.sql');
  writeFileSync(fixtureBaseline, BASELINE_SQL, 'utf8');
  chmodSync(fixtureBaseline, 0o644);
  baselineContentHash = createHash('sha256').update(BASELINE_SQL, 'utf8').digest('hex');

  fixtureMigrations = join(workRoot, 'migrations');
  mkdirSync(fixtureMigrations);
  writeFileSync(join(fixtureMigrations, '001_safe.sql'), SAFE_MIGRATION, 'utf8');
  writeFileSync(join(fixtureMigrations, '002_local.sql'), LOCAL_MIGRATION, 'utf8');
  writeFileSync(join(fixtureMigrations, '003_safe.sql'), SAFE_MIGRATION, 'utf8');
});

afterAll(() => {
  if (workRoot) rmSync(workRoot, { recursive: true, force: true });
});

describe('CZ-022 entrypoint stamping — source-level contract', () => {
  it('records baseline provenance and no longer emits a legacy execution-style stamp', () => {
    expect(source).toContain(BEGIN);
    expect(source).toContain(END);
    expect(block).toContain("'baseline/001_courtzon_v3.sql'");
    expect(block).toContain("'content_sha256'");
    expect(block).toContain("'baseline_covered'");
    expect(source).not.toContain('legacy_filename_sha256');
  });

  it('stamping block never pipes a migration SQL file into the client and explicitly excludes the allowlist', () => {
    // The baseline is imported earlier; this stamping block must only stamp history.
    expect(block).not.toContain('< "$f"');
    expect(block).not.toContain('< /app/database/migrations');
    expect(block).not.toContain('mysql $MYSQL <');
    for (const filename of FRESH_DATA_ALLOWLIST) {
      expect(block).toContain(filename);
    }
    expect(dataBlock).toContain('_MIGRATION_MYSQL "$DB_NAME" < "$_CZ_MIG_FILE"');
  });

  it('the new hash_kind is supported by the existing schema and generic consumer branch', () => {
    const migrate = readFileSync(MIGRATE_SH, 'utf8');
    expect(migrate).toContain("hash_kind VARCHAR(32) NOT NULL DEFAULT 'unknown'");
    expect(migrate).toContain("local baseline_name='baseline/001_courtzon_v3.sql'");
    const classify = migrate.slice(
      migrate.indexOf('classify_applied_checksum()'),
      migrate.indexOf('verify_applied_hashes()'),
    );
    expect(classify).toContain('*)'); // generic branch handles baseline_covered
    expect(classify).toContain('checksum_filename_sha256'); // SHA2(filename) validates
  });
});

describe('CZ-022 entrypoint stamping — executed block (mocked client)', () => {
  it('1. baseline provenance is the content fingerprint of the exact artifact', () => {
    const r = runBlock();
    expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
    expect(r.calls).toContain('SELECT CONCAT(hash,');

    const rows = inserts(r.calls);
    const baseline = rows.find((line) => line.includes('baseline/001_courtzon_v3.sql'));
    expect(baseline).toBeDefined();
    expect(baseline).toContain(`'${baselineContentHash}'`);
    expect(baseline).toContain("'content_sha256'");
    expect(baseline).toContain("'up'");
    expect(baseline).not.toContain('SHA2(');
  }, 30_000); // two spawned shell blocks exceed the 5s default on Windows

  it('2. baseline-covered files are distinguishable from SQL-executed migrations', () => {
    const rows = inserts(runBlock().calls).filter(
      (line) => !line.includes('baseline/001_courtzon_v3.sql'),
    );
    expect(rows).toHaveLength(3);
    for (const line of rows) {
      expect(line).toContain("'baseline_covered'");
      expect(line).toContain("SHA2('");
      expect(line).toContain("'up'");
      expect(line).toContain(', 0)'); // execution_ms: no SQL was executed
      expect(line).not.toContain('content_sha256');
      expect(line).not.toContain('legacy_filename_sha256');
    }
  });

  it('3. a filename-derived stamp is never labelled as executed SQL', () => {
    const rows = inserts(runBlock().calls);
    for (const line of rows.filter((l) => l.includes("'baseline_covered'"))) {
      // The stored hash must be produced by SHA2('<filename>', 256) in SQL,
      // never by a content hash of the migration file.
      expect(line).toMatch(/SHA2\('\d{3}_[A-Za-z0-9_]+\.sql', 256\)/);
    }
    const executed = rows.filter((l) => l.includes("'content_sha256'"));
    expect(executed).toHaveLength(1);
    expect(executed[0]).toContain('baseline/001_courtzon_v3.sql');
  });

  it('4. guard policy still decides which files are stamped', () => {
    const production = runBlock({ env: 'production' });
    expect(production.status, production.stderr).toBe(0);
    const prodRows = inserts(production.calls);
    expect(prodRows).toHaveLength(3); // baseline + two PRODUCTION_SAFE files
    expect(prodRows.some((line) => line.includes('002_local.sql'))).toBe(false);

    const local = runBlock({ env: 'local' });
    expect(local.status, local.stderr).toBe(0);
    expect(inserts(local.calls).some((line) => line.includes('002_local.sql'))).toBe(true);
  }, 30_000); // two spawned shell blocks exceed the 5s default on Windows

  it('5. repeated execution is idempotent — no duplicate or misleading rows', () => {
    const counts: Record<string, number> = {
      'baseline/001_courtzon_v3.sql': 1,
      '001_safe.sql': 1,
      '002_local.sql': 1,
      '003_safe.sql': 1,
    };
    const r = runBlock({ counts, env: 'local' });
    expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
    expect(inserts(r.calls)).toHaveLength(0);
    expect(r.stdout).toContain('already recorded; preserving existing history');
  });

  it('6. existing legacy/failed records are preserved, never rewritten or upgraded', () => {
    const r = runBlock({ counts: { '001_safe.sql': 3 }, env: 'local' });
    expect(r.status, r.stderr).toBe(0);
    const rows = inserts(r.calls);
    expect(rows.some((line) => line.includes('001_safe.sql'))).toBe(false);
    expect(rows.some((line) => line.includes('003_safe.sql'))).toBe(true);
    // No state-changing statement other than guarded INSERTs is ever emitted.
    expect(r.calls).not.toMatch(/\b(UPDATE|DELETE|REPLACE|DROP|TRUNCATE|ALTER)\b/i);
  });

  it('7. fails closed when the baseline artifact cannot be proven', () => {
    const missing = runBlock({ baselineFile: join(workRoot, 'does-not-exist.sql') });
    expect(missing.status).not.toBe(0);
    expect(inserts(missing.calls)).toHaveLength(0);
    expect(missing.stderr).toContain('baseline artifact missing');
  });

  it('8. fails closed when the stored provenance cannot be verified', () => {
    const r = runBlock({ provenance: `${'0'.repeat(64)}|content_sha256` });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('baseline provenance could not be verified');
  });
});

interface DataRunOptions {
  overrides?: Record<string, string | null>;
  failMarker?: string;
}

function runDataBlock(options: DataRunOptions = {}): RunResult & { dir: string } {
  const runDir = mkdtempSync(join(tmpdir(), 'cz-fresh-data-'));
  const migrationsDir = join(runDir, 'migrations');
  mkdirSync(migrationsDir);
  const defaultFiles: Record<string, string> = {
    '099_coa_hierarchy.sql': '-- fixture marker: 099\n-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE\nSELECT 1;\n',
    '118_l4_default_catalog.sql': '-- fixture marker: 118\n-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE\nSELECT 1;\n',
    '212_restore_general_expense_account.sql': '-- fixture marker: 212\n-- COURTZON_MIGRATION_ENV: PRODUCTION_SAFE\nSELECT 1;\n',
  };
  for (const [name, content] of Object.entries(defaultFiles)) {
    if (options.overrides && Object.prototype.hasOwnProperty.call(options.overrides, name)) {
      const override = options.overrides[name];
      if (override === null) continue;
      writeFileSync(join(migrationsDir, name), override, 'utf8');
    } else {
      writeFileSync(join(migrationsDir, name), content, 'utf8');
    }
  }
  if (options.failMarker) {
    const changed = readFileSync(join(migrationsDir, '118_l4_default_catalog.sql'), 'utf8')
      + `-- ${options.failMarker}\n`;
    writeFileSync(join(migrationsDir, '118_l4_default_catalog.sql'), changed, 'utf8');
  }

  const callLog = join(runDir, 'calls.log');
  const localBlock = dataBlock.replace(/\/app\/database\/migrations/g, bashPath(migrationsDir));
  const scriptPath = join(runDir, 'data-block.sh');
  writeFileSync(
    scriptPath,
    [
      'set -e',
      `source "${bashPath(GUARD_SCRIPT)}"`,
      'DB_NAME=cz022_stub',
      `CZ_CALL_LOG="${bashPath(callLog)}"`,
      String.raw`
cz_mock_data_mysql() {
  _cz_sql=''
  _cz_prev=''
  for _cz_arg in "$@"; do
    if [ "$_cz_prev" = '-e' ]; then _cz_sql="$_cz_arg"; fi
    _cz_prev="$_cz_arg"
  done
  if [ -n "$_cz_sql" ]; then
    printf 'SQL:%s\n' "$_cz_sql" >> "$CZ_CALL_LOG"
    return 0
  fi
  _cz_input=$(cat)
  printf 'EXEC:%s:%s\n' "$*" "$_cz_input" >> "$CZ_CALL_LOG"
  case "$_cz_input" in
    *CZ_FAIL_EXECUTION*) return 7 ;;
  esac
  return 0
}
_MIGRATION_MYSQL() { cz_mock_data_mysql "$@"; }
`,
      localBlock,
      '',
    ].join('\n'),
    'utf8',
  );

  const env = { ...process.env, COURTZON_MIGRATION_ENV: 'local' };
  const r = spawnSync(shell, [bashPath(scriptPath)], {
    env,
    encoding: 'utf8',
    timeout: 60000,
  });
  return {
    status: r.status ?? -1,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    calls: existsSync(callLog) ? readFileSync(callLog, 'utf8') : '',
    dir: runDir,
  };
}

describe('limited fresh data migration allowlist (mocked client)', () => {
  it('executes 099 -> 118 -> 212 and records attempt/content hashes, never baseline_covered', () => {
    const r = runDataBlock();
    try {
      expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
      const lines = r.calls.split('\n');
      const execLines = lines.filter((line) => line.startsWith('EXEC:'));
      expect(execLines).toHaveLength(3);
      expect(execLines[0]).toContain('-- fixture marker: 099');
      expect(execLines[1]).toContain('-- fixture marker: 118');
      expect(execLines[2]).toContain('-- fixture marker: 212');
      const sqlLines = lines.filter((line) => line.startsWith('SQL:'));
      const attempts = sqlLines.filter((line) => line.includes("'attempt_started'"));
      const ups = sqlLines.filter((line) => line.includes("'content_sha256'") && line.includes("'up'"));
      expect(attempts).toHaveLength(3);
      expect(ups).toHaveLength(3);
      expect(sqlLines.some((line) => line.includes('baseline_covered'))).toBe(false);
      for (const filename of FRESH_DATA_ALLOWLIST) {
        expect(ups.some((line) => line.includes(`'${filename}'`) && /'[0-9a-f]{64}'/.test(line))).toBe(true);
      }
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });

  it('fails closed when an allowlisted migration is missing', () => {
    const r = runDataBlock({ overrides: { '118_l4_default_catalog.sql': null } });
    try {
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('required fresh data migration missing');
      expect(r.calls.split('\n').filter((line) => line.startsWith('EXEC:'))).toHaveLength(1);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });

  it('fails closed before execution when classification is not PRODUCTION_SAFE', () => {
    const r = runDataBlock({
      overrides: {
        '099_coa_hierarchy.sql': '-- COURTZON_MIGRATION_ENV: LOCAL_DOCKER_ONLY\nSELECT 2;\n',
      },
    });
    try {
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('is not PRODUCTION_SAFE');
      expect(r.calls.split('\n').some((line) => line.startsWith('EXEC:'))).toBe(false);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });

  it('records failed content_sha256 on execution failure and does not execute later migrations', () => {
    const r = runDataBlock({ failMarker: 'CZ_FAIL_EXECUTION' });
    try {
      expect(r.status).not.toBe(0);
      const sqlLines = r.calls.split('\n').filter((line) => line.startsWith('SQL:'));
      expect(sqlLines.some((line) => line.includes("'118_l4_default_catalog.sql'") && line.includes("'failed'") && line.includes("'content_sha256'"))).toBe(true);
      expect(sqlLines.some((line) => line.includes("'118_l4_default_catalog.sql'") && line.includes("'up'"))).toBe(false);
      expect(r.calls.split('\n').filter((line) => line.startsWith('EXEC:'))).toHaveLength(2);
    } finally {
      rmSync(r.dir, { recursive: true, force: true });
    }
  });
});
