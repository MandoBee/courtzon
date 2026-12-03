import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B Module 12 — wallet application repository boundary.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live /
 * financial environment is accessed. These specs pin SQL, bind order, user
 * scope, transaction order and retained business rules after extraction.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getConnection: vi.fn(),
  beginTransaction: vi.fn(async () => undefined),
  commit: vi.fn(async () => undefined),
  rollback: vi.fn(async () => undefined),
  release: vi.fn(),
  connExecute: vi.fn(),
  emitIndex: vi.fn(),
  emitV2: vi.fn(),
  recordAudit: vi.fn(),
  findBankPayoutDetails: vi.fn(),
  createWalletWithdraw: vi.fn(),
  getUserTransactions: vi.fn(),
  withTransaction: vi.fn(),
  isFeatureEnabled: vi.fn(),
  createGatewayIntention: vi.fn(),
  reserveGatewayOperation: vi.fn(),
  executeReservedGatewayOperation: vi.fn(),
  findByUserId: vi.fn(),
  lockByUserId: vi.fn(),
  createTransaction: vi.fn(),
  lockAndGetBalance: vi.fn(),
  updateBalance: vi.fn(),
  commandExecute: vi.fn(),
  validateWithdraw: vi.fn(),
  executeWithdraw: vi.fn(),
  eventsWithdraw: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: mocks.execute,
    query: mocks.query,
    getConnection: mocks.getConnection,
  }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emitIndex, on: vi.fn() },
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emitV2, on: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../player-experience/infrastructure/repositories/player-profile.repository.js', () => ({
  playerProfileRepository: { findBankPayoutDetails: mocks.findBankPayoutDetails },
}));
vi.mock('../../financial/application/transaction.service.js', () => ({
  transactionService: {
    createWalletWithdraw: mocks.createWalletWithdraw,
    getUserTransactions: mocks.getUserTransactions,
  },
}));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({ isFeatureEnabled: mocks.isFeatureEnabled }));
vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: {
    createGatewayIntention: mocks.createGatewayIntention,
    reserveGatewayOperation: mocks.reserveGatewayOperation,
    executeReservedGatewayOperation: mocks.executeReservedGatewayOperation,
  },
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: mocks.commandExecute },
}));
vi.mock('../commands/withdraw-wallet.command.js', () => ({
  withdrawWalletHandler: {
    validate: mocks.validateWithdraw,
    execute: mocks.executeWithdraw,
    events: mocks.eventsWithdraw,
  },
}));
vi.mock('../infrastructure/repositories/wallet.repository.js', () => ({
  walletRepository: {
    findByUserId: mocks.findByUserId,
    lockByUserId: mocks.lockByUserId,
    createTransaction: mocks.createTransaction,
    lockAndGetBalance: mocks.lockAndGetBalance,
    updateBalance: mocks.updateBalance,
  },
}));

import { withdrawalService } from '../application/withdrawal.service.js';
import { walletService } from '../application/wallet.service.js';

const conn = {
  beginTransaction: mocks.beginTransaction,
  commit: mocks.commit,
  rollback: mocks.rollback,
  release: mocks.release,
  execute: mocks.connExecute,
};

const walletRow = { id: 3, balance: '120.50', reserved_balance: '20.50', currency_code: 'EGP', is_locked: 0 };
const withdrawalRow = (overrides: Record<string, unknown> = {}) => ({
  id: 5, user_id: 42, wallet_id: 7, amount: '100', status: 'pending',
  reason: 'rent', method: 'cash', ...overrides,
});

let poolQueue: Array<() => unknown> = [];
let queryQueue: Array<() => unknown> = [];
let connQueue: Array<() => unknown> = [];

function respond(execute: ReturnType<typeof vi.fn>, getQueue: () => Array<() => unknown>) {
  execute.mockImplementation(async () => {
    const next = getQueue().shift();
    return [next ? next() : []];
  });
}

function sqlCalls(execute: ReturnType<typeof vi.fn>) {
  return execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as unknown[] }));
}

beforeEach(() => {
  vi.resetAllMocks();
  poolQueue = [];
  queryQueue = [];
  connQueue = [];
  respond(mocks.execute, () => poolQueue);
  respond(mocks.query, () => queryQueue);
  respond(mocks.connExecute, () => connQueue);
  mocks.getConnection.mockResolvedValue(conn);
  mocks.recordAudit.mockImplementation(() => undefined);
  mocks.findBankPayoutDetails.mockResolvedValue(null);
  mocks.createTransaction.mockResolvedValue(1);
  mocks.isFeatureEnabled.mockReturnValue(false);
  mocks.withTransaction.mockImplementation(async (fn: any) => fn(conn));
  mocks.findByUserId.mockResolvedValue(walletRow);
  mocks.lockByUserId.mockResolvedValue(walletRow);
  mocks.lockAndGetBalance.mockResolvedValue({ balance: 100, reserved_balance: 0, version: 1 });
  mocks.updateBalance.mockResolvedValue(true);
  mocks.validateWithdraw.mockResolvedValue(undefined);
  mocks.executeWithdraw.mockResolvedValue({ newBalance: 30 });
  mocks.eventsWithdraw.mockReturnValue([]);
  mocks.commandExecute.mockImplementation(async (_cmd: unknown, handlers: any) => ({
    status: 'success',
    data: await handlers.execute(_cmd, conn),
  }));
  mocks.createGatewayIntention.mockResolvedValue({ success: true, paymentId: 'pay-1', clientSecret: 'secret' });
  mocks.reserveGatewayOperation.mockResolvedValue({ created: true, paymentId: 'pay-1', traceId: 'trace-1' });
  mocks.executeReservedGatewayOperation.mockResolvedValue({
    success: true, paymentId: 'pay-1', clientSecret: 'secret', status: 'pending',
  });
});

describe('Wave B — withdrawal submit lifecycle', () => {
  it('reserves funds, inserts the SLA-dated request, commits and audits with user scope', async () => {
    poolQueue = [() => [{ value: '72' }]];
    connQueue = [
      () => [{ id: 7, balance: '500', reserved_balance: '50' }],
      () => ({}),
      () => ({ insertId: 91 }),
    ];
    mocks.findBankPayoutDetails.mockResolvedValue({
      bankAccountHolder: 'Player One', bankAccountNumber: '1234', bankName: 'Bank', iban: null,
    });

    const result = await withdrawalService.submit(42, 100, 'rent', 'please', 'bank_transfer');

    expect(result).toEqual({ id: 91, status: 'pending', amount: 100, method: 'bank_transfer', reserved: true });
    expect(sqlCalls(mocks.execute)[0]).toMatchObject({
      sql: 'SELECT value FROM system_settings WHERE `key` = ? LIMIT 1',
      params: ['wallet.withdrawal_sla_hours'],
    });
    const calls = sqlCalls(mocks.connExecute);
    expect(calls[0].params).toEqual([42]);
    expect(calls[1].sql).toContain('reserved_balance = reserved_balance + ?');
    expect(calls[1].params).toEqual([100, 7]);
    expect(calls[2].sql).toContain('INTERVAL 72 HOUR');
    expect(calls[2].params).toEqual([42, 7, 100, 'rent', 'please', 'bank_transfer']);
    expect(mocks.findBankPayoutDetails).toHaveBeenCalledWith(42, conn);
    expect(mocks.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.emitIndex).toHaveBeenCalledWith('wallet:withdrawal-submitted', {
      withdrawalId: 91, userId: 42, amount: 100, reason: 'rent', method: 'bank_transfer',
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 42, action: 'WITHDRAWAL.SUBMIT', entityId: 91,
      afterState: { amount: 100, reason: 'rent', status: 'pending', method: 'bank_transfer' },
    }));
  });

  it('falls back to the 48-hour SLA and skips bank validation for cash', async () => {
    poolQueue = [() => { throw new Error('settings unavailable'); }];
    connQueue = [
      () => [{ id: 7, balance: '500', reserved_balance: '0' }],
      () => ({}),
      () => ({ insertId: 92 }),
    ];

    await expect(withdrawalService.submit(42, 25, 'cash out', undefined, 'cash')).resolves.toMatchObject({ id: 92, reserved: true });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls[2].sql).toContain('INTERVAL 48 HOUR');
    expect(calls[2].params).toEqual([42, 7, 25, 'cash out', null, 'cash']);
    expect(mocks.findBankPayoutDetails).not.toHaveBeenCalled();
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['crypto', 'Invalid withdrawal method'],
  ])('validates the method before acquiring a connection (%s)', async (method, message) => {
    await expect(withdrawalService.submit(42, 10, 'x', undefined, method as any)).rejects.toThrow(message);
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });

  it.each([
    [[{ id: 7, balance: '100', reserved_balance: '0' }], 'Amount must be positive', 0],
    [[{ id: 7, balance: '100', reserved_balance: '90' }], 'Insufficient available balance', 20],
  ])('rolls back balance-rule failures without reserving funds', async (walletRows, message, amount) => {
    connQueue = [() => walletRows];

    await expect(withdrawalService.submit(42, amount as number, 'x', undefined, 'cash')).rejects.toThrow(message as string);

    expect(sqlCalls(mocks.connExecute)).toHaveLength(1);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the wallet row is missing', async () => {
    connQueue = [() => []];

    await expect(withdrawalService.submit(42, 10, 'x', undefined, 'cash')).rejects.toThrow('Wallet not found');
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it('rolls back when bank payout details are incomplete', async () => {
    connQueue = [() => [{ id: 7, balance: '500', reserved_balance: '0' }]];
    mocks.findBankPayoutDetails.mockResolvedValue({ bankAccountHolder: '', bankAccountNumber: null, bankName: null, iban: null });

    await expect(withdrawalService.submit(42, 10, 'x', undefined, 'bank_transfer')).rejects.toThrow(
      'Bank payout details are required for a bank transfer withdrawal'
    );
    expect(sqlCalls(mocks.connExecute)).toHaveLength(1);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
  });
});

describe('Wave B — withdrawal transition state machine', () => {
  it('moves pending to under_review without reviewer fields and commits', async () => {
    connQueue = [() => [withdrawalRow()], () => ({ affectedRows: 1 })];

    await expect(withdrawalService.transition(5, 'under_review', 9)).resolves.toEqual({ id: 5, status: 'under_review' });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls[0].params).toEqual([5]);
    expect(calls[1].sql).toBe('UPDATE withdrawal_requests SET status = ? WHERE id = ?');
    expect(calls[1].params).toEqual(['under_review', 5]);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitIndex).toHaveBeenCalledWith('wallet:withdrawal-under-review', expect.objectContaining({
      withdrawalId: 5, userId: 42, status: 'under_review',
    }));
  });

  it('records reviewer and appended resolution notes in the original bind order', async () => {
    connQueue = [() => [withdrawalRow({ status: 'under_review' })], () => ({ affectedRows: 1 })];

    await withdrawalService.transition(5, 'approved', 9, { resolutionNotes: 'checked' });

    const update = sqlCalls(mocks.connExecute)[1];
    expect(update.sql).toContain('reviewed_by = ?');
    expect(update.sql).toContain("resolution_notes = COALESCE(resolution_notes, '') || ?");
    expect(update.params).toEqual(['approved', 9, '\nchecked', 5]);
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'WITHDRAWAL.APPROVED', entityId: 5,
    }));
  });

  it('debits reservation, writes one ledger row, then updates status on completion', async () => {
    connQueue = [
      () => [withdrawalRow({ status: 'processing', amount: '120', method: 'bank_transfer' })],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
    ];

    await expect(withdrawalService.transition(5, 'completed', 9, {
      executionMethod: 'bank', referenceNumber: 'REF-1',
    })).resolves.toEqual({ id: 5, status: 'completed' });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls[1].params).toEqual(['120', '120', 42, '120']);
    expect(calls[2].params).toEqual(['completed', 9, 'bank', 'REF-1', 5]);
    expect(mocks.createTransaction).toHaveBeenCalledWith({
      walletId: 7, type: 'withdrawal', amount: 120, direction: 'debit',
      referenceType: 'withdrawal_request', referenceId: 5,
      description: 'Withdrawal #5 completed (bank_transfer)',
    }, conn);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.rollback).not.toHaveBeenCalled();
    expect(mocks.emitIndex).toHaveBeenCalledWith('wallet:withdrawal-completed', expect.objectContaining({
      withdrawalId: 5, amount: '120', status: 'completed',
    }));
  });

  it('rolls back completion when the wallet debit affects no rows', async () => {
    connQueue = [
      () => [withdrawalRow({ status: 'processing' })],
      () => ({ affectedRows: 0 }),
    ];

    await expect(withdrawalService.transition(5, 'completed', 9)).rejects.toThrow(
      'Withdrawal 5: wallet debit failed — reserved balance insufficient or wallet missing'
    );

    expect(mocks.createTransaction).not.toHaveBeenCalled();
    expect(sqlCalls(mocks.connExecute)).toHaveLength(2);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it('releases the reservation before a rejection status update', async () => {
    connQueue = [
      () => [withdrawalRow({ status: 'under_review' })],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
    ];

    await withdrawalService.transition(5, 'rejected', 9, { rejectionReason: 'duplicate' });

    const calls = sqlCalls(mocks.connExecute);
    expect(calls[1].params).toEqual(['100', 42, '100']);
    expect(calls[2].params).toEqual(['rejected', 9, 5]);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it('releases the reservation without reviewer fields on cancellation', async () => {
    connQueue = [
      () => [withdrawalRow()],
      () => ({ affectedRows: 1 }),
      () => ({ affectedRows: 1 }),
    ];

    await withdrawalService.transition(5, 'cancelled', 9);

    expect(sqlCalls(mocks.connExecute)[2].params).toEqual(['cancelled', 5]);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the reservation release affects no rows', async () => {
    connQueue = [
      () => [withdrawalRow({ status: 'under_review' })],
      () => ({ affectedRows: 0 }),
    ];

    await expect(withdrawalService.transition(5, 'rejected', 9)).rejects.toThrow(
      'Withdrawal 5: reservation release failed — reserved balance insufficient or wallet missing'
    );
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it.each([
    [[], 'approved', 'Withdrawal request not found'],
    [[withdrawalRow({ status: 'completed' })], 'approved', 'Cannot transition from completed to approved'],
    [[withdrawalRow({ status: 'pending' })], 'approved', 'Cannot transition from pending to approved'],
  ])('rejects invalid transitions and rolls back', async (rows, target, message) => {
    connQueue = [() => rows];

    await expect(withdrawalService.transition(5, target as string, 9)).rejects.toThrow(message as string);
    expect(sqlCalls(mocks.connExecute)).toHaveLength(1);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it('propagates a connection error unchanged and rolls back', async () => {
    const dbError = new Error('lock deadlock');
    connQueue = [() => { throw dbError; }];

    await expect(withdrawalService.transition(5, 'under_review', 9)).rejects.toBe(dbError);
    expect(mocks.rollback).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });
});

describe('Wave B — withdrawal reads, filters and statistics', () => {
  it('uses the text protocol for numeric LIMIT/OFFSET and handles empty results', async () => {
    poolQueue = [() => [{ total: 0 }]];
    queryQueue = [() => []];

    const result = await withdrawalService.list({
      status: 'pending', assignedTo: 9, overdue: true, dueToday: true, search: 'ali', page: 2, limit: 25,
    });

    expect(result).toEqual({ data: [], total: 0, page: 2, limit: 25 });
    const countCall = sqlCalls(mocks.execute)[0];
    expect(countCall.sql).toContain('SELECT COUNT(*) as total FROM withdrawal_requests wr');
    expect(countCall.params).toEqual(['pending', 9, '%ali%', '%ali%', '%ali%']);
    const rowCall = sqlCalls(mocks.query)[0];
    expect(rowCall.sql).toContain('LIMIT ? OFFSET ?');
    expect(rowCall.sql).toContain('ORDER BY FIELD(wr.status');
    expect(rowCall.params).toEqual(['pending', 9, '%ali%', '%ali%', '%ali%', 25, 25]);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledTimes(1);
  });

  it('clamps pagination before it reaches the repository', async () => {
    poolQueue = [() => [{ total: 1 }]];
    queryQueue = [() => [{}]];

    const result = await withdrawalService.list({ page: 0, limit: 999 });

    expect(result).toMatchObject({ page: 1, limit: 100 });
    expect(sqlCalls(mocks.query)[0].params).toEqual([100, 0]);
  });

  it('scopes detail and per-user reads to the requested id', async () => {
    poolQueue = [() => [{ id: 5 }], () => [{ id: 6 }]];

    await expect(withdrawalService.getById(5)).resolves.toMatchObject({ id: 5 });
    await expect(withdrawalService.listByUser(42)).resolves.toMatchObject([{ id: 6 }]);
    expect(sqlCalls(mocks.execute).map((call) => call.params)).toEqual([[5], [42]]);
  });

  it('propagates Not found for a missing withdrawal', async () => {
    poolQueue = [() => []];
    await expect(withdrawalService.getById(404)).rejects.toThrow('Not found');
  });

  it('assigns through the repository then emits and audits', async () => {
    poolQueue = [() => ({})];

    await withdrawalService.assign(5, 9, 42);

    expect(sqlCalls(mocks.execute)[0]).toMatchObject({
      sql: 'UPDATE withdrawal_requests SET assigned_to = ?, assigned_at = NOW() WHERE id = ?',
      params: [9, 5],
    });
    expect(mocks.emitIndex).toHaveBeenCalledWith('wallet:withdrawal-assigned', { withdrawalId: 5, assignedTo: 9 });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'WITHDRAWAL.ASSIGN', entityId: 5, afterState: { assignedTo: 9 },
    }));
  });

  it('maps all nine aggregate rows into the statistics response', async () => {
    poolQueue = [
      () => [{ cnt: 3, total: '300.00' }],
      () => [{ cnt: 2, total: '200.00' }],
      () => [{ pct: '60.0' }],
      () => [{ cnt: 1 }],
      () => [{ cnt: 4 }],
      () => [{ avg_minutes: null }],
      () => [{ fastest: null }],
      () => [{ longest: null }],
      () => [{ cnt: 10 }],
    ];

    const stats = await withdrawalService.getStats();

    expect(stats).toEqual({
      pendingCount: 3, pendingAmount: 300,
      completedCount: 2, completedAmount: 200,
      approvalRate: 60, overdueCount: 1, dueTodayCount: 4,
      avgResolutionMinutes: 0, fastestResolutionMinutes: 0, longestResolutionMinutes: 0,
      totalRequests: 10,
    });
    const calls = sqlCalls(mocks.execute);
    expect(calls).toHaveLength(9);
    expect(calls[0].sql).toContain("status IN ('pending','under_review')");
    expect(calls[1].sql).toContain('INTERVAL 30 DAY');
    expect(calls[8].sql).toBe('SELECT COUNT(*) as cnt FROM withdrawal_requests');
  });

  it('reads assignable admins with the financial.reconcile permission predicate', async () => {
    poolQueue = [() => [{ id: 9, full_name: 'Reviewer' }]];

    await expect(withdrawalService.listAssignableAdmins()).resolves.toMatchObject([{ id: 9 }]);
    expect(sqlCalls(mocks.execute)[0].sql).toContain("p.permission_key = 'financial.reconcile'");
  });

  it('propagates a pool error from aggregation unchanged', async () => {
    const dbError = new Error('pool unavailable');
    poolQueue = [() => { throw dbError; }];

    await expect(withdrawalService.getStats()).rejects.toBe(dbError);
  });
});

describe('Wave B — wallet balance and deposit aggregation', () => {
  it('bootstraps a wallet from the user country currency and returns the canonical balance', async () => {
    mocks.findByUserId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(walletRow);
    poolQueue = [() => [{ default_currency: 'USD' }], () => ({})];

    const result = await walletService.getMyWallet(42);

    expect(sqlCalls(mocks.execute)[0]).toMatchObject({
      sql: expect.stringContaining('SELECT c.default_currency FROM users u'),
      params: [42],
    });
    expect(sqlCalls(mocks.execute)[1]).toMatchObject({
      sql: 'INSERT INTO user_wallets (user_id, balance, currency_code, version) VALUES (?, 0, ?, 1)',
      params: [42, 'USD'],
    });
    expect(mocks.findByUserId).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      id: 3, balance: 120.5, reserved_balance: 20.5, available_balance: 100,
      currencyCode: 'EGP', isLocked: false,
    });
  });

  it('defaults to EGP when no country currency row exists, with empty result', async () => {
    mocks.findByUserId.mockResolvedValueOnce(null).mockResolvedValueOnce(walletRow);
    poolQueue = [() => [], () => ({})];

    await walletService.getMyWallet(42);

    expect(sqlCalls(mocks.execute)[1].params).toEqual([42, 'EGP']);
  });

  it('reads deposit customer identity via the repository and returns the gateway shape', async () => {
    const spy = vi.spyOn(walletService, 'getMyWallet').mockResolvedValueOnce({
      id: 3, balance: 100, reserved_balance: 0, available_balance: 100,
      currencyCode: 'EGP', isLocked: false,
    });
    poolQueue = [() => [{ full_name: 'Player One', email: 'p@example.com', full_phone: '+201000000000' }]];
    process.env.PAYMOB_PUBLIC_KEY = 'test-public-key';

    // B38-F1-04 — a top-up now requires an idempotency key and always reserves
    // before invoking the provider.
    const result = await walletService.deposit(42, 500, 'card', 'https://return.test', 'wave-b-key-1');

    expect(sqlCalls(mocks.execute)[0]).toMatchObject({
      sql: 'SELECT full_name, email, full_phone FROM users WHERE id = ?',
      params: [42],
    });
    expect(mocks.reserveGatewayOperation).toHaveBeenCalledWith(42, expect.objectContaining({
      referenceType: 'wallet_topup', referenceId: 3, amount: 500, currency: 'EGP',
      idempotencyKey: 'wave-b-key-1',
      customerName: 'Player One', customerEmail: 'p@example.com', customerPhone: '+201000000000',
      returnUrl: 'https://return.test',
    }), 'intention', expect.anything());
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledWith(
      42, expect.objectContaining({ idempotencyKey: 'wave-b-key-1' }), 'intention', expect.anything(),
    );
    expect(mocks.createGatewayIntention).not.toHaveBeenCalled();
    expect(result).toMatchObject({ paymentId: 'pay-1', clientSecret: 'secret', status: 'pending' });
    spy.mockRestore();
    delete process.env.PAYMOB_PUBLIC_KEY;
  });

  it('inserts the pending legacy withdrawal on the caller executor and emits balance events', async () => {
    connQueue = [() => ({ insertId: 77 })];

    const result = await walletService.withdraw(42, 60, 'legacy note', undefined, conn);

    expect(result).toEqual({ success: true, balance: 40 });
    expect(mocks.getConnection).not.toHaveBeenCalled();
    expect(sqlCalls(mocks.connExecute)[0]).toMatchObject({
      sql: expect.stringContaining('INSERT INTO withdrawal_requests (user_id, wallet_id, amount, branch_financial_details_id'),
      params: [42, 3, 60, null],
    });
    expect(mocks.createWalletWithdraw).toHaveBeenCalledWith({
      userId: 42, walletId: 3, amount: 60, description: 'legacy note',
    }, conn);
    expect(mocks.emitV2).toHaveBeenCalledWith('wallet:withdrawal-submitted', expect.objectContaining({ withdrawalId: 77 }));
    expect(mocks.emitV2).toHaveBeenCalledWith('wallet:withdrawal', expect.objectContaining({ balance: 40 }));
    expect(mocks.emitV2).toHaveBeenCalledWith('wallet:low-balance', expect.objectContaining({ balance: 40 }));
  });

  it('does not insert or emit when the optimistic balance update loses concurrently', async () => {
    mocks.updateBalance.mockResolvedValue(false);

    await expect(walletService.withdraw(42, 10, undefined, 8, conn)).rejects.toThrow('Concurrent wallet update');
    expect(mocks.connExecute).not.toHaveBeenCalled();
    expect(mocks.emitV2).not.toHaveBeenCalled();
  });

  it('routes to the V2 pipeline with the feature flag and inserts on its executor', async () => {
    mocks.isFeatureEnabled.mockReturnValue(true);
    connQueue = [() => ({ insertId: 88 })];

    await expect(walletService.withdraw(42, 70, 'v2')).resolves.toEqual({ success: true, balance: 30 });

    expect(mocks.isFeatureEnabled).toHaveBeenCalledWith('WALLET_V2_WITHDRAW');
    expect(mocks.commandExecute).toHaveBeenCalledTimes(1);
    expect(sqlCalls(mocks.connExecute)[0].params).toEqual([42, 3, 70, null]);
    expect(mocks.createWalletWithdraw).toHaveBeenCalledWith(expect.objectContaining({ amount: 70 }), conn);
    expect(mocks.emitV2).toHaveBeenCalledWith('wallet:low-balance', expect.objectContaining({ balance: 30 }));
  });

  it('surfaces a V2 pipeline error with the exact message', async () => {
    mocks.isFeatureEnabled.mockReturnValue(true);
    mocks.commandExecute.mockResolvedValue({ status: 'error', message: 'aggregate rejected' });

    await expect(walletService.withdraw(42, 70)).rejects.toThrow('WithdrawWallet failed: aggregate rejected');
    expect(mocks.connExecute).not.toHaveBeenCalled();
  });
});

describe('Wave B — no-DB guard for refactored application files', () => {
  const forbidden = ['getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query'];
  const sqlFragments = ['SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM'];

  it.each([
    ['withdrawal.service.ts', '../application/withdrawal.service.ts'],
    ['wallet.service.ts', '../application/wallet.service.ts'],
  ])('%s has no DB primitives and no raw SQL', (_label, relativePath) => {
    const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const token of forbidden) expect(source).not.toContain(token);
    for (const fragment of sqlFragments) expect(source).not.toContain(fragment);
  });
});
