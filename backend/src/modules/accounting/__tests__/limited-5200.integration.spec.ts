import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mysql from 'mysql2/promise';
import {
  applyTestProcessEnv,
  runSchema,
  startContainers,
  stopContainers,
  type TestContext,
} from '../../../tests/helpers/integration-setup.js';

/**
 * LIMITED-5200 profile acceptance spec.
 *
 * Verifies ONLY guarantees provided by the approved limited bootstrap sequence:
 *   baseline -> seeds 001-003 -> 099 -> 118 -> 212 -> seeds 005-006.
 *
 * Full L4 assertions remain in the existing full-l4 integration specs and are
 * not claimed here.
 */
describe('limited-5200 accounting bootstrap acceptance', () => {
  let ctx: TestContext;
  let pool: mysql.Pool;

  beforeAll(async () => {
    ctx = await startContainers();
    await runSchema(ctx);
    applyTestProcessEnv(ctx);
    pool = mysql.createPool({
      host: ctx.mysqlHost,
      port: ctx.mysqlPort,
      user: ctx.mysqlUser,
      password: ctx.mysqlPassword,
      database: ctx.mysqlDatabase,
      connectionLimit: 2,
      charset: 'utf8mb4',
    });
  }, 180000);

  afterAll(async () => {
    await pool?.end().catch(() => undefined);
    await stopContainers();
  }, 30000);

  async function globalAccount(code: string): Promise<any[]> {
    const [rows] = await pool.execute(
      `SELECT c.id, c.code, c.name, c.type, c.normal_side, c.is_system, c.is_active,
              c.description, c.parent_id, p.code AS parent_code
         FROM chart_of_accounts c
         LEFT JOIN chart_of_accounts p ON p.id = c.parent_id
        WHERE c.organisation_id IS NULL AND c.code = ?`,
      [code],
    );
    return rows as any[];
  }

  async function expectGlobalMapping(eventType: string, concept: string, expectedCode: string): Promise<void> {
    const [rows] = await pool.execute(
      `SELECT ael.id, ael.organisation_id, ael.is_active, coa.code
         FROM accounting_event_mapping_lines ael
         JOIN chart_of_accounts coa ON coa.id = ael.account_id
        WHERE ael.organisation_id IS NULL AND ael.event_type = ? AND ael.concept = ?`,
      [eventType, concept],
    );
    const list = rows as any[];
    expect(list, `${eventType}/${concept} exactly one global row`).toHaveLength(1);
    expect(list[0].is_active).toBe(1);
    expect(list[0].organisation_id).toBeNull();
    expect(list[0].code).toBe(expectedCode);
  }

  it('5200 and 5270 are exact, active, unique global accounts under EXPENSES-GENERAL', async () => {
    const rows5200 = await globalAccount('5200');
    expect(rows5200).toHaveLength(1);
    expect(rows5200[0]).toMatchObject({
      code: '5200',
      name: 'General Expense',
      type: 'expense',
      normal_side: 'debit',
      is_system: 1,
      is_active: 1,
      description: 'Platform-global general expense for provider, referee and coaching payouts',
      parent_code: 'EXPENSES-GENERAL',
    });

    const rows5270 = await globalAccount('5270');
    expect(rows5270).toHaveLength(1);
    expect(rows5270[0]).toMatchObject({
      code: '5270',
      name: 'Coaching Expense',
      type: 'expense',
      normal_side: 'debit',
      is_active: 1,
      parent_code: 'EXPENSES-GENERAL',
    });
  });

  it('all 12 repaired global accounts exist once and have their authoritative parent', async () => {
    const expected: Array<[string, string]> = [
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
    for (const [code, parentCode] of expected) {
      const rows = await globalAccount(code);
      expect(rows, `${code} exactly one global account`).toHaveLength(1);
      expect(rows[0].is_active, `${code} active`).toBe(1);
      expect(rows[0].parent_code, `${code} parent`).toBe(parentCode);
    }
  });

  it('the five approved global mappings are exact, active and unique', async () => {
    const pairs: Array<[string, string, string]> = [
      ['referee_payout', 'referee_expense', '5200'],
      ['provider_payout', 'provider_expense', '5200'],
      ['booking_coach_payout', 'coach_expense', '5270'],
      ['booking_coach_recovery', 'coach_expense', '5270'],
      ['booking_coach_reversal', 'coach_expense', '5270'],
    ];
    for (const [eventType, concept, code] of pairs) {
      await expectGlobalMapping(eventType, concept, code);
    }

    const [counts] = await pool.execute(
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
    expect(counts as any[]).toHaveLength(5);
    for (const row of counts as any[]) expect(Number(row.count)).toBe(1);
  });

  it('relevant booking, subscription, invoice, coach, referee and provider mappings resolve within the limited sequence', async () => {
    const expected: Array<[string, string, string]> = [
      ['booking_card_payment', 'payment_clearing', '1100'],
      ['booking_card_payment', 'platform_commission', '4110'],
      ['booking_card_payment', 'tax_liability', '2300'],
      ['booking_card_payment', 'org_payable', '2200'],
      ['booking_coach_payout', 'coach_expense', '5270'],
      ['booking_coach_payout', 'coach_payable', '2201'],
      ['booking_coach_reversal', 'coach_expense', '5270'],
      ['booking_coach_recovery', 'coach_expense', '5270'],
      ['referee_payout', 'referee_payable', '2200'],
      ['provider_payout', 'provider_payable', '2200'],
      ['subscription_card_payment', 'payment_clearing', '1100'],
      ['subscription_card_payment', 'revenue', '4170'],
      ['subscription_cash_payment', 'cash_bank', '1120'],
      ['subscription_cash_payment', 'revenue', '4170'],
      ['invoice_issue', 'receivable', '1140'],
      ['invoice_issue', 'revenue', '4100'],
      ['invoice_issue', 'tax_liability', '2300'],
      ['invoice_payment', 'cash_bank', '1120'],
      ['invoice_payment', 'receivable', '1140'],
    ];
    for (const [eventType, concept, code] of expected) {
      await expectGlobalMapping(eventType, concept, code);
    }
  });

  it('5300 remains untouched (parent not inferred) and 2400 is not created', async () => {
    const salary = await globalAccount('5300');
    expect(salary).toHaveLength(1);
    expect(salary[0]).toMatchObject({
      code: '5300',
      name: 'Salary Expense',
      type: 'expense',
      normal_side: 'debit',
      parent_id: null,
      parent_code: null,
    });
    const accounts2400 = await globalAccount('2400');
    expect(accounts2400, '2400 must stay outside this limited implementation').toHaveLength(0);
  });
});
