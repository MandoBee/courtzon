import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * F-01 — source-level refund accounting contract (no database).
 *
 * The DB-authoritative mapping check lives in
 * `accounting-mapping-integrity.integration.spec.ts`. These tests pin the
 * code-level fallback and the pure ledger primitives so the approved refund
 * lifecycle cannot silently revert to the supplier-payable account 2101:
 *   Approval: Dr 5220 Refund Expense / Cr 2600 Refund Liability
 *   Payout:   Dr 2600 Refund Liability / Cr 1120 Cash / Bank
 */

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: async () => [[], []], query: async () => [[], []] }),
}));

import { accountingMappingRepository } from '../infrastructure/repositories/accounting-mapping.repository.js';
import {
  accountingEngineService,
  CONCEPT_ACCOUNT_CODE_DEFAULTS,
} from '../application/accounting-engine.service.js';

const CODE_TO_ID: Record<string, number> = {
  '1120': 1120,
  '2600': 2600,
  '5220': 5220,
};

function totals(lines: Array<{ side: 'debit' | 'credit'; amount: number }>) {
  return {
    debit: lines.filter((line) => line.side === 'debit').reduce((sum, line) => sum + line.amount, 0),
    credit: lines.filter((line) => line.side === 'credit').reduce((sum, line) => sum + line.amount, 0),
  };
}

beforeEach(() => {
  vi.spyOn(accountingMappingRepository, 'findGlobalMappings').mockResolvedValue([] as never);
  vi.spyOn(accountingMappingRepository, 'findGlobalAccountsByCodes').mockImplementation(async (codes: string[]) =>
    codes
      .filter((code) => CODE_TO_ID[code] !== undefined)
      .map((code) => ({ code, id: CODE_TO_ID[code] })) as never,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('F-01 — approved refund code defaults', () => {
  it('uses 5220, 2600 and 1120 and never the supplier-payable account 2101', () => {
    expect(CONCEPT_ACCOUNT_CODE_DEFAULTS.refund_case_approved).toEqual({
      refund_expense: '5220',
      refund_payable: '2600',
    });
    expect(CONCEPT_ACCOUNT_CODE_DEFAULTS.refund_case_payout).toEqual({
      refund_payable: '2600',
      cash_bank: '1120',
    });
    expect(Object.values(CONCEPT_ACCOUNT_CODE_DEFAULTS.refund_case_approved)).not.toContain('2101');
    expect(Object.values(CONCEPT_ACCOUNT_CODE_DEFAULTS.refund_case_payout)).not.toContain('2101');
  });

  it('posts refund approval as Dr 5220 / Cr 2600 with a balanced journal', async () => {
    const mapping = await accountingEngineService.resolveMapping('refund_case_approved', null);
    const lines = accountingEngineService.buildLedgerLines('refund_case_approved', mapping, {
      refund_expense: 120,
      refund_payable: 120,
    });

    const byAccount = new Map(lines.map((line) => [line.accountId, line]));
    expect(byAccount.get(CODE_TO_ID['5220'])?.side).toBe('debit');
    expect(byAccount.get(CODE_TO_ID['2600'])?.side).toBe('credit');
    expect(byAccount.has(2101)).toBe(false);
    expect(totals(lines)).toEqual({ debit: 120, credit: 120 });
    expect(() => accountingEngineService.validateBalance(lines)).not.toThrow();
  });

  it('posts refund payout as Dr 2600 / Cr 1120 with a balanced journal', async () => {
    const mapping = await accountingEngineService.resolveMapping('refund_case_payout', null);
    const lines = accountingEngineService.buildLedgerLines('refund_case_payout', mapping, {
      refund_payable: 80,
      cash_bank: 80,
    });

    const byAccount = new Map(lines.map((line) => [line.accountId, line]));
    expect(byAccount.get(CODE_TO_ID['2600'])?.side).toBe('debit');
    expect(byAccount.get(CODE_TO_ID['1120'])?.side).toBe('credit');
    expect(byAccount.has(2101)).toBe(false);
    expect(totals(lines)).toEqual({ debit: 80, credit: 80 });
    expect(() => accountingEngineService.validateBalance(lines)).not.toThrow();
  });
});
