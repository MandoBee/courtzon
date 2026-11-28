import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * WAVE B / Module 2 — journal posting remains balanced, idempotent and atomic
 * while all SQL lives in named repositories.
 *
 * getPool is mocked; ledger/GL/mapping are mocked boundaries, but the REAL
 * postAccountingEvent orchestration, transaction helper, balance validator and
 * post-commit event ordering are exercised.
 */
const h = vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  return {
    tx: [] as string[],
    posted: new Set<string>(),
    entries: [] as any[][],
    emitted: [] as Array<{ name: string; payload: any }>,
    mappingCalls: [] as Array<{ eventType: string; organisationId: number | null }>,
    validated: [] as Array<{ ids: number[]; organisationId: number | null }>,
    glCalls: [] as Array<{ date: string; organisationId: number | null }>,
    projectCalls: [] as any[],
    buildCalls: [] as any[],
  };
});

vi.mock('../../../database/mysql.js', () => {
  const conn = {
    beginTransaction: async () => { h.tx.push('begin'); },
    commit: async () => { h.tx.push('commit'); },
    rollback: async () => { h.tx.push('rollback'); },
    release: () => { h.tx.push('release'); },
    execute: async () => [{}, []],
    query: async () => [[], []],
  };
  return {
    getPool: () => ({
      getConnection: async () => conn,
      execute: async () => [[], []],
      query: async () => [[], []],
    }),
  };
});

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: {
    on: vi.fn(),
    subscribe: vi.fn(),
    emit: vi.fn((name: string, payload: any) => { h.emitted.push({ name, payload }); }),
  },
}));

vi.mock('../../../shared/utils/business-date.js', () => ({
  getLocalBusinessDate: vi.fn(async () => '2026-11-26'),
}));

vi.mock('../infrastructure/repositories/ledger.repository.js', () => ({
  ledgerRepository: {
    hasPosting: vi.fn(async (sourceType: string, sourceId: number, eventType: string) =>
      h.posted.has(`${sourceType}:${sourceId}:${eventType}`)),
    createEntries: vi.fn(async (entries: any[]) => {
      const debit = entries.reduce((t, e) => t + (e.side === 'debit' ? Number(e.amount) : 0), 0);
      const credit = entries.reduce((t, e) => t + (e.side === 'credit' ? Number(e.amount) : 0), 0);
      if (Math.abs(debit - credit) > 0.001) throw new Error('unbalanced journal reached persistence');
      h.entries.push(entries);
      const first = entries[0];
      h.posted.add(`${first.sourceType}:${first.sourceId}:${first.eventType}`);
      return entries.map((_, i) => 100 + i);
    }),
  },
}));

vi.mock('../application/gl-projection.service.js', () => ({
  glProjectionService: {
    resolvePeriod: vi.fn(async (date: string, organisationId: number | null) => {
      h.glCalls.push({ date, organisationId });
      return 12;
    }),
    validateOpenPeriod: vi.fn(async () => undefined),
    projectEntries: vi.fn(async (entries: any[], periodId: number, conn: any) => {
      h.projectCalls.push({ entries, periodId, hasConn: Boolean(conn) });
    }),
  },
}));

vi.mock('../application/accounting-engine.service.js', () => ({
  CONCEPT_ACCOUNT_CODE_DEFAULTS: {},
  accountingEngineService: {
    resolveMapping: vi.fn(async (eventType: string, organisationId: number | null) => {
      h.mappingCalls.push({ eventType, organisationId });
      return [
        { concept: 'payment_clearing', accountId: 101 },
        { concept: 'revenue', accountId: 202 },
      ];
    }),
    validateAccounts: vi.fn(async (ids: number[], organisationId: number | null) => {
      h.validated.push({ ids, organisationId });
    }),
    buildLedgerLines: vi.fn((_eventType: string, _mapping: any, amounts: Record<string, number>) => {
      const debit = Number(amounts.payment_clearing ?? 0);
      const credit = Number(amounts.revenue ?? 0);
      h.buildCalls.push({ debit, credit });
      return [
        { concept: 'payment_clearing', side: 'debit', accountId: 101, amount: debit },
        { concept: 'revenue', side: 'credit', accountId: 202, amount: credit },
      ];
    }),
    validateBalance: vi.fn((lines: any[]) => {
      const debit = lines.reduce((t, l) => t + (l.side === 'debit' ? Number(l.amount) : 0), 0);
      const credit = lines.reduce((t, l) => t + (l.side === 'credit' ? Number(l.amount) : 0), 0);
      if (Math.abs(debit - credit) > 0.001) throw new Error('unbalanced mapped lines');
    }),
  },
}));

import { postAccountingEvent } from '../application/accounting-event.listener.js';
import { ledgerRepository } from '../infrastructure/repositories/ledger.repository.js';
import { accountingEngineService } from '../application/accounting-engine.service.js';
import { glProjectionService } from '../application/gl-projection.service.js';

const ARGS = [
  'booking_card_payment', 'booking', 4242, 77,
  { payment_clearing: 100, revenue: 100 }, 'EGP', 'wave-b journal unit',
] as const;

function resetState() {
  h.tx.length = 0;
  h.posted.clear();
  h.entries.length = 0;
  h.emitted.length = 0;
  h.mappingCalls.length = 0;
  h.validated.length = 0;
  h.glCalls.length = 0;
  h.projectCalls.length = 0;
  h.buildCalls.length = 0;
  vi.clearAllMocks();
}

const balance = (entries: any[]) => {
  const debit = entries.reduce((t, e) => t + (e.side === 'debit' ? Number(e.amount) : 0), 0);
  const credit = entries.reduce((t, e) => t + (e.side === 'credit' ? Number(e.amount) : 0), 0);
  return { debit, credit };
};

describe('WAVE B journal posting keeps the accounting contract', () => {
  beforeEach(resetState);

  it('posts one balanced journal, commits, then emits after commit', async () => {
    const posted = await postAccountingEvent(...ARGS);

    expect(posted).toBe(true);
    expect(h.entries).toHaveLength(1);
    expect(h.entries[0]).toHaveLength(2);
    expect(h.buildCalls).toEqual([{ debit: 100, credit: 100 }]);
    expect(balance(h.entries[0])).toEqual({ debit: 100, credit: 100 });
    expect(h.mappingCalls).toEqual([{ eventType: 'booking_card_payment', organisationId: 77 }]);
    expect(h.validated).toEqual([{ ids: [101, 202], organisationId: 77 }]);
    expect(h.glCalls).toEqual([{ date: '2026-11-26', organisationId: 77 }]);
    expect(h.projectCalls).toHaveLength(1);
    expect(h.projectCalls[0]).toMatchObject({ periodId: 12, hasConn: true });
    expect(h.tx).toEqual(['begin', 'commit', 'release']);
    expect(h.emitted).toEqual([{
      name: 'accounting:entry-recorded',
      payload: { eventType: 'booking_card_payment', sourceType: 'booking', sourceId: 4242, organisationId: 77 },
    }]);
  });

  it('skips an already-posted event without opening a transaction or emitting', async () => {
    h.posted.add('booking:4242:booking_card_payment');
    await expect(postAccountingEvent(...ARGS)).resolves.toBe(false);
    expect(h.tx).toEqual([]);
    expect(h.entries).toEqual([]);
    expect(h.emitted).toEqual([]);
  });

  it('rejects an unbalanced mapping before any repository write', async () => {
    vi.mocked(accountingEngineService.validateBalance).mockImplementationOnce(() => {
      throw new Error('unbalanced mapped lines');
    });
    await expect(postAccountingEvent(
      'booking_card_payment', 'booking', 4243, 77,
      { payment_clearing: 100, revenue: 99 }, 'EGP', 'unbalanced',
    )).rejects.toThrow('unbalanced mapped lines');
    expect(h.tx).toEqual([]);
    expect(ledgerRepository.createEntries).not.toHaveBeenCalled();
  });

  it('treats ER_DUP_ENTRY as an idempotent rollback with no post-commit signal', async () => {
    vi.mocked(ledgerRepository.createEntries).mockRejectedValueOnce(
      Object.assign(new Error('duplicate key uk_dedup'), { code: 'ER_DUP_ENTRY' }),
    );
    await expect(postAccountingEvent(...ARGS)).resolves.toBe(false);
    expect(h.tx).toEqual(['begin', 'rollback', 'release']);
    expect(h.emitted).toEqual([]);
    expect(h.projectCalls).toEqual([]);
  });

  it('rolls back and rethrows a genuine persistence failure', async () => {
    vi.mocked(ledgerRepository.createEntries).mockRejectedValueOnce(new Error('connection lost'));
    await expect(postAccountingEvent(...ARGS)).rejects.toThrow('connection lost');
    expect(h.tx).toEqual(['begin', 'rollback', 'release']);
    expect(h.emitted).toEqual([]);
  });

  it('carries a different tenant organisation through mapping, GL and the event payload', async () => {
    await postAccountingEvent(
      'booking_card_payment', 'booking', 4244, 88,
      { payment_clearing: 50, revenue: 50 }, 'USD', 'tenant isolation',
    );
    expect(h.validated).toEqual([{ ids: [101, 202], organisationId: 88 }]);
    expect(h.glCalls).toEqual([{ date: '2026-11-26', organisationId: 88 }]);
    expect(h.entries[0].every((line: any) => line.organisationId === 88)).toBe(true);
    expect(h.emitted[0].payload.organisationId).toBe(88);
  });
});
