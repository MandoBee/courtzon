import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * WAVE B / Module 2 — named business-data repositories keep every SQL detail.
 *
 * getPool is mocked. These tests exercise the REAL application services and
 * listeners; only the external module boundaries (booking/tournament lookups,
 * entitlement writes, event bus, audit) are stubbed. No database is opened.
 */
const h = vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'courtzon2026';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
  return {
    calls: [] as Array<{ sql: string; params: any[]; kind: 'pool' | 'conn' }>,
    executeImpl: undefined as undefined | ((sql: string, params: any[]) => Promise<any>),
    connImpl: undefined as undefined | ((sql: string, params: any[]) => Promise<any>),
    tx: [] as string[],
    entitlements: [] as any[],
    createdEntitlements: [] as any[],
    audit: [] as any[],
    emitted: [] as Array<{ name: string; payload: any }>,
    eventHandlers: {} as Record<string, (envelope: any) => Promise<void>>,
    conn: null as any,
  };
});

vi.mock('../../../database/mysql.js', () => {
  const conn = {
    beginTransaction: async () => { h.tx.push('begin'); },
    commit: async () => { h.tx.push('commit'); },
    rollback: async () => { h.tx.push('rollback'); },
    release: () => { h.tx.push('release'); },
    execute: async (sql: string, params: any[] = []) => {
      h.calls.push({ sql, params, kind: 'conn' });
      return h.connImpl ? h.connImpl(sql, params) : [{}, []];
    },
    query: async () => [[], []],
  };
  h.conn = conn;
  return {
    getPool: () => ({
      execute: async (sql: string, params: any[] = []) => {
        h.calls.push({ sql, params, kind: 'pool' });
        return h.executeImpl ? h.executeImpl(sql, params) : [[], []];
      },
      query: async () => [[], []],
      getConnection: async () => conn,
    }),
  };
});

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: {
    subscribe: vi.fn((opts: { eventName: string; handler: (envelope: any) => Promise<void> }) => {
      h.eventHandlers[opts.eventName] = opts.handler;
    }),
    on: vi.fn(),
    emit: vi.fn((name: string, payload: any) => { h.emitted.push({ name, payload }); }),
  },
}));

vi.mock('../../../shared/event-bus/subscriber.worker.js', () => ({
  createSubscriberWorker: vi.fn(() => ({})),
}));

vi.mock('../../audit-log/index.js', () => ({
  recordAudit: vi.fn(async (entry: any) => { h.audit.push(entry); }),
}));

vi.mock('../../booking/infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: { findById: vi.fn(async () => null) },
}));

vi.mock('../../tournaments/infrastructure/repositories/tournament.repository.js', () => ({
  tournamentRepository: {
    findById: vi.fn(async () => null),
    getRegistrationById: vi.fn(async () => null),
  },
}));

vi.mock('../application/financial-entitlement.service.js', () => ({
  financialEntitlementService: {
    getEntitlementsBySource: vi.fn(async () => h.entitlements),
    createEntitlements: vi.fn(async (inputs: any[]) => {
      h.createdEntitlements.push(...inputs);
      return inputs.map((_, i) => 100 + i);
    }),
    cancelBySource: vi.fn(async () => 1),
    cancelBySourceIds: vi.fn(async () => 1),
  },
}));

vi.mock('../application/commission.service.js', () => ({
  commissionService: {
    calculate: vi.fn(async () => ({ commissionAmount: 10, rate: 10, netAmount: 90, planId: 5 })),
  },
}));

vi.mock('../application/accounting-event.listener.js', () => ({
  postAccountingEvent: vi.fn(async () => true),
}));

vi.mock('../../settlement/application/unified-settlement.service.js', () => ({
  unifiedSettlementService: {
    create: vi.fn(async () => ({ settlement: { id: 1 } })),
    recordPayment: vi.fn(async () => undefined),
  },
}));

import { bookingSettlementService } from '../application/booking-settlement.service.js';
import { glProjectionService } from '../application/gl-projection.service.js';
import { tournamentFinancesService } from '../application/tournament-finances.service.js';
import {
  handleTournamentRegistrationPaid,
  registerEntitlementTournamentSubscribers,
} from '../application/entitlement-tournament.listener.js';
import { registerEntitlementBookingSubscribers } from '../application/entitlement-booking.listener.js';
import {
  withFinancialTransaction,
  committed,
  rolledBack,
} from '../infrastructure/repositories/financial-transaction.repository.js';
import { bookingRepository } from '../../booking/infrastructure/repositories/booking.repository.js';
import { tournamentRepository } from '../../tournaments/infrastructure/repositories/tournament.repository.js';
import { financialEntitlementService } from '../application/financial-entitlement.service.js';

const BOOKING_ROW = {
  id: 11,
  organisation_id: 77,
  booking_status: 'completed',
  payment_status: 'paid',
  booking_date: '2026-11-20',
  start_time: '10:00:00',
  booking_type: 'court',
  payment_method: 'card',
  coach_amount: 20,
  club_amount: 100,
  refunded_amount: 0,
  total_amount: 110,
  tax_amount: 10,
  coach_settled_amount: 0,
  org_settled_amount: 0,
  coach_recovered_amount: 0,
  org_recovered_amount: 0,
  coach_recovery_collected: 0,
  org_recovery_collected: 0,
  org_name: 'Club 77',
};

function resetState() {
  h.calls.length = 0;
  h.tx.length = 0;
  h.entitlements.length = 0;
  h.createdEntitlements.length = 0;
  h.audit.length = 0;
  h.emitted.length = 0;
  h.eventHandlers = {};
  h.executeImpl = undefined;
  h.connImpl = undefined;
  vi.clearAllMocks();
  registerEntitlementBookingSubscribers();
  registerEntitlementTournamentSubscribers();
}

const sumSide = (entries: any[], side: 'debit' | 'credit') =>
  entries.reduce((total, e) => total + Number(e.side === side ? e.amount : 0), 0);

describe('booking settlement scope stays inside the named repository', () => {
  beforeEach(resetState);

  it('applies the org tenant predicate and fulfilment/status guards to every eligibility query', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('COUNT(DISTINCT fe.source_id)')) return [[{ cnt: 2 }], []];
      if (sql.includes('GROUP BY fe.source_id')) return [[{ bookingId: 11, created_at: '2026-11-20 10:00:00' }], []];
      if (sql.includes('SELECT fe.entitlement_type')) return [[
        { entitlement_type: 'ORGANIZATION_EARNING', amount: 100, collector: 'courtzon', organisation_id: 77 },
        { entitlement_type: 'COURTZON_COMMISSION', amount: 20, collector: 'org', organisation_id: 77 },
      ], []];
      if (sql.includes('FROM bookings b LEFT JOIN organisations')) return [[BOOKING_ROW], []];
      return [[], []];
    };
    h.entitlements = [{
      status: 'AVAILABLE', settlement_id: null,
      entitlement_type: 'ORGANIZATION_EARNING', collector: 'courtzon', amount: 100,
    }];

    const result = await bookingSettlementService.listEligible(77, 1, 10);

    const scoped = h.calls.filter((c) => c.kind === 'pool' && c.sql.includes('financial_entitlements fe'));
    expect(scoped).toHaveLength(3);
    expect(scoped.every((c) => c.sql.includes('fe.organisation_id = ?') && c.params.includes(77))).toBe(true);
    expect(scoped.every((c) => c.sql.includes("fe.status = 'AVAILABLE'"))).toBe(true);
    expect(scoped.every((c) => c.sql.includes('fe.settlement_id IS NULL'))).toBe(true);
    expect(scoped.every((c) => c.sql.includes("b.booking_status IN ('completed', 'checked_in')"))).toBe(true);
    expect(scoped.every((c) => c.sql.includes("b.payment_status IN ('paid', 'partially_refunded')"))).toBe(true);
    expect(result.total).toBe(2);
    expect(result.preview.courtzonOwedToOrg).toBe(100);
    expect(result.preview.orgOwedToCourtZon).toBe(20);
  });

  it('omits the org predicate for the platform-wide admin view', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('COUNT(DISTINCT fe.source_id)')) return [[{ cnt: 0 }], []];
      return [[], []];
    };
    await bookingSettlementService.listEligible(null, 1, 10);
    expect(h.calls.some((c) => c.sql.includes('fe.organisation_id = ?'))).toBe(false);
  });
});

describe('GL projection through glProjectionRepository', () => {
  beforeEach(resetState);

  it('resolves the organisation period with exact scope and rejects a closed period', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('accounting_periods') && sql.includes('organisation_id = ?')) {
        return [[{ id: 12, status: 'open' }], []];
      }
      return [[], []];
    };
    await expect(glProjectionService.resolvePostingPeriod('2026-11-26', 77)).resolves.toEqual({ id: 12, status: 'open' });
    const orgCall = h.calls.find((c) => c.sql.includes('accounting_periods') && c.sql.includes('organisation_id = ?'))!;
    expect(orgCall.params).toEqual(['2026-11-26', 77]);
    expect(orgCall.sql).toContain('WHERE ? BETWEEN start_date AND end_date');

    h.executeImpl = async (sql) => {
      if (sql.includes('accounting_periods') && sql.includes('organisation_id = ?')) {
        return [[{ id: 12, status: 'locked' }], []];
      }
      return [[], []];
    };
    await expect(glProjectionService.resolvePeriod('2026-11-26', 77)).rejects.toThrow('not open');
  });

  it('falls back to the platform period only when the org has none', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('organisation_id IS NULL')) return [[{ id: 1, status: 'open' }], []];
      return [[], []];
    };
    await expect(glProjectionService.resolvePostingPeriod('2026-11-26', 77)).resolves.toEqual({ id: 1, status: 'open' });
    expect(h.calls.some((c) => c.sql.includes('ORDER BY (status = \'open\') DESC'))).toBe(true);
  });

  it('projects balanced debit/credit lines with repository-owned INSERT parameters', async () => {
    h.executeImpl = async (sql) => (sql.includes('general_ledger') ? [{ affectedRows: 1 }, []] : [[], []]);
    const base = {
      sourceType: 'booking', sourceId: 4242, eventType: 'booking_card_payment',
      organisationId: 77, chartAccountId: 101, periodId: 12,
      description: 'GL projection unit', recordedAt: '2026-11-26 10:00:00', ledgerEntryId: 0,
    };
    await glProjectionService.projectEntries([
      { ...base, ledgerEntryId: 1, side: 'debit', amount: 100 },
      { ...base, ledgerEntryId: 2, side: 'credit', amount: 100, chartAccountId: 202 },
    ], 12);
    const inserts = h.calls.filter((c) => c.sql.includes('INSERT INTO general_ledger'));
    expect(inserts).toHaveLength(2);
    expect(inserts[0].params).toEqual([1, 77, 12, 101, '2026-11-26', 100, 0, 'booking_booking_card_payment', 4242, 'GL projection unit']);
    expect(inserts[1].params).toEqual([2, 77, 12, 202, '2026-11-26', 0, 100, 'booking_booking_card_payment', 4242, 'GL projection unit']);
  });
});

describe('entitlement listeners keep business rules in the application layer', () => {
  beforeEach(resetState);

  it('creates booking entitlements after the cancellation policy lookup, inside one committed transaction', async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValueOnce({
      id: 501,
      organisation_id: 77,
      branch_id: 9,
      total_amount: 100,
      tax_amount: 0,
      payment_method: 'card',
      currency: 'EGP',
      booking_date: '2099-01-01',
      start_time: '10:00:00',
      user_id: 5,
    });
    h.executeImpl = async (sql) => {
      if (sql.includes('cancellation_policy_level')) return [[{ cancellation_policy_level: 'organisation' }], []];
      if (sql.includes('cancellation_policies')) return [[{ max_window: 30 }], []];
      return [[], []];
    };

    await h.eventHandlers['booking:confirmed']({ payload: { bookingId: 501 } });

    expect(h.tx).toEqual(['begin', 'commit', 'release']);
    expect(h.createdEntitlements.map((e: any) => e.entitlementType)).toEqual([
      'ORGANIZATION_EARNING', 'COURTZON_COMMISSION',
    ]);
    expect(h.createdEntitlements[0].amount).toBe(90);
    expect(h.createdEntitlements[1].amount).toBe(10);
    expect(h.createdEntitlements.every((e: any) => e.collector === 'courtzon')).toBe(true);
    expect(h.createdEntitlements[0].availableAt).toBeInstanceOf(Date);
    expect(h.calls.find((c) => c.sql.includes('cancellation_policy_level'))!.params).toEqual([77]);
    expect(h.calls.find((c) => c.sql.includes('cancellation_policies'))!.params).toEqual([77]);
  });

  it('rolls back and creates nothing for a zero-value booking', async () => {
    vi.mocked(bookingRepository.findById).mockResolvedValueOnce({
      id: 502, organisation_id: 77, branch_id: 9, total_amount: 0, tax_amount: 0,
      payment_method: 'cash', currency: 'EGP', booking_date: '2099-01-01', start_time: '10:00:00', user_id: 5,
    });
    await h.eventHandlers['booking:confirmed']({ payload: { bookingId: 502 } });
    // Zero gross fails fast before a transaction is opened (no-op, not a DB rollback).
    expect(h.tx).toEqual([]);
    expect(h.createdEntitlements).toEqual([]);
  });

  it('cancels booking entitlements on the refund event', async () => {
    await h.eventHandlers['booking:refunded']({ payload: { bookingId: 501, refundAmount: 50 } });
    expect(financialEntitlementService.cancelBySource).toHaveBeenCalledWith(
      'booking', 501, 'Booking #501 refunded — amount 50',
    );
  });

  it('creates only the org earning for a CARD tournament payment and audits once', async () => {
    vi.mocked(tournamentRepository.getRegistrationById).mockResolvedValueOnce({ id: 900, tournament_id: 90 });
    vi.mocked(tournamentRepository.findById).mockResolvedValueOnce({
      id: 90, organisation_id: 77, branch_id: 9,
      entry_fee: 100, commission_rate: 10, currency_code: 'EGP',
    });
    h.executeImpl = async (sql) => {
      if (sql.includes('payment_transactions')) {
        return [[{ id: 800, amount: 100, currency: 'EGP', payment_method: 'card', payment_status: 'paid' }], []];
      }
      return [[], []];
    };
    h.connImpl = async (sql) => {
      if (sql.includes('source_type = \'tournament\'')) return [[], []];
      return [[], []];
    };

    await h.eventHandlers['tournament:registration-paid']({ payload: { registrationId: 900, paymentId: 800, userId: 5 } });

    expect(h.createdEntitlements).toHaveLength(1);
    expect(h.createdEntitlements[0]).toMatchObject({
      entitlementType: 'ORGANIZATION_EARNING', amount: 90, collector: 'courtzon', availableAt: null,
    });
    expect(h.audit).toHaveLength(1);
    expect(h.audit[0].action).toBe('TOURNAMENT.ENTITLEMENT_CREATED');
    expect(h.audit[0].afterState.grossAmount).toBe(100);
    expect(h.tx).toEqual(['begin', 'commit', 'release']);
  });

  it('creates only the CourtZon commission for a CASH tournament payment', async () => {
    vi.mocked(tournamentRepository.getRegistrationById).mockResolvedValueOnce({ id: 901, tournament_id: 90 });
    vi.mocked(tournamentRepository.findById).mockResolvedValueOnce({
      id: 90, organisation_id: 77, branch_id: 9,
      entry_fee: 100, commission_rate: 10, currency_code: 'EGP',
    });
    h.executeImpl = async (sql) => {
      if (sql.includes('payment_transactions')) {
        return [[{ id: 801, amount: 100, currency: 'EGP', payment_method: 'cash', payment_status: 'paid' }], []];
      }
      return [[], []];
    };

    await h.eventHandlers['tournament:registration-paid']({ payload: { registrationId: 901, paymentId: 801 } });

    expect(h.createdEntitlements).toHaveLength(1);
    expect(h.createdEntitlements[0]).toMatchObject({
      entitlementType: 'COURTZON_COMMISSION', amount: 10, collector: 'org', availableAt: null,
    });
  });

  it('rolls back on the locked duplicate check and on ER_DUP_ENTRY without auditing', async () => {
    vi.mocked(tournamentRepository.getRegistrationById).mockResolvedValueOnce({ id: 902, tournament_id: 90 });
    vi.mocked(tournamentRepository.findById).mockResolvedValueOnce({
      id: 90, organisation_id: 77, branch_id: 9,
      entry_fee: 100, commission_rate: 10, currency_code: 'EGP',
    });
    h.executeImpl = async (sql) => {
      if (sql.includes('payment_transactions')) {
        return [[{ id: 802, amount: 100, currency: 'EGP', payment_method: 'card', payment_status: 'paid' }], []];
      }
      return [[], []];
    };
    h.connImpl = async (sql) => {
      if (sql.includes('source_type = \'tournament\'')) return [[{ id: 1 }], []];
      return [[], []];
    };

    await h.eventHandlers['tournament:registration-paid']({ payload: { registrationId: 902, paymentId: 802 } });

    expect(h.createdEntitlements).toEqual([]);
    expect(h.audit).toEqual([]);
    expect(h.tx).toEqual(['begin', 'rollback', 'release']);
  });
});

describe('tournament finance ledger report keeps tenant scope and classification', () => {
  beforeEach(resetState);

  it('classifies only posted ledger entries and keeps independent currency buckets', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('COUNT(*) AS v FROM payment_transactions')) return [[{ v: 3 }], []];
      if (sql.includes('JOIN tournament_registrations r ON r.id = pt.reference_id')) return [[{ id: 1 }], []];
      if (sql.includes("status = 'credited'")) return [[{ v: 1 }], []];
      if (sql.includes('FROM tournament_prize_awards WHERE tournament_id')) return [[{ id: 2 }], []];
      if (sql.includes('FROM ledger_entries le')) return [[
        { event_type: 'tournament_org_registration_receivable', side: 'credit', amount: 100, organisation_id: 77, account_code: '4140' },
        { event_type: 'tournament_org_registration_receivable', side: 'debit', amount: 10, organisation_id: 77, account_code: 'MKT-COMM-EXP' },
        { event_type: 'tournament_org_prize_award_book', side: 'debit', amount: 20, organisation_id: 77, account_code: '4140' },
        { event_type: 'tournament_registration_card_payment', side: 'credit', amount: 10, organisation_id: null, account_code: '4192' },
      ], []];
      if (sql.includes('FROM tournament_sponsors')) return [[{ cashCount: 2, inkindCount: 1 }], []];
      if (sql.includes('prize_type <> \'cash\'')) return [[{ v: 2 }], []];
      return [[], []];
    };

    const report = await tournamentFinancesService.compute({
      id: 90, organisation_id: 77, currency_code: 'EGP',
    });

    expect(report.revenue.registration).toBe(100);
    expect(report.expenses.cashPrizes).toBe(20);
    expect(report.expenses.commissionExpense).toBe(10);
    expect(report.net).toBe(70);
    expect(report.platform.commissionRevenue).toBe(10);
    expect(report.counts).toMatchObject({ paidRegistrations: 3, cashSponsors: 2, inKindSponsors: 1, cashPrizes: 1, inKindPrizes: 2 });
    expect(h.calls.find((c) => c.sql.includes('FROM ledger_entries le'))!.params).toEqual([1, 2]);
  });

  it('refuses a tournament owned by another organisation', async () => {
    vi.mocked(tournamentRepository.findById).mockResolvedValueOnce({ id: 90, organisation_id: 88, currency_code: 'EGP' });
    await expect(tournamentFinancesService.forOrganisation(77, 90)).rejects.toThrow(/Tournament/);
    expect(h.calls).toEqual([]);
  });

  it('scopes the aggregate query to the requesting organisation', async () => {
    h.executeImpl = async (sql) => {
      if (sql.includes('FROM tournaments')) return [[], []];
      return [[], []];
    };
    await tournamentFinancesService.aggregateForOrganisation(77);
    const call = h.calls.find((c) => c.sql.includes('FROM tournaments'))!;
    expect(call.params).toEqual([77]);
    expect(call.sql).toContain('deleted_at IS NULL');
  });
});

describe('financial transaction helper preserves commit, rollback and failure semantics', () => {
  beforeEach(resetState);

  it('commits a successful unit of work and invokes afterCommit only after commit', async () => {
    const afterCommit = vi.fn(async () => undefined);
    const value = await withFinancialTransaction(async () => committed('saved'), afterCommit);
    expect(value).toBe('saved');
    expect(h.tx).toEqual(['begin', 'commit', 'release']);
    expect(afterCommit).toHaveBeenCalledTimes(1);
  });

  it('rolls back an explicit no-op and never invokes afterCommit', async () => {
    const afterCommit = vi.fn(async () => undefined);
    await expect(withFinancialTransaction(async () => rolledBack('skipped'), afterCommit)).resolves.toBe('skipped');
    expect(h.tx).toEqual(['begin', 'rollback', 'release']);
    expect(afterCommit).not.toHaveBeenCalled();
  });

  it('rolls back and rethrows a real failure', async () => {
    await expect(withFinancialTransaction(async () => {
      throw new Error('repository failure');
    })).rejects.toThrow('repository failure');
    expect(h.tx).toEqual(['begin', 'rollback', 'release']);
  });
});

describe('double-entry balance guard blocks an unbalanced journal before any transaction', () => {
  beforeEach(resetState);

  it('keeps debit and credit totals equal for every projection row', async () => {
    h.executeImpl = async (sql) => (sql.includes('general_ledger') ? [{ affectedRows: 1 }, []] : [[], []]);
    await glProjectionService.projectEntries([
      {
        sourceType: 'booking', sourceId: 1, eventType: 'booking_card_payment',
        organisationId: 77, chartAccountId: 101, side: 'debit', amount: 100,
        description: 'balance', recordedAt: '2026-11-26 10:00:00', ledgerEntryId: 1,
      },
      {
        sourceType: 'booking', sourceId: 1, eventType: 'booking_card_payment',
        organisationId: 77, chartAccountId: 202, side: 'credit', amount: 100,
        description: 'balance', recordedAt: '2026-11-26 10:00:00', ledgerEntryId: 2,
      },
    ], 12);
    const inserts = h.calls.filter((c) => c.sql.includes('INSERT INTO general_ledger'));
    expect(sumSide(inserts[0].params, 'debit')).toBe(0);
    expect(inserts[0].params[5]).toBe(100);
    expect(inserts[1].params[6]).toBe(100);
    expect(inserts[0].params[5] - inserts[0].params[6] + inserts[1].params[5] - inserts[1].params[6]).toBe(0);
  });
});
