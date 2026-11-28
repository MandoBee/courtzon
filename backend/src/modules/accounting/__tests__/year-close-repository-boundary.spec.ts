import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 WAVE B — Module 18 (Accounting application layer).
 *
 * getPool is mocked. No DB, Docker, migration, seed, Live or financial
 * environment is touched. These specs pin SQL ownership, exact bind order,
 * tenant scope, transaction boundaries, event/audit ordering and the retained
 * net-income / year-close business rules after the extraction.
 */
const m = vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
  return {
    getPool: vi.fn(),
    execute: vi.fn(),
    getConnection: vi.fn(),
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
    connExecute: vi.fn(),
    emit: vi.fn(),
    recordAudit: vi.fn(),
    resolveMapping: vi.fn(),
    validatePostable: vi.fn(),
    createEntries: vi.fn(),
    projectEntries: vi.fn(),
    order: [] as string[],
    netRows: [] as any[],
    periodRows: [] as any[],
    period12Rows: [] as any[],
    completedRows: [] as any[],
    cycleRows: [] as any[],
    entryRows: [] as any[],
    historyRows: [] as any[],
    existingCloseRows: [] as any[],
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: m.getPool }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: m.recordAudit }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: m.emit, on: vi.fn(), subscribe: vi.fn() },
}));
vi.mock('../../financial/application/accounting-engine.service.js', () => ({
  accountingEngineService: { resolveMapping: m.resolveMapping },
}));
vi.mock('../../financial/application/coa-validator.service.js', () => ({
  coaValidator: { validatePostable: m.validatePostable },
}));
vi.mock('../../financial/infrastructure/repositories/ledger.repository.js', () => ({
  ledgerRepository: { createEntries: m.createEntries },
}));
vi.mock('../../financial/application/gl-projection.service.js', () => ({
  glProjectionService: { projectEntries: m.projectEntries },
}));

import { yearClosingService } from '../application/year-closing.service.js';
import { calculateFiscalYearNetIncome } from '../application/year-close.netincome.js';

const conn = {
  beginTransaction: m.beginTransaction,
  commit: m.commit,
  rollback: m.rollback,
  release: m.release,
  execute: m.connExecute,
};

const revenue = {
  accountId: 4110, code: '4110', name: 'Revenue', type: 'revenue',
  normalSide: 'credit', totalDebits: '0', totalCredits: '100',
};
const expense = {
  accountId: 5200, code: '5200', name: 'Expense', type: 'expense',
  normalSide: 'debit', totalDebits: '40', totalCredits: '0',
};

function periods(status12 = 'open') {
  return Array.from({ length: 12 }, (_, i) => ({
    period_number: i + 1,
    status: i < 11 ? 'closed' : status12,
  }));
}

function calls(execute: ReturnType<typeof vi.fn>) {
  return execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as any[] }));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.order.length = 0;
  m.netRows = [];
  m.periodRows = [];
  m.period12Rows = [];
  m.completedRows = [];
  m.cycleRows = [];
  m.entryRows = [];
  m.historyRows = [];
  m.existingCloseRows = [];

  m.getPool.mockReturnValue({ execute: m.execute, query: vi.fn(), getConnection: m.getConnection });
  m.getConnection.mockResolvedValue(conn);
  m.beginTransaction.mockImplementation(async () => { m.order.push('begin'); });
  m.commit.mockImplementation(async () => { m.order.push('commit'); });
  m.rollback.mockImplementation(async () => { m.order.push('rollback'); });
  m.release.mockImplementation(() => { m.order.push('release'); });
  m.emit.mockImplementation(() => { m.order.push('emit'); });
  m.recordAudit.mockImplementation(async () => { m.order.push('audit'); });
  m.resolveMapping.mockResolvedValue([{ accountId: 900 }]);
  m.validatePostable.mockResolvedValue(undefined);
  m.createEntries.mockImplementation(async (entries: any[]) => entries.map((_, i) => 300 + i));
  m.projectEntries.mockResolvedValue(undefined);

  m.execute.mockImplementation(async (sql: string) => {
    const s = String(sql);
    if (s.includes('FROM chart_of_accounts coa')) return [m.netRows, []];
    if (s.includes('SELECT period_number, status')) return [m.periodRows, []];
    if (s.includes('SELECT id FROM accounting_periods')) return [m.period12Rows, []];
    if (s.includes('SELECT yc.*')) return [m.historyRows, []];
    if (s.includes('FROM year_close_cycles')) return [m.cycleRows, []];
    if (s.includes("AND status = 'completed'")) return [m.completedRows, []];
    if (s.includes('FROM ledger_entries le')) return [m.entryRows, []];
    if (s.includes('FROM chart_of_accounts WHERE id = ?')) {
      return [[{ id: 900, code: '3900', name: 'Retained Earnings' }], []];
    }
    return [[], []];
  });

  m.connExecute.mockImplementation(async (sql: string) => {
    const s = String(sql);
    if (s.includes('SELECT id FROM year_closings')) return [m.existingCloseRows, []];
    if (s.startsWith('INSERT INTO year_closings')) return [{ insertId: 70 }, []];
    if (s.includes('MAX(cycle_number)')) return [[{ max_cycle: 2 }], []];
    if (s.includes('INSERT INTO year_close_cycles')) return [{ insertId: 71 }, []];
    return [{}, []];
  });
});

describe('Wave B module 18 — accounting application contains no DB primitives', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'RowDataPacket', 'mysql2',
  ];

  it.each([
    ['year-closing.service.ts', '../application/year-closing.service.ts'],
    ['year-close.netincome.ts', '../application/year-close.netincome.ts'],
  ])('%s owns no SQL and no connection', (_label, relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('Wave B module 18 — net income through the repository', () => {
  it('keeps platform-scope SQL and bind order, plus the original rounding and filtering', async () => {
    m.netRows = [revenue, expense, {
      accountId: 4111, code: '4111', name: 'Zero', type: 'revenue',
      normalSide: 'credit', totalDebits: '0.001', totalCredits: '0.001',
    }];

    const result = await calculateFiscalYearNetIncome(2026, null);

    expect(result).toEqual({
      totalRevenue: 100, totalContraRevenue: 0, totalExpense: 40, totalContraExpense: 0,
      netRevenue: 100, netExpense: 40, netIncome: 60,
      accounts: [
        expect.objectContaining({ accountId: 4110, balance: 100, totalDebits: 0, totalCredits: 100 }),
        expect.objectContaining({ accountId: 5200, balance: 40, totalDebits: 40, totalCredits: 0 }),
      ],
    });
    const [sql, params] = m.execute.mock.calls[0];
    expect(sql).toContain('AND coa.organisation_id IS NULL');
    expect(sql).not.toContain('AND gl.organisation_id = ?');
    expect(params).toEqual(['2026-01-01', '2026-12-31']);
  });

  it('keeps tenant scope in both GL and COA bind positions', async () => {
    m.netRows = [revenue, expense];
    const result = await calculateFiscalYearNetIncome(2026, 88);

    expect(result.netIncome).toBe(60);
    const [sql, params] = m.execute.mock.calls[0];
    expect(sql).toContain('AND gl.organisation_id = ?');
    expect(sql).toContain('(coa.organisation_id IS NULL OR coa.organisation_id = ?)');
    expect(params).toEqual(['2026-01-01', '2026-12-31', 88, 88]);
  });

  it('returns zeroed totals and no accounts on an empty result', async () => {
    const result = await calculateFiscalYearNetIncome(2027, null);

    expect(result).toEqual({
      totalRevenue: 0, totalContraRevenue: 0, totalExpense: 0, totalContraExpense: 0,
      netRevenue: 0, netExpense: 0, netIncome: 0, accounts: [],
    });
  });

  it('propagates a repository read error unchanged', async () => {
    const failure = Object.assign(new Error('select failed'), { code: 'ER_NO_SUCH_TABLE' });
    m.execute.mockRejectedValueOnce(failure);

    await expect(calculateFiscalYearNetIncome(2026, null)).rejects.toBe(failure);
  });
});

describe('Wave B module 18 — year close transaction', () => {
  beforeEach(() => {
    m.periodRows = periods('open');
    m.period12Rows = [{ id: 12 }];
    m.netRows = [revenue];
  });

  it('posts a balanced closing journal, commits before emit/audit, and keeps tenant binds', async () => {
    const result = await yearClosingService.closeYear(2026, 12, 5);

    expect(result).toEqual({
      yearClosingsId: 70, cycleId: 71, fiscalYear: 2026, netIncome: 100,
      entryCount: 2, periodsLocked: 12, status: 'completed',
    });
    expect(m.order).toEqual(['begin', 'commit', 'release', 'emit', 'audit']);
    expect(m.rollback).not.toHaveBeenCalled();
    expect(m.resolveMapping).toHaveBeenCalledWith('year_close', 12);
    expect(m.validatePostable).toHaveBeenCalledWith(900, 'Year Close');
    expect(m.validatePostable).toHaveBeenCalledWith(4110, 'Year Close');

    const writes = calls(m.connExecute);
    expect(writes).toHaveLength(7);
    expect(writes.map((w) => w.sql)).toEqual([
      `SELECT id FROM year_closings WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
      `INSERT INTO year_closings (organisation_id, fiscal_year, net_income, retained_earnings_account_id, status, created_by)
           VALUES (?, ?, ?, ?, 'pending', ?)`,
      `SELECT COALESCE(MAX(cycle_number), 0) AS max_cycle FROM year_close_cycles WHERE year_closings_id = ?`,
      `INSERT INTO year_close_cycles (year_closings_id, cycle_number, net_income, entry_count, status)
         VALUES (?, ?, ?, ?, 'pending')`,
      `UPDATE accounting_periods SET status = 'locked' WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
      `UPDATE year_closings SET status = 'completed', close_count = close_count + 1 WHERE id = ?`,
      `UPDATE year_close_cycles SET status = 'completed', entry_count = ? WHERE id = ?`,
    ]);
    expect(writes[0].params).toEqual([2026, 12, 12]);
    expect(writes[1].sql).toContain("INSERT INTO year_closings");
    expect(writes[1].params).toEqual([12, 2026, 100, 900, 5]);
    expect(writes[2].params).toEqual([70]);
    expect(writes[3].params).toEqual([70, 3, 100, 2]);
    expect(writes[4].sql).toContain("SET status = 'locked'");
    expect(writes[4].params).toEqual([2026, 12, 12]);
    expect(writes[5].params).toEqual([70]);
    expect(writes[6].params).toEqual([2, 71]);

    expect(m.createEntries).toHaveBeenCalledTimes(1);
    const entries = vi.mocked(m.createEntries).mock.calls[0][0] as any[];
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.side)).toEqual(['debit', 'credit']);
    expect(entries.every((e) => e.sourceId === 71 && e.sourceType === 'year_close' && e.organisationId === 12 && e.currency === 'EGP')).toBe(true);
    expect(m.projectEntries).toHaveBeenCalledWith(expect.any(Array), 12, conn);

    expect(m.emit).toHaveBeenCalledWith('accounting:entry-recorded', {
      eventType: 'year_close', sourceType: 'year_close', sourceId: 71, organisationId: 12,
    });
    expect(m.recordAudit).toHaveBeenCalledWith({
      actorId: 5, action: 'ACCOUNTING.YEAR_CLOSE', entityType: 'year_closings', entityId: 70,
      afterState: { fiscalYear: 2026, organisationId: 12, netIncome: 100, entryCount: 2 },
    });
  });

  it('reuses an existing year close, keeps platform binds, and skips empty journals', async () => {
    m.existingCloseRows = [{ id: 70 }];
    m.netRows = [];

    const result = await yearClosingService.closeYear(2026, null, 5);

    expect(result).toMatchObject({ netIncome: 0, entryCount: 0, status: 'completed' });
    const writes = calls(m.connExecute);
    expect(writes[0].params).toEqual([2026, null, null]);
    expect(writes[1].sql).toBe("UPDATE year_closings SET status = 'pending', net_income = ? WHERE id = ?");
    expect(writes[1].params).toEqual([0, 70]);
    expect(writes[3].params).toEqual([70, 3, 0, 0]);
    expect(writes[4].params).toEqual([2026, null, null]);
    expect(m.createEntries).not.toHaveBeenCalled();
    expect(m.projectEntries).not.toHaveBeenCalled();
    expect(m.order).toEqual(['begin', 'commit', 'release', 'emit', 'audit']);
  });

  it('rolls back and rethrows a failure inside the transaction without emit/audit', async () => {
    m.connExecute.mockImplementationOnce(async () => { throw new Error('write failed'); });

    await expect(yearClosingService.closeYear(2026, 12, 5)).rejects.toThrow('write failed');

    expect(m.order).toEqual(['begin', 'rollback', 'release']);
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.emit).not.toHaveBeenCalled();
    expect(m.recordAudit).not.toHaveBeenCalled();
  });

  it('preserves the database error code when ledger posting fails', async () => {
    const failure = Object.assign(new Error('duplicate key uk_dedup'), { code: 'ER_DUP_ENTRY' });
    m.createEntries.mockRejectedValueOnce(failure);

    await expect(yearClosingService.closeYear(2026, 12, 5)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });

    expect(m.order).toEqual(['begin', 'rollback', 'release']);
    expect(m.commit).not.toHaveBeenCalled();
  });

  it('rolls back when commit itself fails', async () => {
    m.commit.mockRejectedValueOnce(new Error('commit failed'));

    await expect(yearClosingService.closeYear(2026, 12, 5)).rejects.toThrow('commit failed');

    expect(m.order).toEqual(['begin', 'rollback', 'release']);
    expect(m.emit).not.toHaveBeenCalled();
    expect(m.recordAudit).not.toHaveBeenCalled();
  });

  it('rejects an invalid year-close precondition before opening a transaction', async () => {
    m.periodRows = periods('locked');

    await expect(yearClosingService.closeYear(2026, null, 5))
      .rejects.toThrow('Period 12 must be open for year close (current: locked)');

    expect(m.getConnection).not.toHaveBeenCalled();
    expect(m.order).toEqual([]);
  });
});

describe('Wave B module 18 — year reopen transaction', () => {
  beforeEach(() => {
    m.completedRows = [{ id: 70, organisation_id: 12 }];
    m.cycleRows = [{ id: 71, cycle_number: 3 }];
    m.entryRows = [
      { side: 'debit', chart_account_id: 4110, amount: '100', description: 'Close 4110 Revenue' },
      { side: 'credit', chart_account_id: 900, amount: '100', description: 'Net income → Retained Earnings' },
    ];
    m.period12Rows = [{ id: 12 }];
  });

  it('reverses every entry, commits before emit/audit, and keeps tenant binds', async () => {
    const result = await yearClosingService.reopenYear(2026, 12, 5, 'Test reopen');

    expect(result).toEqual({ yearClosingsId: 70, cycleId: 71, reversalEntryCount: 2, status: 'reopened' });
    expect(m.order).toEqual(['begin', 'commit', 'release', 'emit', 'audit']);
    expect(m.rollback).not.toHaveBeenCalled();

    const preReads = calls(m.execute);
    expect(preReads[0].params).toEqual([2026, 12, 12]);
    expect(preReads[1].params).toEqual([70]);
    expect(preReads[2].params).toEqual([71]);
    expect(preReads[3].params).toEqual([2026, 12]);
    expect(preReads.map((r) => r.sql)).toEqual([
      `SELECT * FROM year_closings WHERE fiscal_year = ? AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL)) AND status = 'completed'`,
      `SELECT * FROM year_close_cycles WHERE year_closings_id = ? AND status = 'completed' ORDER BY cycle_number DESC LIMIT 1`,
      `SELECT le.* FROM ledger_entries le
       WHERE le.source_type = 'year_close' AND le.source_id = ? AND le.event_type = 'year_close'
       ORDER BY le.id`,
      `SELECT id FROM accounting_periods WHERE fiscal_year = ? AND period_number = 12 AND organisation_id = ?`,
    ]);

    const writes = calls(m.connExecute);
    expect(writes).toHaveLength(5);
    expect(writes.map((w) => w.sql)).toEqual([
      `UPDATE accounting_periods SET status = 'open', closed_at = NULL, closed_by = NULL WHERE fiscal_year = ? AND period_number = 12 AND (organisation_id = ? OR (? IS NULL AND organisation_id IS NULL))`,
      `INSERT INTO year_close_cycles (year_closings_id, cycle_number, net_income, entry_count, status)
         VALUES (?, ?, 0, ?, 'pending')`,
      `UPDATE year_close_cycles SET status = 'reversed' WHERE id = ?`,
      `UPDATE year_close_cycles SET status = 'completed', entry_count = ? WHERE id = ?`,
      `UPDATE year_closings SET status = 'reopened', reopened_at = NOW(), reopened_by = ?, reopen_reason = ?, reversal_entry_count = ? WHERE id = ?`,
    ]);
    expect(writes[0].sql).toContain("SET status = 'open', closed_at = NULL, closed_by = NULL");
    expect(writes[0].params).toEqual([2026, 12, 12]);
    expect(writes[1].sql).toContain('VALUES (?, ?, 0, ?, \'pending\')');
    expect(writes[1].params).toEqual([70, 4, 2]);
    expect(writes[2].params).toEqual([71]);
    expect(writes[3].params).toEqual([2, 71]);
    expect(writes[4].sql).toContain('reopened_at = NOW()');
    expect(writes[4].params).toEqual([5, 'Test reopen', 2, 70]);

    const entries = vi.mocked(m.createEntries).mock.calls[0][0] as any[];
    expect(entries.map((e) => e.side)).toEqual(['credit', 'debit']);
    expect(entries.every((e) => e.sourceType === 'year_close_reopen' && e.sourceId === 71 && e.organisationId === 12)).toBe(true);
    expect(entries[0].description).toBe('REVERSAL: Close 4110 Revenue');
    expect(m.projectEntries).toHaveBeenCalledWith(expect.any(Array), 12, conn);

    expect(m.emit).toHaveBeenCalledWith('accounting:entry-recorded', {
      eventType: 'year_close_reopen', sourceType: 'year_close_reopen', sourceId: 71, organisationId: 12,
    });
    expect(m.recordAudit).toHaveBeenCalledWith({
      actorId: 5, action: 'ACCOUNTING.YEAR_CLOSE.REOPEN', entityType: 'year_closings', entityId: 70,
      afterState: { fiscalYear: 2026, organisationId: 12, reason: 'Test reopen', reversalEntryCount: 2 },
    });
  });

  it('reports missing close, missing cycle and empty entry sets without a transaction', async () => {
    m.completedRows = [];
    await expect(yearClosingService.reopenYear(2026, null, 5, 'x'))
      .rejects.toThrow('No completed year close found for this fiscal year');

    m.completedRows = [{ id: 70, organisation_id: null }];
    m.cycleRows = [];
    await expect(yearClosingService.reopenYear(2026, null, 5, 'x'))
      .rejects.toThrow('No completed close cycle found');

    m.cycleRows = [{ id: 71, cycle_number: 3 }];
    m.entryRows = [];
    await expect(yearClosingService.reopenYear(2026, null, 5, 'x'))
      .rejects.toThrow('No closing ledger entries found');

    expect(m.getConnection).not.toHaveBeenCalled();
    expect(m.order).toEqual([]);
  });

  it('rolls back and rethrows a failed reopen write', async () => {
    m.connExecute.mockImplementationOnce(async () => { throw new Error('open failed'); });

    await expect(yearClosingService.reopenYear(2026, 12, 5, 'Test reopen')).rejects.toThrow('open failed');

    expect(m.order).toEqual(['begin', 'rollback', 'release']);
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.emit).not.toHaveBeenCalled();
    expect(m.recordAudit).not.toHaveBeenCalled();
  });
});

describe('Wave B module 18 — remaining year-close reads and preview', () => {
  it('keeps history tenant scope and server-side WHERE selection', async () => {
    m.historyRows = [{ id: 1 }];

    expect(await yearClosingService.getHistory(null)).toEqual([{ id: 1 }]);
    expect(calls(m.execute)[0].params).toEqual([]);
    expect(calls(m.execute)[0].sql).toContain('yc.organisation_id IS NULL');

    expect(await yearClosingService.getHistory(88)).toEqual([{ id: 1 }]);
    expect(calls(m.execute)[1].params).toEqual([88]);
    expect(calls(m.execute)[1].sql).toContain('yc.organisation_id = ?');
  });

  it('preserves the preview shape, period status string and retained-account lookup', async () => {
    m.netRows = [revenue];
    m.periodRows = periods('open');

    const preview = await yearClosingService.previewClose(2026, 12);

    expect(preview).toMatchObject({
      fiscalYear: 2026, organisationId: 12, netIncome: 100,
      totalRevenue: 100, totalExpense: 0, affectedAccounts: 1,
      retainedEarningsAccount: { id: 900, code: '3900', name: 'Retained Earnings' },
      estimatedClosingLines: 2,
    });
    expect(preview.periodsStatus).toBe('P1:closed, P2:closed, P3:closed, P4:closed, P5:closed, P6:closed, P7:closed, P8:closed, P9:closed, P10:closed, P11:closed, P12:open');
    expect(m.resolveMapping).toHaveBeenCalledWith('year_close', 12);
    expect(m.validatePostable).toHaveBeenCalledWith(900, 'Year Close Preview');
  });

  it('rejects a fiscal year without exactly twelve periods', async () => {
    m.periodRows = periods('open').slice(0, 11);

    await expect(yearClosingService.previewClose(2026, null))
      .rejects.toThrow('Fiscal year 2026 has 11 periods (expected 12)');
  });
});
