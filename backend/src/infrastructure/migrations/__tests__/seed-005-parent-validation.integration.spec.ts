import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';
import {
  startContainers,
  stopContainers,
  type TestContext,
} from '../../../tests/helpers/integration-setup.js';
import { projectRoot } from './migration-guard-test-helper.js';

const SEED_005_PATH = resolve(projectRoot, 'database/seeds/005_accounting_defaults.sql');
const MIGRATIONS_DIR = resolve(projectRoot, 'database', 'migrations');
const TEMP_DB_RE = /^courtzon_seed005_[a-z0-9_]+$/;

const APPROVED_PARENTS: Array<[string, string]> = [
  ['1100', 'ASSETS-CLEARING'],
  ['1130', 'ASSETS-CLEARING'],
  ['1140', 'ASSETS-RECEIVABLES'],
  ['1150', 'ASSETS-RECEIVABLES'],
  ['1160', 'ASSETS-RECEIVABLES'],
  ['2100', 'LIABILITIES-WALLET'],
  ['2200', 'LIABILITIES-PAYABLES'],
  ['2300', 'LIABILITIES-TAX'],
  ['4100', 'REVENUE-COURT'],
  ['4200', 'REVENUE-CONTRA'],
  ['4300', 'REVENUE-CONTRA'],
  ['5100', 'EXPENSES-GENERAL'],
];

function assertTempDb(name: string): void {
  if (!TEMP_DB_RE.test(name)) throw new Error(`Refusing temp DB operation outside allowlist: "${name}"`);
}

function mysqlRun(
  ctx: TestContext,
  sql: string,
  database: string,
): { status: number; stdout: string; stderr: string } {
  assertTempDb(database);
  const mysqlBin = process.env.MYSQL_BIN ?? 'mysql';
  const r = spawnSync(
    mysqlBin,
    ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser, database],
    {
      input: sql,
      encoding: 'utf8',
      timeout: 120000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, MYSQL_PWD: ctx.mysqlPassword },
    },
  );
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

let ctx: TestContext;
let admin: mysql.Connection;

beforeAll(async () => {
  ctx = await startContainers();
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

async function createBaseDb(db: string): Promise<void> {
  assertTempDb(db);
  await admin.query(`CREATE DATABASE \`${db}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const baseline = mysqlRun(ctx, readFileSync(resolve(projectRoot, 'database/baseline/001_courtzon_v3.sql'), 'utf8'), db);
  expect([0, 1]).toContain(baseline.status);
  for (const file of ['099_coa_hierarchy.sql', '118_l4_default_catalog.sql', '212_restore_general_expense_account.sql']) {
    const r = mysqlRun(ctx, readFileSync(join(MIGRATIONS_DIR, file), 'utf8'), db);
    expect(r.status, `${file}: ${r.stderr}`).toBe(0);
  }
}

function runSeed005(db: string): { status: number; stdout: string; stderr: string } {
  return mysqlRun(ctx, readFileSync(SEED_005_PATH, 'utf8'), db);
}

async function queryDb(db: string, sql: string, params: unknown[] = []): Promise<any[]> {
  assertTempDb(db);
  const [rows] = await admin.query(sql, params);
  return rows as any[];
}

async function dropDb(db: string): Promise<void> {
  if (!TEMP_DB_RE.test(db)) return;
  await admin.query(`DROP DATABASE IF EXISTS \`${db}\``).catch(() => undefined);
}

function makeDbName(): string {
  return `courtzon_seed005_${Date.now()}_${process.pid}_${randomBytes(3).toString('hex')}`.toLowerCase();
}

describe('seed 005 parent repair validation (limited-5200)', () => {
  it('fails closed when an intended global parent is missing', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      const deleted = await queryDb(db, `SELECT id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CLEARING'`);
      expect(deleted).toHaveLength(1);
      await queryDb(db, `DELETE FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CLEARING'`);
      await queryDb(db, `UPDATE \`${db}\`.chart_of_accounts SET parent_id = NULL WHERE organisation_id IS NULL AND parent_id IS NULL`);

      const r = runSeed005(db);
      expect(r.status, 'seed must fail when parent is missing').not.toBe(0);
      const err = `${r.stdout}\n${r.stderr}`;
      expect(err).toContain('missing global parent account');
      expect(err).toContain('ASSETS-CLEARING');

      const acct = await queryDb(db, `SELECT parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'`);
      expect(acct).toHaveLength(1);
      expect(acct[0].parent_id).toBeNull();
    } finally {
      await dropDb(db);
    }
  }, 180000);

  async function insertDuplicateGlobalParent(db: string, isActive: number): Promise<void> {
    // Simulate legacy/corrupt duplicate global parent rows while keeping the
    // schema's unique scope key and triggers intact for every other row: drop
    // the triggers only around the duplicate insert and give the duplicate a
    // distinct synthetic org_code_scope value, then restore the real triggers.
    await queryDb(db, `DROP TRIGGER IF EXISTS \`${db}\`.trg_coa_org_code_scope_insert`);
    await queryDb(db, `DROP TRIGGER IF EXISTS \`${db}\`.trg_coa_org_code_scope_update`);
    await queryDb(db, `INSERT INTO \`${db}\`.chart_of_accounts
      (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description, org_code_scope)
      SELECT NULL, code, name, type, normal_side, parent_id, is_system, ?, description, 'dup-${isActive}:ASSETS-CLEARING'
        FROM \`${db}\`.chart_of_accounts
       WHERE organisation_id IS NULL AND code = 'ASSETS-CLEARING'
       LIMIT 1`, [isActive]);
    await queryDb(db, `CREATE TRIGGER \`${db}\`.trg_coa_org_code_scope_insert
      BEFORE INSERT ON \`${db}\`.chart_of_accounts FOR EACH ROW
      SET NEW.org_code_scope = CONCAT(COALESCE(NEW.organisation_id, 0), ':', NEW.code)`);
    await queryDb(db, `CREATE TRIGGER \`${db}\`.trg_coa_org_code_scope_update
      BEFORE UPDATE ON \`${db}\`.chart_of_accounts FOR EACH ROW
      SET NEW.org_code_scope = CONCAT(COALESCE(NEW.organisation_id, 0), ':', NEW.code)`);
    const duplicates = await queryDb(db, `SELECT COUNT(*) AS count FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CLEARING'`);
    expect(Number(duplicates[0].count)).toBe(2);
  }

  it('fails closed when multiple active global parent rows match the intended parent code', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      await insertDuplicateGlobalParent(db, 1);

      const r = runSeed005(db);
      expect(r.status).not.toBe(0);
      const err = `${r.stdout}\n${r.stderr}`;
      expect(err).toContain('non-unique global parent account');
      expect(err).toContain('ASSETS-CLEARING');

      // Transactional rollback: the earlier 1120 repair must not persist.
      const acct1120 = await queryDb(db, `SELECT parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '1120'`);
      expect(acct1120).toHaveLength(1);
      expect(acct1120[0].parent_id).toBeNull();
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('rejects a non-unique global parent code even when one duplicate is inactive', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      await insertDuplicateGlobalParent(db, 0);

      const r = runSeed005(db);
      expect(r.status).not.toBe(0);
      expect(`${r.stdout}\n${r.stderr}`).toContain('non-unique global parent account');
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('preserves an existing correct non-null parent ID unchanged', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      const parent = await queryDb(db, `SELECT id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CLEARING'`);
      expect(parent).toHaveLength(1);
      const inserted = await admin.query(
        `INSERT INTO \`${db}\`.chart_of_accounts
           (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
         VALUES (NULL, '1100', 'Payment Clearing', 'asset', 'debit', ?, 1, 1,
                 'Funds in transit through payment gateway')`,
        [parent[0].id],
      );
      const id = (inserted as any)[0].insertId;
      const before = await queryDb(db, `SELECT id, parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'`);
      expect(before).toEqual([{ id, parent_id: parent[0].id }]);

      const r = runSeed005(db);
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
      const after = await queryDb(db, `SELECT id, parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '1100'`);
      expect(after).toEqual(before);
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('rejects a conflicting existing non-null parent without overwriting it', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      const wrongParent = await queryDb(db, `SELECT id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CASH'`);
      expect(wrongParent).toHaveLength(1);
      const inserted = await admin.query(
        `INSERT INTO \`${db}\`.chart_of_accounts
           (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
         VALUES (NULL, '1130', 'Withdrawal Clearing', 'asset', 'debit', ?, 1, 1,
                 'Funds held for pending payouts')`,
        [wrongParent[0].id],
      );
      const id = (inserted as any)[0].insertId;

      const r = runSeed005(db);
      expect(r.status).not.toBe(0);
      expect(`${r.stdout}\n${r.stderr}`).toContain('existing parent conflict for global account 1130');
      const after = await queryDb(db, `SELECT id, parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '1130'`);
      expect(after).toEqual([{ id, parent_id: wrongParent[0].id }]);
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('leaves organisation-specific account rows unchanged', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      await queryDb(db, `INSERT INTO \`${db}\`.countries (id, iso_code, iso_code_3, name, phone_code)
        VALUES (999, 'ZZ', 'ZZZ', 'Seed Testland', '+00')`);
      await queryDb(db, `INSERT INTO \`${db}\`.organisation_types (id, slug, name)
        VALUES (999, 'seed-test-type', 'Seed Test Type')`);
      await queryDb(db, `INSERT INTO \`${db}\`.users
        (id, public_id, country_id, phone_number, full_phone, email, password_hash, full_name, gender)
        VALUES (999, UUID(), 999, '000000', '+000000000', 'seed-005-test@example.test', 'x', 'Seed Test User', 'male')`);
      await queryDb(db, `INSERT INTO \`${db}\`.organisations
        (id, public_id, org_type_id, owner_id, name, slug, is_active)
        VALUES (999, UUID(), 999, 999, 'Seed Test Org', 'seed-005-test-org', 1)`);
      const orgParent = await queryDb(db, `SELECT id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = 'ASSETS-CASH'`);
      expect(orgParent).toHaveLength(1);
      const orgInsert = await admin.query(
        `INSERT INTO \`${db}\`.chart_of_accounts
           (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
         VALUES (999, '1100', 'Org Local Payment Clearing', 'asset', 'debit', ?, 0, 1, 'org scoped test row')`,
        [orgParent[0].id],
      );
      const orgRowId = (orgInsert as any)[0].insertId;
      const orgBefore = await queryDb(db, `SELECT id, organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description
        FROM \`${db}\`.chart_of_accounts WHERE id = ?`, [orgRowId]);
      expect(orgBefore).toHaveLength(1);

      const r = runSeed005(db);
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
      const orgAfter = await queryDb(db, `SELECT id, organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description
        FROM \`${db}\`.chart_of_accounts WHERE id = ?`, [orgRowId]);
      expect(orgAfter).toEqual(orgBefore);

      const global1100 = await queryDb(db, `SELECT p.code AS parent_code
          FROM \`${db}\`.chart_of_accounts c JOIN \`${db}\`.chart_of_accounts p ON p.id = c.parent_id
         WHERE c.organisation_id IS NULL AND c.code = '1100'`);
      expect(global1100).toEqual([{ parent_code: 'ASSETS-CLEARING' }]);
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('repairs all 12 intended global accounts to their correct parents after a clean limit-seed run', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      const r = runSeed005(db);
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
      for (const [code, parentCode] of APPROVED_PARENTS) {
        const rows = await queryDb(db, `SELECT c.code, c.parent_id, p.code AS parent_code
            FROM \`${db}\`.chart_of_accounts c
            LEFT JOIN \`${db}\`.chart_of_accounts p ON p.id = c.parent_id
           WHERE c.organisation_id IS NULL AND c.code = ?`, [code]);
        expect(rows, `${code} exactly one global row`).toHaveLength(1);
        expect(rows[0].parent_id, `${code} parent_id set`).not.toBeNull();
        expect(rows[0].parent_code, `${code} parent code`).toBe(parentCode);
      }
      const routines = await queryDb(db, `SELECT COUNT(*) AS count FROM information_schema.ROUTINES
        WHERE ROUTINE_SCHEMA = ? AND ROUTINE_NAME = 'seed_005_repair_coa_parents'`, [db]);
      expect(Number(routines[0].count)).toBe(0);
    } finally {
      await dropDb(db);
    }
  }, 180000);

  it('leaves account 5300 untouched and does not create account 2400', async () => {
    const db = makeDbName();
    try {
      await createBaseDb(db);
      const r = runSeed005(db);
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
      const salary = await queryDb(db, `SELECT code, name, parent_id FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '5300'`);
      expect(salary).toHaveLength(1);
      expect(salary[0]).toMatchObject({ code: '5300', name: 'Salary Expense', parent_id: null });
      const accounts2400 = await queryDb(db, `SELECT code FROM \`${db}\`.chart_of_accounts WHERE organisation_id IS NULL AND code = '2400'`);
      expect(accounts2400).toHaveLength(0);
    } finally {
      await dropDb(db);
    }
  }, 180000);
});
