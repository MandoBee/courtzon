import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import mysql from 'mysql2/promise';
import {
  startContainers,
  runSchema,
  stopContainers,
  applyTestProcessEnv,
  type TestContext,
} from '../../../tests/helpers/integration-setup.js';
import { createPool } from '../../../database/mysql.js';
import { projectRoot } from './migration-guard-test-helper.js';

const MIGRATIONS_DIR = resolve(projectRoot, 'database', 'migrations');
const MIGRATION_212_PATH = join(MIGRATIONS_DIR, '212_restore_general_expense_account.sql');
const MIGRATION_130_PATH = join(MIGRATIONS_DIR, '130_reconcile_event_mapping_account_ids.sql');
const TEST_ORG_SLUG = 'migration-212-test-org';
const UNRELATED_EVENT = 'mig212_unrelated_event';

const TARGET_PAIRS: Array<{ event: string; concept: string; code: '5200' | '5270' }> = [
  { event: 'referee_payout', concept: 'referee_expense', code: '5200' },
  { event: 'provider_payout', concept: 'provider_expense', code: '5200' },
  { event: 'booking_coach_payout', concept: 'coach_expense', code: '5270' },
  { event: 'booking_coach_recovery', concept: 'coach_expense', code: '5270' },
  { event: 'booking_coach_reversal', concept: 'coach_expense', code: '5270' },
];

interface AccountRow {
  id: number;
  organisation_id: number | null;
  code: string;
  name: string;
  type: string;
  normal_side: string;
  parent_id: number | null;
  is_system: number;
  is_active: number;
  description: string | null;
  parent_code: string | null;
}

interface MappingRow {
  id: number;
  event_type: string;
  organisation_id: number | null;
  concept: string;
  account_id: number;
  is_active: number;
  code: string;
}

let ctx: TestContext;
let db: mysql.Pool;
let admin: mysql.Connection;
let freshSnapshot: {
  account5200: AccountRow[];
  account5270: AccountRow[];
  mappings: Array<{ event_type: string; concept: string; organisation_id: number | null; is_active: number; code: string; account_id: number; count: number }>;
  parentId: number;
  parentCount: number;
};

function mysqlRun(sql: string, database = ctx.mysqlDatabase): { status: number; stdout: string; stderr: string } {
  const mysqlBin = process.env.MYSQL_BIN ?? 'mysql';
  const r = spawnSync(
    mysqlBin,
    ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser, database],
    {
      input: sql,
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, MYSQL_PWD: ctx.mysqlPassword },
    },
  );
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

async function sql(query: string, params: unknown[] = []): Promise<any[]> {
  const [rows] = await db.execute(query, params);
  return rows as any[];
}

async function getAccount(code: string): Promise<AccountRow | undefined> {
  const rows = await sql(
    `SELECT c.id, c.organisation_id, c.code, c.name, c.type, c.normal_side, c.parent_id,
            c.is_system, c.is_active, c.description, p.code AS parent_code
       FROM chart_of_accounts c
       LEFT JOIN chart_of_accounts p ON p.id = c.parent_id
      WHERE c.organisation_id IS NULL AND c.code = ?`,
    [code],
  );
  return rows[0] as AccountRow | undefined;
}

async function getMappings(eventType: string, concept: string, organisationId: number | null = null): Promise<MappingRow[]> {
  return (await sql(
    `SELECT ael.id, ael.event_type, ael.organisation_id, ael.concept, ael.account_id,
            ael.is_active, coa.code
       FROM accounting_event_mapping_lines ael
       JOIN chart_of_accounts coa ON coa.id = ael.account_id
      WHERE ael.event_type = ? AND ael.concept = ?
        AND ${organisationId === null ? 'ael.organisation_id IS NULL' : 'ael.organisation_id = ?'}
      ORDER BY ael.id`,
    organisationId === null ? [eventType, concept] : [eventType, concept, organisationId],
  )) as MappingRow[];
}

async function parentId(): Promise<number> {
  const rows = await sql(
    "SELECT id FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'EXPENSES-GENERAL'",
  );
  return Number(rows[0].id);
}

async function ensureMappingIndexes(): Promise<void> {
  const rows = await sql(
    `SELECT INDEX_NAME AS name
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'accounting_event_mapping_lines'
        AND INDEX_NAME IN ('uk_event_org_concept', 'uk_ael_scope')
      GROUP BY INDEX_NAME`,
  );
  const names = new Set(rows.map((r: any) => r.name));
  if (!names.has('uk_event_org_concept')) {
    await db.query(
      'ALTER TABLE accounting_event_mapping_lines ADD UNIQUE KEY uk_event_org_concept (event_type, organisation_id, concept)',
    );
  }
  if (!names.has('uk_ael_scope')) {
    await db.query(
      'ALTER TABLE accounting_event_mapping_lines ADD UNIQUE KEY uk_ael_scope (event_org_concept_scope)',
    );
  }
}

async function dropTestTriggers(): Promise<void> {
  for (const name of ['mig212_fail_mapping_insert', 'mig212_mutate_mapping_insert']) {
    await db.query(`DROP TRIGGER IF EXISTS ${name}`);
  }
}

async function resetTargets(): Promise<void> {
  await db.query('DROP PROCEDURE IF EXISTS migration_212');
  await dropTestTriggers();
  // Remove test organisation and org overrides first.
  await db.query('DELETE FROM organisations WHERE slug = ?', [TEST_ORG_SLUG]);
  // Remove all target pairs (global + any straggler org overrides) before
  // removing account 5200, so the FK never blocks test cleanup.
  for (const pair of TARGET_PAIRS) {
    await db.query(
      'DELETE FROM accounting_event_mapping_lines WHERE event_type = ? AND concept = ?',
      [pair.event, pair.concept],
    );
  }
  await db.query(
    `DELETE FROM accounting_event_mapping_lines
      WHERE event_type = ? AND concept = 'expense'`,
    [UNRELATED_EVENT],
  );
  // Restore 5270 to its expected state without changing its id.
  const pId = await parentId();
  await sql(
    `UPDATE chart_of_accounts
        SET code = '5270', name = 'Coaching Expense', type = 'expense',
            normal_side = 'debit', is_system = 0, is_active = 1, parent_id = ?
      WHERE organisation_id IS NULL AND code IN ('5270', '5270MISSING')`,
    [pId],
  );
  await db.query(
    "DELETE FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND concept IN ('referee_expense','provider_expense','coach_expense')",
  );
  await db.query("DELETE FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '5200'");
  await ensureMappingIndexes();
}

async function apply212(options: { dropProcedure?: boolean } = {}): Promise<{ status: number; stdout: string; stderr: string }> {
  if (options.dropProcedure !== false) {
    await db.query('DROP PROCEDURE IF EXISTS migration_212');
  }
  return mysqlRun(readFileSync(MIGRATION_212_PATH, 'utf8'));
}

async function callProcedure(): Promise<{ status: number; stdout: string; stderr: string }> {
  return mysqlRun('CALL migration_212();');
}

async function insertAccount5200(overrides: Partial<{
  name: string;
  type: string;
  normal_side: string;
  is_system: number;
  is_active: number;
  description: string;
  parent_id: number | null;
}> = {}): Promise<number> {
  const pId = await parentId();
  await sql(
    `INSERT INTO chart_of_accounts
       (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
     VALUES (NULL, '5200', ?, ?, ?, ?, ?, ?, ?)`,
    [
      overrides.name ?? 'General Expense',
      overrides.type ?? 'expense',
      overrides.normal_side ?? 'debit',
      overrides.parent_id === undefined ? pId : overrides.parent_id,
      overrides.is_system ?? 1,
      overrides.is_active ?? 1,
      overrides.description ?? 'Platform-global general expense for provider, referee and coaching payouts',
    ],
  );
  const row = await getAccount('5200');
  return Number(row!.id);
}

async function resolveMappingCode(eventType: string, concept: string): Promise<string> {
  const rows = await getMappings(eventType, concept, null);
  expect(rows.length, `${eventType}/${concept} global mapping count`).toBe(1);
  return rows[0].code;
}

async function assertFiveMappings(expectedByPair: Map<string, '5200' | '5270'> = new Map(
  TARGET_PAIRS.map((p) => [`${p.event}/${p.concept}`, p.code]),
)): Promise<void> {
  for (const pair of TARGET_PAIRS) {
    const rows = await getMappings(pair.event, pair.concept, null);
    expect(rows, `${pair.event}/${pair.concept} exactly one global row`).toHaveLength(1);
    expect(rows[0].is_active).toBe(1);
    expect(rows[0].code).toBe(expectedByPair.get(`${pair.event}/${pair.concept}`));
  }
  const targetCounts = await sql(
    `SELECT event_type, concept, COUNT(*) AS count
       FROM accounting_event_mapping_lines
      WHERE organisation_id IS NULL
        AND (
          (event_type = 'referee_payout' AND concept = 'referee_expense')
          OR (event_type = 'provider_payout' AND concept = 'provider_expense')
          OR (event_type = 'booking_coach_payout' AND concept = 'coach_expense')
          OR (event_type = 'booking_coach_recovery' AND concept = 'coach_expense')
          OR (event_type = 'booking_coach_reversal' AND concept = 'coach_expense')
        )
      GROUP BY event_type, concept`,
  );
  expect(targetCounts).toHaveLength(5);
  for (const row of targetCounts) expect(Number(row.count)).toBe(1);
}

async function snapshotPayables(): Promise<Array<{ event_type: string; concept: string; account_id: number; is_active: number }>> {
  return (await sql(
    `SELECT event_type, concept, account_id, is_active
       FROM accounting_event_mapping_lines
      WHERE organisation_id IS NULL
        AND concept IN ('referee_payable','provider_payable','coach_payable')
        AND event_type IN ('referee_payout','provider_payout','booking_coach_payout','booking_coach_recovery','booking_coach_reversal')
      ORDER BY event_type, concept`,
  )) as any[];
}

beforeAll(async () => {
  ctx = await startContainers();
  await runSchema(ctx);
  applyTestProcessEnv(ctx);
  createPool({
    host: ctx.mysqlHost,
    port: ctx.mysqlPort,
    user: ctx.mysqlUser,
    password: ctx.mysqlPassword,
    database: ctx.mysqlDatabase,
  });
  db = mysql.createPool({
    host: ctx.mysqlHost,
    port: ctx.mysqlPort,
    user: ctx.mysqlUser,
    password: ctx.mysqlPassword,
    database: ctx.mysqlDatabase,
    connectionLimit: 5,
    multipleStatements: true,
  });
  admin = await mysql.createConnection({
    host: ctx.mysqlHost,
    port: ctx.mysqlPort,
    user: ctx.mysqlUser,
    password: ctx.mysqlPassword,
  });
  const mappings = await sql(
    `SELECT ael.event_type, ael.concept, ael.organisation_id, ael.is_active,
            coa.code, ael.account_id, 1 AS count
       FROM accounting_event_mapping_lines ael
       JOIN chart_of_accounts coa ON coa.id = ael.account_id
      WHERE ael.organisation_id IS NULL
        AND (
          (ael.event_type = 'referee_payout' AND ael.concept = 'referee_expense')
          OR (ael.event_type = 'provider_payout' AND ael.concept = 'provider_expense')
          OR (ael.event_type = 'booking_coach_payout' AND ael.concept = 'coach_expense')
          OR (ael.event_type = 'booking_coach_recovery' AND ael.concept = 'coach_expense')
          OR (ael.event_type = 'booking_coach_reversal' AND ael.concept = 'coach_expense')
        )
      ORDER BY ael.event_type, ael.concept`,
  );
  freshSnapshot = {
    account5200: (await sql(
      `SELECT c.id, c.organisation_id, c.code, c.name, c.type, c.normal_side, c.parent_id,
              c.is_system, c.is_active, c.description, p.code AS parent_code
         FROM chart_of_accounts c LEFT JOIN chart_of_accounts p ON p.id = c.parent_id
        WHERE c.organisation_id IS NULL AND c.code = '5200'`,
    )) as AccountRow[],
    account5270: (await sql(
      `SELECT c.id, c.organisation_id, c.code, c.name, c.type, c.normal_side, c.parent_id,
              c.is_system, c.is_active, c.description, p.code AS parent_code
         FROM chart_of_accounts c LEFT JOIN chart_of_accounts p ON p.id = c.parent_id
        WHERE c.organisation_id IS NULL AND c.code = '5270'`,
    )) as AccountRow[],
    mappings: mappings as any[],
    parentId: await parentId(),
    parentCount: Number((await sql(
      "SELECT COUNT(*) AS count FROM chart_of_accounts WHERE organisation_id IS NULL AND code = 'EXPENSES-GENERAL'",
    ))[0].count),
  };
}, 120000);

beforeEach(async () => {
  await resetTargets();
});

afterAll(async () => {
  await admin?.end();
  await db?.end();
  await stopContainers();
}, 30000);

describe('migration 212 limited accounting repair', () => {
  it('1-6. fresh limited bootstrap creates one exact 5200/5270 and resolves all five mappings', async () => {
    expect(freshSnapshot.parentCount).toBe(1);
    expect(freshSnapshot.account5200).toHaveLength(1);
    const acct = freshSnapshot.account5200[0];
    expect(acct.code).toBe('5200');
    expect(acct.name).toBe('General Expense');
    expect(acct.type).toBe('expense');
    expect(acct.normal_side).toBe('debit');
    expect(acct.is_system).toBe(1);
    expect(acct.is_active).toBe(1);
    expect(acct.description).toBe('Platform-global general expense for provider, referee and coaching payouts');
    expect(acct.parent_id).toBe(freshSnapshot.parentId);
    expect(acct.parent_code).toBe('EXPENSES-GENERAL');

    expect(freshSnapshot.account5270).toHaveLength(1);
    expect(freshSnapshot.account5270[0].name).toBe('Coaching Expense');
    expect(freshSnapshot.account5270[0].parent_code).toBe('EXPENSES-GENERAL');
    expect(freshSnapshot.account5270[0].is_active).toBe(1);

    expect(freshSnapshot.mappings).toHaveLength(5);
    expect(freshSnapshot.mappings.every((m) => m.is_active === 1 && m.organisation_id === null)).toBe(true);
    expect(new Set(freshSnapshot.mappings.map((m) => `${m.event_type}/${m.concept}:${m.code}`))).toEqual(
      new Set(TARGET_PAIRS.map((p) => `${p.event}/${p.concept}:${p.code}`)),
    );

    await apply212();
    const { accountingEngineService } = await import('../../../modules/financial/application/accounting-engine.service.js');
    for (const pair of TARGET_PAIRS) {
      const mapping = await accountingEngineService.resolveMapping(pair.event, null);
      const line = mapping.find((m) => m.concept === pair.concept);
      expect(line, `${pair.event}/${pair.concept} resolved`).toBeTruthy();
      const rows = await sql('SELECT code FROM chart_of_accounts WHERE id = ?', [line!.accountId]);
      expect(rows[0].code).toBe(pair.code);
    }
  });

  it('7. missing 5200 is created with exact attributes under EXPENSES-GENERAL', async () => {
    expect(await getAccount('5200')).toBeUndefined();
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const acct = await getAccount('5200');
    expect(acct).toMatchObject({
      code: '5200',
      name: 'General Expense',
      type: 'expense',
      normal_side: 'debit',
      is_system: 1,
      is_active: 1,
      description: 'Platform-global general expense for provider, referee and coaching payouts',
      parent_code: 'EXPENSES-GENERAL',
    });
    await assertFiveMappings();
  });

  it('8 & 20. existing correct 5200 is preserved and repeated CALL creates no duplicates', async () => {
    const id = await insertAccount5200();
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const acct = await getAccount('5200');
    expect(acct?.id).toBe(id);
    expect(await sql("SELECT COUNT(*) AS count FROM chart_of_accounts WHERE organisation_id IS NULL AND code='5200'")).toEqual([{ count: 1 }]);
    const second = await callProcedure();
    expect(second.status, second.stderr).toBe(0);
    await assertFiveMappings();
  });

  it('9. conflicting 5200 attributes fail closed and roll back', async () => {
    await insertAccount5200({ name: 'Wrong General Expense' });
    const r = await apply212();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/5200 attributes conflict|migration_212/);
    const acct = await getAccount('5200');
    expect(acct?.name).toBe('Wrong General Expense');
    expect(await sql("SELECT COUNT(*) AS count FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND event_type='referee_payout' AND concept='referee_expense'")).toEqual([{ count: 0 }]);
    const proc = await sql("SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() AND ROUTINE_NAME='migration_212'");
    expect(proc.length).toBe(1);
  });

  it('10. incorrect non-NULL 5200 parent fails closed without reparenting', async () => {
    const wrongParent = Number((await sql("SELECT id FROM chart_of_accounts WHERE organisation_id IS NULL AND code='ASSETS-CASH'"))[0].id);
    await insertAccount5200({ parent_id: wrongParent });
    const r = await apply212();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/parent conflict|migration_212/);
    const acct = await getAccount('5200');
    expect(acct?.parent_id).toBe(wrongParent);
  });

  it('11. NULL 5200 parent is repaired only when all other attributes match', async () => {
    await insertAccount5200({ parent_id: null });
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const acct = await getAccount('5200');
    expect(acct?.parent_code).toBe('EXPENSES-GENERAL');
    await assertFiveMappings();
  });

  it('12. missing or inactive 5270 causes preflight failure and creates no 5200', async () => {
    await sql("UPDATE chart_of_accounts SET is_active = 0 WHERE organisation_id IS NULL AND code = '5270'");
    const inactive = await apply212();
    expect(inactive.status).not.toBe(0);
    expect(inactive.stderr).toContain('5270');
    expect(await getAccount('5200')).toBeUndefined();

    await sql("UPDATE chart_of_accounts SET is_active = 1 WHERE organisation_id IS NULL AND code = '5270'");
    await sql("UPDATE chart_of_accounts SET code = '5270MISSING' WHERE organisation_id IS NULL AND code = '5270'");
    const missing = await apply212();
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('5270');
    expect(await getAccount('5200')).toBeUndefined();
  });

  it('13. incorrect or inactive coach mappings are corrected to 5270', async () => {
    const acct5200 = await insertAccount5200();
    const coachRows = [
      ['booking_coach_payout', 1],
      ['booking_coach_recovery', 0],
      ['booking_coach_reversal', 1],
    ] as const;
    for (const [event, active] of coachRows) {
      await sql(
        `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
         VALUES (?, NULL, 'coach_expense', ?, ?)`,
        [event, acct5200, active],
      );
    }
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    for (const [event] of coachRows) {
      const rows = await getMappings(event, 'coach_expense', null);
      expect(rows).toHaveLength(1);
      expect(rows[0].code).toBe('5270');
      expect(rows[0].is_active).toBe(1);
    }
  });

  it('14. missing referee/provider mappings are inserted exactly once', async () => {
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    expect(await resolveMappingCode('referee_payout', 'referee_expense')).toBe('5200');
    expect(await resolveMappingCode('provider_payout', 'provider_expense')).toBe('5200');
    await assertFiveMappings();
  });

  it('15. organisation-specific overrides remain unchanged while global mappings reconcile', async () => {
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const ot = await sql('SELECT id FROM organisation_types LIMIT 1');
    const u = await sql('SELECT id FROM users LIMIT 1');
    const orgExec = await db.execute(
      `INSERT INTO organisations (public_id, org_type_id, owner_id, name, slug, is_active)
       VALUES (UUID(), ?, ?, 'Migration 212 Test Org', ?, 1)`,
      [ot[0].id, u[0].id, TEST_ORG_SLUG],
    );
    const orgResult = (orgExec as any[])[0] as any;
    const orgId = Number(orgResult.insertId);
    const acct5270 = await getAccount('5270');
    const acct5100 = await getAccount('5100');
    await sql(
      `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
       VALUES ('referee_payout', ?, 'referee_expense', ?, 1)`,
      [orgId, acct5270!.id],
    );
    await sql(
      `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
       VALUES ('booking_coach_payout', ?, 'coach_expense', ?, 0)`,
      [orgId, acct5100!.id],
    );
    const before = await sql(
      'SELECT event_type, concept, account_id, is_active FROM accounting_event_mapping_lines WHERE organisation_id = ? ORDER BY event_type, concept',
      [orgId],
    );
    const second = await callProcedure();
    expect(second.status, second.stderr).toBe(0);
    const after = await sql(
      'SELECT event_type, concept, account_id, is_active FROM accounting_event_mapping_lines WHERE organisation_id = ? ORDER BY event_type, concept',
      [orgId],
    );
    expect(after).toEqual(before);
    await assertFiveMappings();
  });

  it('16. payable mappings remain unchanged', async () => {
    const before = await snapshotPayables();
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const after = await snapshotPayables();
    expect(after).toEqual(before);
    expect(after.length).toBeGreaterThanOrEqual(3);
  });

  it('17. generic expense mappings remain unchanged', async () => {
    const acct5100 = await getAccount('5100');
    await sql(
      `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
       VALUES (?, NULL, 'expense', ?, 1)`,
      [UNRELATED_EVENT, acct5100!.id],
    );
    const before = await sql(
      "SELECT id, account_id, is_active FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND event_type=? AND concept='expense'",
      [UNRELATED_EVENT],
    );
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    const after = await sql(
      "SELECT id, account_id, is_active FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND event_type=? AND concept='expense'",
      [UNRELATED_EVENT],
    );
    expect(after).toEqual(before);
  });

  it('18. account 2400 and purchase-invoice concepts remain untouched', async () => {
    const snapshot2400 = () => sql(
      `SELECT id, code, name, type, normal_side, parent_id, is_system, is_active, description
         FROM chart_of_accounts WHERE organisation_id IS NULL AND code='2400' ORDER BY id`,
    );
    const snapshotPurchaseMappings = () => sql(
      `SELECT id, event_type, organisation_id, concept, account_id, is_active
         FROM accounting_event_mapping_lines
        WHERE concept IN ('accounts_payable','input_tax','expense')
        ORDER BY id`,
    );
    const before2400 = await snapshot2400();
    const beforeMappings = await snapshotPurchaseMappings();
    const r = await apply212();
    expect(r.status, r.stderr).toBe(0);
    expect(await snapshot2400()).toEqual(before2400);
    expect(await snapshotPurchaseMappings()).toEqual(beforeMappings);
  });

  it('19. duplicate targeted global mappings fail closed without deleting rows', async () => {
    const pId = await parentId();
    const acct5200 = await insertAccount5200();
    await db.query('ALTER TABLE accounting_event_mapping_lines DROP INDEX uk_ael_scope, DROP INDEX uk_event_org_concept');
    await sql(
      `INSERT INTO accounting_event_mapping_lines (event_type, organisation_id, concept, account_id, is_active)
       VALUES ('referee_payout', NULL, 'referee_expense', ?, 1), ('referee_payout', NULL, 'referee_expense', ?, 0)`,
      [acct5200, acct5200],
    );
    const r = await apply212();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('duplicate');
    const rows = await sql(
      "SELECT COUNT(*) AS count FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND event_type='referee_payout' AND concept='referee_expense'",
    );
    expect(Number(rows[0].count)).toBe(2);
    await db.query('DELETE FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND event_type=\'referee_payout\' AND concept=\'referee_expense\'');
    await ensureMappingIndexes();
    expect(pId).toBeGreaterThan(0);
  });

  it('21. migration 130 applied after 212 is corrected by re-applying 212', async () => {
    const initial = await apply212();
    expect(initial.status, initial.stderr).toBe(0);
    const m130 = mysqlRun(readFileSync(MIGRATION_130_PATH, 'utf8'));
    expect(m130.status, m130.stderr).toBe(0);
    // Migration 130 also re-points payable concepts to code 2200 (its own
    // historical mapping); 212's contract is to preserve payables as they are
    // when it runs, so the invariant is captured after 130 and before 212.
    const payablesAfter130 = await snapshotPayables();
    expect(payablesAfter130).toHaveLength(4);
    expect(await resolveMappingCode('booking_coach_payout', 'coach_expense')).toBe('5200');
    const fixed = await apply212();
    expect(fixed.status, fixed.stderr).toBe(0);
    await assertFiveMappings();
    expect(await snapshotPayables()).toEqual(payablesAfter130);
  });

  it('22. failure during mapping reconciliation rolls back account and mapping DML; manual cleanup retry succeeds', async () => {
    await db.query(`DROP TRIGGER IF EXISTS mig212_fail_mapping_insert`);
    await db.query(
      `CREATE TRIGGER mig212_fail_mapping_insert BEFORE INSERT ON accounting_event_mapping_lines
       FOR EACH ROW
       BEGIN
         IF NEW.event_type = 'referee_payout' AND NEW.concept = 'referee_expense' THEN
           SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'migration_212 test: injected mapping failure';
         END IF;
       END`,
    );
    try {
      const failed = await apply212();
      expect(failed.status).not.toBe(0);
      expect(await getAccount('5200')).toBeUndefined();
      for (const pair of TARGET_PAIRS) {
        expect(await getMappings(pair.event, pair.concept, null)).toHaveLength(0);
      }
      expect((await sql("SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA=DATABASE() AND ROUTINE_NAME='migration_212'")).length).toBe(1);
    } finally {
      await db.query('DROP TRIGGER IF EXISTS mig212_fail_mapping_insert');
    }
    const retry = await apply212();
    expect(retry.status, retry.stderr).toBe(0);
    await assertFiveMappings();
  });

  it('23. failure during postcondition checks rolls back all account and mapping DML', async () => {
    await db.query(`DROP TRIGGER IF EXISTS mig212_mutate_mapping_insert`);
    await db.query(
      `CREATE TRIGGER mig212_mutate_mapping_insert BEFORE INSERT ON accounting_event_mapping_lines
       FOR EACH ROW
       BEGIN
         IF NEW.event_type = 'booking_coach_reversal' AND NEW.concept = 'coach_expense' THEN
           SET NEW.concept = 'coach_expense_mutated';
         END IF;
       END`,
    );
    try {
      const failed = await apply212();
      expect(failed.status).not.toBe(0);
      expect(failed.stderr).toContain('postcondition');
      expect(await getAccount('5200')).toBeUndefined();
      for (const pair of TARGET_PAIRS) {
        expect(await getMappings(pair.event, pair.concept, null)).toHaveLength(0);
      }
      const mutated = await sql(
        "SELECT COUNT(*) AS count FROM accounting_event_mapping_lines WHERE organisation_id IS NULL AND concept = 'coach_expense_mutated'",
      );
      expect(Number(mutated[0].count)).toBe(0);
    } finally {
      await db.query('DROP TRIGGER IF EXISTS mig212_mutate_mapping_insert');
    }
  });

  it('24. migration runner records failed history and blocks automatic retry', async () => {
    const runnerDb = `cz_mig212_runner_${Date.now()}`;
    try {
      await admin.query(`CREATE DATABASE \`${runnerDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      const baselineSql = readFileSync(resolve(projectRoot, 'database/baseline/001_courtzon_v3.sql'), 'utf8');
      const baselineImport = spawnSync(
        process.env.MYSQL_BIN ?? 'mysql',
        ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser, '--force', runnerDb],
        {
          input: baselineSql,
          encoding: 'utf8',
          timeout: 120000,
          env: { ...process.env, MYSQL_PWD: ctx.mysqlPassword },
        },
      );
      expect([0, 1]).toContain(baselineImport.status ?? -1);
      for (const file of ['099_coa_hierarchy.sql', '118_l4_default_catalog.sql']) {
        const res = mysqlRun(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'), runnerDb);
        expect(res.status, `${file}: ${res.stderr}`).toBe(0);
      }
      const [pRows] = await admin.execute(
        `SELECT id FROM \`${runnerDb}\`.chart_of_accounts WHERE organisation_id IS NULL AND code='EXPENSES-GENERAL'`,
      );
      const pId = Number((pRows as any[])[0]?.id);
      expect(pId).toBeGreaterThan(0);
      const insertConflict = mysqlRun(
        `INSERT INTO chart_of_accounts (organisation_id, code, name, type, normal_side, parent_id, is_system, is_active, description)
         VALUES (NULL, '5200', 'Conflicting 5200 For Runner Test', 'expense', 'debit', ${pId}, 1, 1, 'conflict');`,
        runnerDb,
      );
      expect(insertConflict.status, insertConflict.stderr).toBe(0);
      const historyDdl = mysqlRun(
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
        .filter((name) => name !== '212_restore_general_expense_account.sql')
        .map((name) => `('${name}', 'up', SHA2('${name}', 256), 'baseline_covered', 0)`)
        .join(',\n');
      const stampRes = mysqlRun(
        `INSERT INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ${stampRows};`,
        runnerDb,
      );
      expect(stampRes.status, stampRes.stderr).toBe(0);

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
      const first = spawnSync(process.execPath, [migrateJs], {
        cwd: projectRoot,
        env,
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(first.status).not.toBe(0);
      const [histRows] = await admin.query(
        `SELECT direction, hash_kind FROM \`${runnerDb}\`.migration_history
          WHERE filename='212_restore_general_expense_account.sql' ORDER BY id`,
      );
      expect((histRows as any[]).map((r) => `${r.direction}:${r.hash_kind}`)).toEqual([
        'failed:attempt_started',
        'failed:content_sha256',
      ]);
      const second = spawnSync(process.execPath, [migrateJs], {
        cwd: projectRoot,
        env,
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(second.status).not.toBe(0);
      const secondOut = `${second.stdout}\n${second.stderr}`;
      expect(secondOut).toContain('STOP 212_restore_general_expense_account.sql');
      const [histRowsAfter] = await admin.query(
        `SELECT COUNT(*) AS count FROM \`${runnerDb}\`.migration_history
          WHERE filename='212_restore_general_expense_account.sql'`,
      );
      expect(Number((histRowsAfter as any[])[0].count)).toBe(2);
      const [procRows] = await admin.query(
        `SELECT COUNT(*) AS count FROM information_schema.ROUTINES
          WHERE ROUTINE_SCHEMA=? AND ROUTINE_NAME='migration_212'`,
        [runnerDb],
      );
      expect(Number((procRows as any[])[0].count)).toBe(1);
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS \`${runnerDb}\``);
    }
  }, 180000);
});
