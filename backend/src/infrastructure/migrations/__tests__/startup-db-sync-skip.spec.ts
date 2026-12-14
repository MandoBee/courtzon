// ============================================================================
// Startup DB-sync opt-out contract — NO DATABASE, NO DOCKER, NO MIGRATIONS.
//
// Executes the REAL startup-sync block extracted from backend/docker-entrypoint.sh
// with a mocked mariadb client and a stubbed `node` command. The canonical
// migration runner is never started; calls are only recorded. This locks the
// single authoritative gate for both skip=1 and the default (skip=0/unset).
// ============================================================================
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findShell, projectRoot } from './migration-guard-test-helper.js';
import {
  STARTUP_DB_SYNC_SKIP_ENV_VAR,
  STARTUP_DB_SYNC_SKIP_ENABLED_VALUE,
  isStartupDbSyncSkipped,
} from '../../../config/startup-db-sync.js';

const ENTRYPOINT = join(projectRoot, 'backend', 'docker-entrypoint.sh');
const SHELL_LIB = join(projectRoot, 'backend', 'scripts', 'startup-db-sync.sh');
const TS_CONFIG = join(projectRoot, 'backend', 'src', 'config', 'startup-db-sync.ts');
const NORMAL_SERVER = join(projectRoot, 'backend', 'src', 'normal-server.ts');
const BEGIN = '# CZ-STARTUP_DB_SYNC_BEGIN';
const END = '# CZ-STARTUP_DB_SYNC_END';

const bashPath = (p: string): string => p.replace(/\\/g, '/');
const shell = findShell();
const read = (p: string): string => readFileSync(p, 'utf8');

const entrypoint = read(ENTRYPOINT);
const shellLib = read(SHELL_LIB);
const tsConfig = read(TS_CONFIG);
const normalServer = read(NORMAL_SERVER);

const beginIdx = entrypoint.indexOf(BEGIN);
const endIdx = entrypoint.indexOf(END);
if (beginIdx < 0 || endIdx < beginIdx) {
  throw new Error('Startup DB-sync sentinels missing from backend/docker-entrypoint.sh');
}
const block = entrypoint.slice(beginIdx + BEGIN.length, endIdx);

interface RunOptions {
  skip?: string;
  tableCount?: string;
  roleSync?: string;
}

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
  calls: string;
}

function runBlock(options: RunOptions = {}): RunResult {
  const runDir = mkdtempSync(join(tmpdir(), 'cz-startup-sync-'));
  try {
    const callLog = join(runDir, 'calls.log');
    const scriptPath = join(runDir, 'block.sh');

    // Replace only the real migration-client definition with a recording stub.
    // All other shipped entrypoint lines are executed as they appear between sentinels.
    const localBlock = block
      .replace(/^[ \t]*_MIGRATION_MYSQL\(\) \{[\s\S]*?^[ \t]*\}[ \t]*\r?\n/m, '')
      .replace(/^_MYSQL=.*$/m, '');

    const script = [
      'set -e',
      `CZ_CALL_LOG="${bashPath(callLog)}"`,
      `CZ_TABLE_COUNT="${options.tableCount ?? '333'}"`,
      'DB_NAME=cz_startup_sync_stub',
      'DB_HOST=db',
      'DB_PORT=3306',
      'DB_USER=u',
      'DB_PASSWORD=p',
      options.skip === undefined
        ? 'unset COURTZON_SKIP_STARTUP_DB_SYNC'
        : `export COURTZON_SKIP_STARTUP_DB_SYNC="${options.skip}"`,
      `export COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP="${options.roleSync ?? '0'}"`,
      `source "${bashPath(SHELL_LIB)}"`,
      // Mock mariadb client: records every invocation, answers only the
      // database-state count. Never connects to a database.
      String.raw`
cz_mock_mysql() {
  printf '%s\n' "$*" >> "$CZ_CALL_LOG"
  _cz_sql=''
  _cz_prev=''
  for _cz_arg in "$@"; do
    if [ "$_cz_prev" = '-e' ]; then _cz_sql="$_cz_arg"; fi
    _cz_prev="$_cz_arg"
  done
  case "$_cz_sql" in
    'SELECT COUNT(*) FROM information_schema.TABLES'*)
      printf '%s\n' "$CZ_TABLE_COUNT"
      ;;
    *)
      printf '%s\n' ''
      ;;
  esac
}
`,
      // Stubbed canonical runner: records the invocation; never spawns Node.
      'node() { printf "node %s\\n" "$*" >> "$CZ_CALL_LOG"; }',
      '_MIGRATION_MYSQL() { cz_mock_mysql "$@"; }',
      localBlock,
      '',
    ].join('\n');

    writeFileSync(scriptPath, script, 'utf8');
    const env = { ...process.env };
    delete env.COURTZON_SKIP_STARTUP_DB_SYNC;
    delete env.COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP;
    env.COURTZON_MIGRATION_ENV = 'production';

    const r = spawnSync(shell, [bashPath(scriptPath)], {
      env,
      encoding: 'utf8',
      timeout: 30_000,
    });
    return {
      status: r.status ?? -1,
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
      calls: existsSyncSafe(callLog),
    };
  } finally {
    rmSync(runDir, { recursive: true, force: true });
  }
}

function existsSyncSafe(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

describe('startup DB-sync skip — source contract', () => {
  it('shares one exact-value policy between shell and TypeScript', () => {
    const shellVar = shellLib.match(/STARTUP_DB_SYNC_SKIP_ENV_VAR='([^']+)'/)?.[1];
    const shellValue = shellLib.match(/STARTUP_DB_SYNC_SKIP_ENABLED_VALUE='([^']+)'/)?.[1];
    expect(shellVar).toBe(STARTUP_DB_SYNC_SKIP_ENV_VAR);
    expect(shellValue).toBe(STARTUP_DB_SYNC_SKIP_ENABLED_VALUE);
    expect(tsConfig).toContain(
      `export const STARTUP_DB_SYNC_SKIP_ENV_VAR = '${STARTUP_DB_SYNC_SKIP_ENV_VAR}';`,
    );
    expect(tsConfig).toContain(
      `export const STARTUP_DB_SYNC_SKIP_ENABLED_VALUE = '${STARTUP_DB_SYNC_SKIP_ENABLED_VALUE}';`,
    );
  });

  it('entrypoint sources the shared policy once and invokes one migration runner', () => {
    expect(entrypoint.match(/\. \/app\/scripts\/startup-db-sync\.sh/g)).toHaveLength(1);
    expect(entrypoint.match(/node \/app\/scripts\/migrate\.js/g)).toHaveLength(1);
    expect(entrypoint).not.toContain('if [ "${COURTZON_SKIP_STARTUP_DB_SYNC');
  });

  it('the single gate precedes every startup database operation', () => {
    const gateIdx = block.indexOf('if startup_db_sync_skipped; then');
    expect(gateIdx).toBeGreaterThanOrEqual(0);
    for (const marker of [
      'Checking database state...',
      'information_schema.TABLES',
      'importing baseline schema',
      'Stamping migration_history for the imported baseline...',
      'node /app/scripts/migrate.js',
      'sync-role-permissions.mjs',
    ]) {
      const markerIdx = block.indexOf(marker);
      expect(markerIdx, `marker missing: ${marker}`).toBeGreaterThanOrEqual(0);
      expect(gateIdx, `gate must precede: ${marker}`).toBeLessThan(markerIdx);
    }
  });

  it('backend bootstrap delegates to the shared helper before listening', () => {
    expect(normalServer).toContain(
      'const skipStartupDbSync = isStartupDbSyncSkipped();',
    );
    expect(normalServer).not.toContain('process.env.COURTZON_SKIP_STARTUP_DB_SYNC');
    expect(normalServer.indexOf('const skipStartupDbSync')).toBeLessThan(
      normalServer.indexOf('await app.listen({'),
    );
  });
});

describe('startup DB-sync skip — exact-value helper', () => {
  it('skips only for the literal value 1', () => {
    expect(isStartupDbSyncSkipped({})).toBe(false);
    expect(isStartupDbSyncSkipped({ [STARTUP_DB_SYNC_SKIP_ENV_VAR]: '0' })).toBe(false);
    expect(isStartupDbSyncSkipped({ [STARTUP_DB_SYNC_SKIP_ENV_VAR]: '' })).toBe(false);
    expect(isStartupDbSyncSkipped({ [STARTUP_DB_SYNC_SKIP_ENV_VAR]: 'true' })).toBe(false);
    expect(isStartupDbSyncSkipped({ [STARTUP_DB_SYNC_SKIP_ENV_VAR]: '01' })).toBe(false);
    expect(isStartupDbSyncSkipped({ [STARTUP_DB_SYNC_SKIP_ENV_VAR]: '1' })).toBe(true);
  });
});

describe('startup DB-sync skip — executed entrypoint block (mocked client)', () => {
  it('skip=1 performs no database query, import, stamp, migration or sync', () => {
    const r = runBlock({ skip: '1', tableCount: '0' });
    expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
    expect(r.stdout).toContain(
      'COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping all startup database synchronization.',
    );
    expect(r.stdout).not.toContain('Checking database state...');
    expect(r.stdout).not.toContain('Applying pending migrations via canonical runner...');
    expect(r.calls).toBe('');
  });

  it('skip=0 runs the canonical migration runner exactly once on a populated DB', () => {
    const r = runBlock({ skip: '0', tableCount: '333' });
    expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('Database has 333 tables — skipping baseline re-import.');
    expect(r.stdout).toContain('Applying pending migrations via canonical runner...');
    expect(r.stdout).toContain('Migrations complete.');
    expect(r.calls).toContain('SELECT COUNT(*) FROM information_schema.TABLES');
    expect(r.calls.match(/node \/app\/scripts\/migrate\.js/g)).toHaveLength(1);
    expect(r.calls).not.toContain('INSERT IGNORE INTO migration_history');
  });

  it('unset preserves the default skip=0 behaviour', () => {
    const r = runBlock({ tableCount: '333' });
    expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
    expect(r.stdout).not.toContain('skipping all startup database synchronization');
    expect(r.calls.match(/node \/app\/scripts\/migrate\.js/g)).toHaveLength(1);
  });
});
