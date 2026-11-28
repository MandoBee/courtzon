import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3306';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

/**
 * Architecture regression for the Accounting presentation layer.
 *
 * Controllers must own only authorization/validation/business rules/audit/event
 * emission/response shaping. All SQL, dynamic WHERE construction, pagination,
 * parameter order and connection/transaction lifecycles live in named repository
 * methods. These tests mock getPool and assert the original SQL, parameter order
 * and transaction semantics are preserved.
 */

const { executeMock, queryMock, getConnectionMock } = vi.hoisted(() => ({
  executeMock: vi.fn(),
  queryMock: vi.fn(),
  getConnectionMock: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: queryMock, getConnection: getConnectionMock }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: vi.fn(), on: vi.fn(), subscribe: vi.fn() },
}));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: vi.fn(async () => true),
  canAccessOrganisation: vi.fn(async () => true),
}));
vi.mock('../../financial/application/coa-validator.service.js', () => ({
  coaValidator: {
    validatePostable: vi.fn(async () => undefined),
    validateAccountCreation: vi.fn(async () => undefined),
    validateTemplateParent: vi.fn(async () => 3),
  },
}));

import { accountingPresentationRepository } from '../infrastructure/repositories/accounting-presentation.repository.js';
import { accountTemplateRepository } from '../infrastructure/repositories/account-template.repository.js';
import { listAccountsHandler, resolveJournalEntityScope } from '../presentation/accounting.controller.js';
import { previewTemplateHandler } from '../presentation/template.controller.js';

const reply = {
  send: (body: any) => body,
  status: () => ({ send: (body: any) => body }),
  header: () => reply,
};

function makeConn(executeImpl?: (sql: string, params?: any[]) => Promise<any>) {
  const execute = vi.fn(async (sql: string, params?: any[]) =>
    executeImpl ? executeImpl(sql, params) : [[], []],
  );
  return {
    execute,
    beginTransaction: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    rollback: vi.fn(async () => undefined),
    release: vi.fn(() => undefined),
  };
}

beforeEach(() => {
  executeMock.mockReset();
  queryMock.mockReset();
  getConnectionMock.mockReset();
  executeMock.mockResolvedValue([[], []]);
  queryMock.mockResolvedValue([[], []]);
});

describe('presentation layer contains zero direct database access', () => {
  const forbidden = ['getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query'];
  const sqlStatements = ['SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM'];

  it.each([
    ['accounting.controller.ts', '../presentation/accounting.controller.ts'],
    ['template.controller.ts', '../presentation/template.controller.ts'],
  ])('%s has no DB primitives and no raw SQL', (_label, relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of forbidden) expect(source).not.toContain(token);
    for (const token of sqlStatements) expect(source).not.toContain(token);
  });
});

describe('accountingPresentationRepository — read parity', () => {
  it('listAccounts keeps the original COA tree SQL and returns rows unchanged', async () => {
    const rows = [{ id: 1, code: '1000' }];
    executeMock.mockResolvedValueOnce([rows, []]);

    const result = await accountingPresentationRepository.listAccounts();

    expect(result).toBe(rows);
    expect(executeMock).toHaveBeenCalledTimes(1);
    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain('SELECT a.*, p.name AS parent_name, p.code AS parent_code');
    expect(sql).toContain('WHERE a.is_active = 1');
    expect(sql).toContain('ORDER BY a.code');
    expect(params).toBeUndefined();
  });

  it('findAccountByCodeAndOrg keeps [code, orgId, orgId] parameter order', async () => {
    executeMock.mockResolvedValueOnce([[{ id: 9 }], []]);

    const rows = await accountingPresentationRepository.findAccountByCodeAndOrg('5100', 7);

    expect(rows).toEqual([{ id: 9 }]);
    expect(executeMock.mock.calls[0][1]).toEqual(['5100', 7, 7]);
  });

  it('the controller still shapes listAccounts exactly as { data: rows }', async () => {
    const rows = [{ id: 1, code: '1000' }];
    executeMock.mockResolvedValueOnce([rows, []]);

    const response = await listAccountsHandler({} as any, reply as any);

    expect(response).toEqual({ data: rows });
  });
});

describe('accountingPresentationRepository — journal entity scope', () => {
  it('validates an organisation and a merchant seller through the canonical queries', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 88 }], []])
      .mockResolvedValueOnce([[{ seller_id: 88 }], []]);

    const result = await accountingPresentationRepository.resolveJournalEntityScope('merchant', 88);

    expect(result).toEqual({
      result: { condition: 'gl.organisation_id = ?', params: [88] },
      organisationExists: true,
      sellerExists: true,
    });
    expect(executeMock.mock.calls[0][0]).toContain('FROM organisations');
    expect(executeMock.mock.calls[0][1]).toEqual([88]);
    expect(executeMock.mock.calls[1][0]).toContain('FROM products');
    expect(executeMock.mock.calls[1][1]).toEqual([88]);
  });

  it('controller still enforces "merchant not found" with the same error type', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 77 }], []])
      .mockResolvedValueOnce([[], []]);

    await expect(resolveJournalEntityScope({ entityType: 'merchant', entityId: '77' }, 1))
      .rejects.toThrow(/Merchant not found/);
  });
});

describe('accountingPresentationRepository — journal transaction', () => {
  it('owns sequence, ledger insert order, commit and release', async () => {
    const conn = makeConn((sql: string) => {
      if (sql.includes('MAX(source_id)')) return [[{ n: 7 }], []];
      if (sql.includes('INSERT INTO ledger_entries')) return [{ insertId: 41 }, []];
      if (sql.includes('INSERT INTO general_ledger')) return [{}, []];
      return [[], []];
    });
    getConnectionMock.mockResolvedValue(conn);

    const result = await accountingPresentationRepository.createJournalTransaction({
      transactionId: 'journal_1_1',
      periodId: 5,
      organisationId: 12,
      entryDate: '2026-08-14',
      refType: 'journal',
      refId: null,
      userId: 1,
      now: '2026-08-14 10:00:00',
      lines: [
        { accountId: 11, debit: 100, credit: 0, side: 'debit', amount: 100, description: 'line' },
        { accountId: 22, debit: 0, credit: 100, side: 'credit', amount: 100, description: 'line' },
      ],
    });

    expect(result).toEqual({ entryIds: [41, 41], journalSourceId: 7 });
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(conn.execute).toHaveBeenCalledTimes(5);
    expect(conn.execute.mock.calls[0][0]).toContain("source_type = 'journal'");
    expect(conn.execute.mock.calls[1][1]).toEqual([
      'journal_1_1', 7, 5, 12, 11, 'debit', 100, 'line', '7', '2026-08-14 10:00:00',
    ]);
    expect(conn.execute.mock.calls[2][1]).toEqual([
      41, 12, 5, 11, '2026-08-14', 100, 0, 'journal', null, 'line', 1,
    ]);
  });

  it('rolls back and releases when commit fails', async () => {
    const conn = makeConn((sql: string) => {
      if (sql.includes('MAX(source_id)')) return [[{ n: 3 }], []];
      if (sql.includes('INSERT INTO ledger_entries')) return [{ insertId: 1 }, []];
      return [[], []];
    });
    conn.commit.mockRejectedValueOnce(new Error('commit failed'));
    getConnectionMock.mockResolvedValue(conn);

    await expect(accountingPresentationRepository.createJournalTransaction({
      transactionId: 'journal_2_1',
      periodId: 5,
      organisationId: null,
      entryDate: '2026-08-14',
      refType: 'journal',
      refId: null,
      userId: 1,
      now: '2026-08-14 10:00:00',
      lines: [{ accountId: 1, debit: 1, credit: 0, side: 'debit', amount: 1, description: null }],
    })).rejects.toThrow('commit failed');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('accountingPresentationRepository — grouped journal list', () => {
  it('keeps dynamic WHERE order, pagination and composite group hydration', async () => {
    executeMock.mockImplementation(async (sql: string) => {
      if (sql.includes('COUNT(*) AS total')) return [[{ total: 2 }], []];
      return [[{
        id: 9, account_code: '1000', account_name: 'Cash', debit: 10, credit: 0,
      }], []];
    });
    queryMock.mockResolvedValue([[
      {
        group_id: 1, entry_date: '2026-08-14', description: 'group',
        reference_type: 'journal', reference_id: 3, organisation_id: 12,
      },
    ], []]);

    const result = await accountingPresentationRepository.listJournalEntriesGrouped({
      organisationId: '12',
      entityScope: { condition: 'gl.organisation_id = ?', params: [12] },
      from: '2026-08-01',
      to: '2026-08-31',
      referenceType: 'journal',
      referenceId: '3',
    }, '2', '10');

    expect(result.total).toBe(2);
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(10);
    expect(queryMock.mock.calls[0][0]).toContain('GROUP BY gl.entry_date, gl.description');
    expect(queryMock.mock.calls[0][1].slice(-2)).toEqual([10, 10]);
    const countParams = executeMock.mock.calls[0][1];
    expect(countParams).toEqual([12, 12, '2026-08-01', '2026-08-31', 'journal', 3]);
    expect(executeMock.mock.calls[1][0]).toContain('<=> ?');
  });
});

describe('accountingPresentationRepository — invoice posting policy', () => {
  it('executes the policy inside the transaction and commits canonical dual entries', async () => {
    const conn = makeConn();
    getConnectionMock.mockResolvedValue(conn);
    const buildEntries = vi.fn(() => [{
      sourceType: 'invoice', sourceId: 5, eventType: 'invoice_issue', orgId: null,
      periodId: 4, accountId: 100, entryDate: '2026-08-14', debit: 50, credit: 0,
      refType: 'invoice', refId: 5, userId: 1, description: 'debit',
    }, {
      sourceType: 'invoice', sourceId: 5, eventType: 'invoice_issue', orgId: null,
      periodId: 4, accountId: 200, entryDate: '2026-08-14', debit: 0, credit: 50,
      refType: 'invoice', refId: 5, userId: 1, description: 'credit',
    }]);

    await accountingPresentationRepository.issueInvoiceTransaction(5, 4, { buildEntries });

    expect(buildEntries).toHaveBeenCalledTimes(1);
    expect(conn.execute.mock.calls[0][0]).toBe("UPDATE invoices SET status = 'issued' WHERE id = ?");
    expect(conn.execute.mock.calls[0][1]).toEqual([5]);
    expect(conn.execute.mock.calls[1][0]).toContain('INSERT INTO ledger_entries');
    expect(conn.execute.mock.calls[1][1]).toContain('debit');
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the posting policy rejects a configuration', async () => {
    const conn = makeConn();
    getConnectionMock.mockResolvedValue(conn);

    await expect(accountingPresentationRepository.issueInvoiceTransaction(5, 4, {
      buildEntries: () => { throw new Error('Missing required account mapping for invoice_issue'); },
    })).rejects.toThrow('Missing required account mapping for invoice_issue');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});

describe('accountTemplateRepository — apply parity', () => {
  it('generates codes and checks existence on the transaction connection', async () => {
    const conn = makeConn((sql: string, params?: any[]) => {
      if (sql.includes('WHERE organisation_id = ? AND code = ?')) {
        return params && params[1] === '1000' ? [[{ id: 1 }], []] : [[], []];
      }
      if (sql.includes('INSERT INTO chart_of_accounts')) return [{ insertId: 77 }, []];
      return [[], []];
    });
    getConnectionMock.mockResolvedValue(conn);
    const validateParent = vi.fn(async () => 3);

    const result = await accountTemplateRepository.applyTemplateTransaction(
      9,
      12,
      [{ l3_parent_code: 'L3', code: '1000', name: 'Cash', account_type: 'asset', normal_side: 'debit', description: null }],
      { validateParent },
    );

    expect(validateParent).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ created: [77], skipped: [] });
    expect(conn.execute.mock.calls.some((c) => c[1] && c[1][1] === '1000-1')).toBe(true);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(conn.execute.mock.calls.every((c) => typeof c[0] === 'string')).toBe(true);
  });

  it('preview handler still calls the named repository helpers', async () => {
    executeMock
      .mockResolvedValueOnce([[{ id: 1, l3_parent_code: 'L3', code: '1000', name: 'Cash', account_type: 'asset', normal_side: 'debit', is_postable: 1, display_order: 1 }], []])
      .mockResolvedValueOnce([[{ id: 3 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[], []]);

    const response: any = await previewTemplateHandler(
      { query: { templateId: '9', organisationId: '12' } } as any,
      reply as any,
    );

    expect(response.data[0]).toMatchObject({
      proposed_code: '1000',
      l3_parent_id: 3,
      already_exists: false,
      status: 'will_create',
    });
  });
});
