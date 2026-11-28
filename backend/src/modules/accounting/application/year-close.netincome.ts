import { yearCloseRepository } from '../infrastructure/repositories/year-close.repository.js';

export interface FiscalYearBalance {
  accountId: number; code: string; name: string;
  type: string; normalSide: string; balance: number;
  totalDebits: number; totalCredits: number;
}

export interface NetIncomeResult {
  totalRevenue: number; totalContraRevenue: number;
  totalExpense: number; totalContraExpense: number;
  netRevenue: number; netExpense: number; netIncome: number;
  accounts: FiscalYearBalance[];
}

export async function calculateFiscalYearNetIncome(
  fiscalYear: number,
  organisationId: number | null,
): Promise<NetIncomeResult> {
  const rows = await yearCloseRepository.fetchFiscalYearBalances(fiscalYear, organisationId);

  const accounts: FiscalYearBalance[] = [];
  let totalRevenue = 0, totalContraRevenue = 0, totalExpense = 0, totalContraExpense = 0;

  for (const r of rows as any[]) {
    const debits = Number(r.totalDebits);
    const credits = Number(r.totalCredits);
    const normalSide = r.normalSide || 'debit';
    const balance = normalSide === 'credit' ? credits - debits : debits - credits;

    accounts.push({
      accountId: r.accountId, code: r.code, name: r.name,
      type: r.type, normalSide, totalDebits: debits, totalCredits: credits, balance,
    });

    if (r.type === 'revenue') totalRevenue += balance;
    else if (r.type === 'contra_revenue') totalContraRevenue += balance;
    else if (r.type === 'expense') totalExpense += balance;
    else if (r.type === 'contra_expense') totalContraExpense += balance;
  }

  const netRevenue = totalRevenue - totalContraRevenue;
  const netExpense = totalExpense - totalContraExpense;
  const rnd = (n: number) => Math.round(n * 100) / 100;

  return {
    totalRevenue: rnd(totalRevenue), totalContraRevenue: rnd(totalContraRevenue),
    totalExpense: rnd(totalExpense), totalContraExpense: rnd(totalContraExpense),
    netRevenue: rnd(netRevenue), netExpense: rnd(netExpense), netIncome: rnd(netRevenue - netExpense),
    accounts: accounts.filter(a => Math.abs(a.balance) > 0.001),
  };
}
