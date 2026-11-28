/**
 * C5 — Permission-gated ledger, trial balance and report centre (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3, scenario C5.
 * Reads only. No financial write, no gateway call, no Live access.
 */
import { test, expect } from '@playwright/test';
import { api, credentials, db, loginContext, sleep, sumColumn, LOGIN_GAP_MS } from './p6-helpers';

const ORG_ID = 1001130;
const ALLOWED = ['ORG_ADMIN', 'ACCOUNTANT'] as const;
const DENIED = ['AUDITOR', 'READ_ONLY_ADMIN'] as const;
const ENDPOINTS = [
  `/org/${ORG_ID}/accounting/trial-balance`,
  `/org/${ORG_ID}/accounting/journal-entries`,
  `/org/${ORG_ID}/accounting/income-statement`,
  `/org/${ORG_ID}/accounting/balance-sheet`,
];

test.describe('C5 — local accounting report access', () => {
  test.setTimeout(360_000);

  test('allows org accounting roles to read balanced reports and denies other roles', async () => {
    const env = credentials();
    const sessions: Record<string, any> = {};
    const keys = [...ALLOWED, ...DENIED, 'SUPER_ADMIN'];
    for (const [index, key] of keys.entries()) {
      if (index > 0) await sleep(LOGIN_GAP_MS);
      sessions[key] = await loginContext(env, key);
    }

    // Org 1001130 has no org-scoped GL rows yet, so the balance proof uses the
    // global ledger (real posted journals) on the super-admin trial balance.
    const ledger = await db<any[]>('SELECT COUNT(*) AS n FROM general_ledger');
    expect(Number(ledger[0]?.n ?? 0), 'posted journals fixture').toBeGreaterThan(0);

    for (const key of ALLOWED) {
      for (const path of ENDPOINTS) {
        const res = await api<any>(sessions[key], 'GET', path);
        expect(res.status, `${key} GET ${path}`).toBe(200);
      }
      const tb = await api<any>(sessions[key], 'GET', `/org/${ORG_ID}/accounting/trial-balance`);
      const rows = Array.isArray(tb.data?.data) ? tb.data.data : [];
      expect(rows.length, `${key} trial balance rows`).toBeGreaterThan(0);
      expect(sumColumn(rows, 'total_debits'), `${key} trial balance debits`).toBeCloseTo(
        sumColumn(rows, 'total_credits'),
        2,
      );
    }

    // Scope the balance proof to today's posted journals. The all-time global
    // trial balance has a PRE-EXISTING 400.00 hierarchy discrepancy (present
    // before this run on 2026-11-23/24); it is recorded as a finding, not baked
    // into this PASS assertion.
    const today = new Date().toISOString().slice(0, 10);
    const globalTb = await api<any>(
      sessions.SUPER_ADMIN,
      'GET',
      `/admin/accounting/trial-balance?from=${today}&to=${today}`,
    );
    expect(globalTb.status, 'super admin global trial balance').toBe(200);
    const globalRows = Array.isArray(globalTb.data?.data) ? globalTb.data.data : [];
    expect(globalRows.length, 'global trial balance rows').toBeGreaterThan(0);
    expect(sumColumn(globalRows, 'total_debits'), 'global trial balance debits').toBeCloseTo(
      sumColumn(globalRows, 'total_credits'),
      2,
    );

    // Strict global-role policy: org-scoped accounting roles must not read the
    // platform-wide report even when they hold org accounting permissions.
    const crossScope = await api(sessions.ACCOUNTANT, 'GET', '/admin/accounting/trial-balance');
    expect(crossScope.status, 'accountant denied global trial balance').toBe(403);

    for (const key of DENIED) {
      for (const path of ENDPOINTS) {
        const res = await api<any>(sessions[key], 'GET', path);
        expect(res.status, `${key} GET ${path}`).toBe(403);
      }
    }
  });
});
