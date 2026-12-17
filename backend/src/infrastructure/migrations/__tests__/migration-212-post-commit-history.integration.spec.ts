import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';
import {
  applyTestProcessEnv,
  startContainers,
  stopContainers,
  type TestContext,
} from '../../../tests/helpers/integration-setup.js';
import { projectRoot } from './migration-guard-test-helper.js';

const MIGRATIONS_DIR = resolve(projectRoot, 'database', 'migrations');
const MIGRATION_NAME = '212_restore_general_expense_account.sql';
const MIGRATION_212_PATH = join(MIGRATIONS_DIR, MIGRATION_NAME);
const TARGET_PAIRS: Array<{ event: string; concept: string; code: '5200' | '5270' }> = [
  { event: 'referee_payout', concept: 'referee_expense', code: '5200' },
  { event: 'provider_payout', concept: 'provider_expense', code: '5200' },
  { event: 'booking_coach_payout', concept: 'coach_expense', code: '5270' },
  { event: 'booking_coach_recovery', concept: 'coach_expense', code: '5270' },
  { event: 'booking_coach_reversal', concept: 'coach_expense', code: '5270' },
];

const TEMP_DB_RE = /^cz_m212pc_[a-z0-9_]+$/;

function assertTempDb(name: string): void {
  if (!TEMP_DB_RE.test(name)) {
    throw new Error(`Refusing temp DB operation outside allowlist: "${name}"`);
  }
}

function mysqlRun(
  ctx: TestContext,
  sql: string,
  database?: string,
): { status: number; stdout: string; stderr: string } {
  if (database !== undefined) assertTempDb(database);
  const mysqlBin = process.env.MYSQL_BIN ?? 'mysql';
  const args = ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser];
  if (database !== undefined) args.push(database);
  const r = spawnSync(mysqlBin, args, {
    input: sql,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, MYSQL_PWD: ctx.mysqlPassword },
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

let ctx: TestContext;
let admin: mysql.Connection;

beforeAll(async () => {
  ctx = await startContainers();
  applyTestProcessEnv(ctx);
  admin = await mysql.createConnection({
    host: ctx.mysqlHost,
    port: ctx.mysqlPort,
    user: ctx.mysqlUser,
    password: ctx.mysqlPassword,
  });
}, 180000);

afterAll(async () => {
  await admin?.end().catch(() => undefined);
  await stopContainers();
}, 30000);

describe('migration 212 post-COMMIT history write failure', () => {
  it('preserves attempt_started, blocks automatic re-execution, and supports append-only reconciliation', async () => {
    const suffix = `${Date.now().toString(36)}_${process.pid.toString(36)}_${randomBytes(3).toString('hex')}`.toLowerCase();
    const runnerDb = `cz_m212pc_${suffix}`;
    assertTempDb(runnerDb);

    const query = async (sql: string, params: unknown[] = []): Promise<any[]> => {
      assertTempDb(runnerDb);
      const [rows] = await admin.query(sql, params);
      return rows as any[];
    };

    const historyRows = () => query(
      `SELECT id, filename, direction, hash, hash_kind
         FROM \`${runnerDb}\`.migration_history
        WHERE filename = ?
        ORDER BY id`,
      [MIGRATION_NAME],
    );

    const stateSnapshot = async () => ({
      account5200: await query(
        `SELECT id, code, name, type, normal_side, parent_id, is_system, is_active, description
           FROM \`${runnerDb}\`.chart_of_accounts
          WHERE organisation_id IS NULL AND code = '5200'
          ORDER BY id`,
      ),
      mappings: await query(
        `SELECT id, event_type, concept, account_id, is_active
           FROM \`${runnerDb}\`.accounting_event_mapping_lines
          WHERE organisation_id IS NULL
            AND (
              (event_type = 'referee_payout' AND concept = 'referee_expense')
              OR (event_type = 'provider_payout' AND concept = 'provider_expense')
              OR (event_type = 'booking_coach_payout' AND concept = 'coach_expense')
              OR (event_type = 'booking_coach_recovery' AND concept = 'coach_expense')
              OR (event_type = 'booking_coach_reversal' AND concept = 'coach_expense')
            )
          ORDER BY id`,
      ),
    });

    try {
      const created = await admin.query(
        `CREATE DATABASE \`${runnerDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
      expect(created).toBeTruthy();

      const baselineSql = readFileSync(resolve(projectRoot, 'database/baseline/001_courtzon_v3.sql'), 'utf8');
      const baselineImport = mysqlRun(ctx, baselineSql, runnerDb);
      expect([0, 1]).toContain(baselineImport.status);

      for (const file of ['099_coa_hierarchy.sql', '118_l4_default_catalog.sql']) {
        const r = mysqlRun(ctx, readFileSync(join(MIGRATIONS_DIR, file), 'utf8'), runnerDb);
        expect(r.status, `${file}: ${r.stderr}`).toBe(0);
      }

      const historyDdl = mysqlRun(
        ctx,
        `CREATE TABLE migration_history (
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
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
        runnerDb,
      );
      expect(historyDdl.status, historyDdl.stderr).toBe(0);

      const allMigrationFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
      const stampRows = allMigrationFiles
        .filter((name) => name !== MIGRATION_NAME)
        .map((name) => `('${name}', 'up', SHA2('${name}', 256), 'baseline_covered', 0)`)
        .join(',\n');
      const stampRes = mysqlRun(
        ctx,
        `INSERT INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ${stampRows};`,
        runnerDb,
      );
      expect(stampRes.status, stampRes.stderr).toBe(0);

      const triggerRes = mysqlRun(
        ctx,
        `DELIMITER $$
CREATE TRIGGER cz_mig212_fail_up_history
BEFORE INSERT ON migration_history
FOR EACH ROW
BEGIN
  IF NEW.filename = '${MIGRATION_NAME}'
     AND NEW.direction = 'up'
     AND NEW.hash_kind = 'content_sha256' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'test injection: post-COMMIT up history write failure';
  END IF;
END$$
DELIMITER ;
`,
        runnerDb,
      );
      expect(triggerRes.status, triggerRes.stderr).toBe(0);

      const env = {
        ...process.env,
        COURTZON_MIGRATION_ENV: 'local',
        DB_HOST: ctx.mysqlHost,
        DB_PORT: String(ctx.mysqlPort),
        DB_USER: ctx.mysqlUser,
        DB_PASSWORD: ctx.mysqlPassword,
        DB_NAME: runnerDb,
      };
      const migrateJs = resolve(projectRoot, 'backend/scripts/migrate.js');

      // 1) SQL commits, but writing up/content_sha256 history fails.
      const first = spawnSync(process.execPath, [migrateJs], {
        cwd: projectRoot,
        env,
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(first.status).not.toBe(0);
      const firstOut = `${first.stdout}\n${first.stderr}`;
      expect(firstOut).toContain('applied successfully but the up event could not be recorded');

      const expectedHash = createHash('sha256').update(readFileSync(MIGRATION_212_PATH)).digest('hex');
      const rowsAfterFirst = await historyRows();
      expect(rowsAfterFirst.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual(['failed:attempt_started']);
      expect(rowsAfterFirst[0].hash).toBe(expectedHash);

      // Committed DML state is present exactly once.
      const firstState = await stateSnapshot();
      expect(firstState.account5200).toHaveLength(1);
      expect(firstState.account5200[0]).toMatchObject({
        code: '5200',
        name: 'General Expense',
        type: 'expense',
        normal_side: 'debit',
        is_system: 1,
        is_active: 1,
        description: 'Platform-global general expense for provider, referee and coaching payouts',
      });
      const parentRows = await query(
        `SELECT p.code AS parent_code FROM \`${runnerDb}\`.chart_of_accounts c
           JOIN \`${runnerDb}\`.chart_of_accounts p ON p.id = c.parent_id
          WHERE c.organisation_id IS NULL AND c.code = '5200'`,
      );
      expect(parentRows).toHaveLength(1);
      expect(parentRows[0].parent_code).toBe('EXPENSES-GENERAL');
      expect(firstState.mappings).toHaveLength(5);
      for (const row of firstState.mappings) expect(Number(row.is_active)).toBe(1);
      for (const pair of TARGET_PAIRS) {
        const rows = await query(
          `SELECT coa.code, ael.is_active
             FROM \`${runnerDb}\`.accounting_event_mapping_lines ael
             JOIN \`${runnerDb}\`.chart_of_accounts coa ON coa.id = ael.account_id
            WHERE ael.organisation_id IS NULL AND ael.event_type = ? AND ael.concept = ?`,
          [pair.event, pair.concept],
        );
        expect(rows, `${pair.event}/${pair.concept}`).toHaveLength(1);
        expect(Number(rows[0].is_active)).toBe(1);
        expect(rows[0].code).toBe(pair.code);
      }
      const procRows = await query(
        `SELECT COUNT(*) AS count FROM information_schema.ROUTINES
          WHERE ROUTINE_SCHEMA = ? AND ROUTINE_NAME = 'migration_212'`,
        [runnerDb],
      );
      expect(Number(procRows[0].count)).toBe(1);

      // 2) Remove trigger and re-run: automatic re-execution must be refused.
      const dropTrigger = mysqlRun(ctx, 'DROP TRIGGER IF EXISTS cz_mig212_fail_up_history;', runnerDb);
      expect(dropTrigger.status, dropTrigger.stderr).toBe(0);
      const second = spawnSync(process.execPath, [migrateJs], {
        cwd: projectRoot,
        env,
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(second.status).not.toBe(0);
      const secondOut = `${second.stdout}\n${second.stderr}`;
      expect(secondOut).toContain('STOP 212_restore_general_expense_account.sql');
      const rowsAfterSecond = await historyRows();
      expect(rowsAfterSecond.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual(['failed:attempt_started']);
      expect(await stateSnapshot()).toEqual(firstState);

      // 3) Manual append-only reconciliation preserves the historical failed row.
      await query(
        `INSERT INTO \`${runnerDb}\`.migration_history
           (filename, direction, hash, hash_kind, execution_ms)
         VALUES (?, 'up', ?, 'content_sha256', 0)`,
        [MIGRATION_NAME, expectedHash],
      );
      const rowsAfterReconcile = await historyRows();
      expect(rowsAfterReconcile.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual([
        'failed:attempt_started',
        'up:content_sha256',
      ]);
      expect(rowsAfterReconcile[0].id).toBe(rowsAfterFirst[0].id);
      expect(rowsAfterReconcile[0].hash).toBe(expectedHash);
      expect(rowsAfterReconcile[1].hash).toBe(expectedHash);
      expect(await stateSnapshot()).toEqual(firstState);

      // 4) Subsequent runner invocation skips without executing SQL.
      const third = spawnSync(process.execPath, [migrateJs], {
        cwd: projectRoot,
        env,
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(third.status, `${third.stdout}\n${third.stderr}`).toBe(0);
      const thirdOut = `${third.stdout}\n${third.stderr}`;
      expect(thirdOut).toContain('SKIP 212_restore_general_expense_account.sql');
      const rowsAfterThird = await historyRows();
      expect(rowsAfterThird.map((r) => `${r.direction}:${r.hash_kind}`)).toEqual([
        'failed:attempt_started',
        'up:content_sha256',
      ]);
      expect(await stateSnapshot()).toEqual(firstState);
    } finally {
      try {
        assertTempDb(runnerDb);
        await admin.query(`DROP DATABASE IF EXISTS \`${runnerDb}\``);
      } catch {
        /* ignore cleanup errors from best-effort temporary DB removal */
      }
    }
  }, 300000);
});
