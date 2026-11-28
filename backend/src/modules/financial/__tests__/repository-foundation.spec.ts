import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * WAVE B / Module 2 — repository-owned lookups for COA, tax and commission.
 *
 * getPool is mocked: the application services must reach the database ONLY
 * through named repositories, and every rounding/validation rule must stay in
 * the application layer unchanged.
 */
const h = vi.hoisted(() => ({
  calls: [] as Array<{ sql: string; params: any[] }>,
  executeImpl: undefined as undefined | ((sql: string, params: any[]) => Promise<any>),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: async (sql: string, params: any[] = []) => {
      h.calls.push({ sql, params });
      return h.executeImpl ? h.executeImpl(sql, params) : [[], []];
    },
    query: async () => [[], []],
  }),
}));

vi.mock('../../organisations/application/current-subscription.service.js', () => ({
  getCurrentSubscription: vi.fn(async () => ({ exists: true, planId: 5, planName: 'Pro', fromSnapshot: false })),
  clearSubscriptionCache: vi.fn(),
  getCommissionRate: vi.fn(async () => ({ rate: 15, rateType: 'percentage' })),
}));

import { CoaLevelValidator } from '../application/coa-validator.service.js';
import { calculateTax, resolveOrgTaxRate } from '../application/tax-resolution.service.js';
import { commissionService } from '../application/commission.service.js';
import { getCurrentSubscription, getCommissionRate } from '../../organisations/application/current-subscription.service.js';

const nodeMap: Record<number, any> = {
  20: { id: 20, parent_id: null },
  30: { id: 30, parent_id: 20 },
  40: { id: 40, parent_id: 30 },
  50: { id: 50, parent_id: 40 },
};

beforeEach(() => {
  h.calls.length = 0;
  h.executeImpl = undefined;
  vi.mocked(getCurrentSubscription).mockResolvedValue({ exists: true, planId: 5, planName: 'Pro', fromSnapshot: false } as any);
  vi.mocked(getCommissionRate).mockResolvedValue({ rate: 15, rateType: 'percentage' } as any);
});

describe('COA validation through coaValidationRepository', () => {
  it('walks the active parent chain with repository-owned SQL and derives L3/L4', async () => {
    h.executeImpl = async (sql, params) => {
      if (sql.includes('SELECT id, parent_id')) {
        const row = nodeMap[Number(params[0])];
        return row ? [[row], []] : [[], []];
      }
      return [[], []];
    };
    const validator = new CoaLevelValidator();
    expect(await validator.getAccountLevel(40)).toBe(3);
    expect(await validator.getAccountLevel(50)).toBe(4);
    expect(h.calls.filter((c) => c.sql.includes('SELECT id, parent_id')).length).toBeGreaterThan(2);
    expect(h.calls.every((c) => /chart_of_accounts|subscription_plan_rates|branches/.test(c.sql))).toBe(true);
  });

  it('rejects an org account attached to a non-L3 parent and accepts an L3 parent', async () => {
    h.executeImpl = async (_sql, params) => {
      const row = nodeMap[Number(params[0])];
      return row ? [[row], []] : [[], []];
    };
    const validator = new CoaLevelValidator();
    await expect(validator.validateAccountCreation(30, 77, 'unit')).rejects.toThrow('Organization accounts must attach to L3 parent');
    expect(await validator.validateAccountCreation(40, 77, 'unit')).toBe(4);
  });

  it('allows an L4 leaf to be postable and blocks it again when it has active children', async () => {
    let childRows: any[] = [];
    h.executeImpl = async (sql, params) => {
      if (sql.includes('SELECT id, parent_id')) {
        const row = nodeMap[Number(params[0])];
        return row ? [[row], []] : [[], []];
      }
      if (sql.includes('SELECT is_active')) return [[{ is_active: 1 }], []];
      if (sql.includes('SELECT 1 FROM chart_of_accounts WHERE parent_id')) return [childRows, []];
      return [[], []];
    };
    const validator = new CoaLevelValidator();
    expect(await validator.isPostable(50)).toBe(true);
    childRows = [{ 1: 1 }];
    validator.clearCache();
    expect(await validator.isPostable(50)).toBe(false);
  });
});

describe('tax resolution through taxRateRepository', () => {
  it('prefers the org rate with the exact bind order and keeps canonical 2dp rounding', async () => {
    h.executeImpl = async (sql, params) => {
      if (sql.includes('FROM tax_rates')) return [[{ id: 9, rate: 14, type: 'percentage', tax_category: 'VAT' }], []];
      return [[], []];
    };
    const resolved = await resolveOrgTaxRate(77);
    const taxCall = h.calls.find((c) => c.sql.includes('FROM tax_rates'))!;
    expect(taxCall.params).toEqual([77]);
    expect(taxCall.sql).toContain('(organisation_id = ? OR organisation_id IS NULL)');
    expect(resolved).toEqual({ taxRateId: 9, rate: 14, type: 'percentage', taxCategory: 'VAT' });
    const result = calculateTax(100.05, resolved);
    expect(result.taxAmount).toBe(14.01);
    expect(result.grossAmount).toBe(114.06);
    expect(result.treatment).toBe('taxable');
  });

  it('falls back to the global rate and honours zero-rated/exempt treatment', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('FROM tax_rates')) return [[{ id: 1, rate: 0, type: 'percentage', tax_category: 'ZERO' }], []];
      return [[], []];
    };
    const resolved = await resolveOrgTaxRate(null);
    expect(h.calls.find((c) => c.sql.includes('FROM tax_rates'))!.params).toEqual([]);
    expect(calculateTax(250, resolved).taxAmount).toBe(0);
    expect(calculateTax(250, { taxRateId: 2, rate: 14, type: 'percentage', taxCategory: 'VAT' }, 'exempt').treatment).toBe('exempt');
  });
});

describe('commission calculation through commissionRateRepository', () => {
  it('resolves the branch org and keeps percentage commission arithmetic unchanged', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('FROM branches')) return [[{ organisation_id: 77 }], []];
      return [[], []];
    };
    const result = await commissionService.calculate(12, 'booking', 200);
    expect(h.calls.find((c) => c.sql.includes('FROM branches'))!.params).toEqual([12]);
    expect(result.rate).toBe(15);
    expect(result.commissionAmount).toBe(30);
    expect(result.netAmount).toBe(170);
    expect(result.planId).toBe(5);
  });

  it('keeps fixed-rate commission out of the percentage path', async () => {
    vi.mocked(getCommissionRate).mockResolvedValueOnce({ rate: 10, rateType: 'fixed' } as any);
    h.executeImpl = async () => [[], []];
    const result = await commissionService.calculate(77, 'booking', 200);
    expect(result.commissionAmount).toBe(10);
    expect(result.netAmount).toBe(190);
  });

  it('uses the repository-owned live rate lookup with the canonical entity keys', async () => {
    vi.mocked(getCommissionRate).mockResolvedValueOnce({ rate: 0, rateType: 'percentage' } as any);
    h.executeImpl = async (sql) => {
      if (sql.includes('subscription_plan_rates')) return [[{ amount: 12, rate_type: 'percentage' }], []];
      return [[], []];
    };
    const result = await commissionService.calculate(77, 'booking', 100);
    const rateCall = h.calls.find((c) => c.sql.includes('subscription_plan_rates'))!;
    expect(rateCall.params[0]).toBe(5);
    expect(rateCall.params.length).toBeGreaterThan(1);
    expect(result.rate).toBe(12);
    expect(result.commissionAmount).toBe(12);
  });
});
