import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R3-B — atomic wallet top-up reservation.
 *
 * The guard + reservation now run inside ONE short transaction that first locks
 * the user's `user_wallets` row. The provider is invoked only after commit.
 * These are mocked unit tests: no MySQL, no Redis, no provider I/O.
 */

const mocks = vi.hoisted(() => ({
  createGatewayIntention: vi.fn(),
  reserveGatewayOperation: vi.fn(),
  executeReservedGatewayOperation: vi.fn(),
  findByUserId: vi.fn(),
  lockByUserId: vi.fn(),
  findDepositCustomer: vi.fn(),
  findOpenWalletTopup: vi.fn(),
  withTransaction: vi.fn(),
}));

vi.mock('../infrastructure/repositories/wallet.repository.js', () => ({
  walletRepository: {
    findByUserId: mocks.findByUserId,
    lockByUserId: mocks.lockByUserId,
  },
}));

vi.mock('../infrastructure/repositories/wallet-application.repository.js', () => ({
  walletApplicationRepository: {
    findUserCurrency: vi.fn(),
    createWallet: vi.fn(),
    findDepositCustomer: mocks.findDepositCustomer,
  },
}));

vi.mock('../../payment/infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: { findOpenWalletTopup: mocks.findOpenWalletTopup },
}));

vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: mocks.withTransaction }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: { emit: vi.fn() } }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../../../shared/utils/feature-flags.js', () => ({ isFeatureEnabled: () => false }));
vi.mock('../commands/withdraw-wallet.command.js', () => ({ withdrawWalletHandler: {} }));
vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: {
    createGatewayIntention: mocks.createGatewayIntention,
    reserveGatewayOperation: mocks.reserveGatewayOperation,
    executeReservedGatewayOperation: mocks.executeReservedGatewayOperation,
  },
}));

import { WalletService } from '../application/wallet.service.js';
import { AppError, ConflictError } from '../../../shared/errors/app-error.js';

const WALLET = {
  id: 7,
  user_id: 1,
  balance: '100.00',
  reserved_balance: '0.00',
  currency_code: 'EGP',
  is_locked: 0,
};

const PENDING = {
  success: true,
  paymentId: 501,
  clientSecret: 'cs_first',
  intentionId: 'int_501',
};

const IN_PROGRESS = {
  success: true,
  status: 'processing',
  inProgress: true,
  clientSecret: null,
};

const txLog: string[] = [];
const openRows = new Map<string, any>();
let nextId = 900;

function payloadKey(userId: number, input: any) {
  return `${userId}|${input.amount}|${input.currency}|${input.paymentMethod}`;
}

/** Serial transactions, modelling the per-user wallet-row mutex. */
function useSerialTransactions() {
  let chain: Promise<unknown> = Promise.resolve();
  mocks.withTransaction.mockImplementation((fn: any) => {
    const run = chain.then(async () => {
      txLog.push('begin');
      try {
        const result = await fn({ execute: vi.fn(), query: vi.fn() });
        txLog.push('commit');
        return result;
      } catch (err) {
        txLog.push('rollback');
        throw err;
      }
    });
    chain = run.catch(() => undefined);
    return run;
  });
}

/** Shared open-top-up store + reservation behaviour for concurrency tests. */
function useSharedStore() {
  mocks.findOpenWalletTopup.mockImplementation(async (userId: number, amount: number, currency: string, method: string) => {
    return openRows.get(`${userId}|${amount}|${currency}|${method}`) || null;
  });
  mocks.reserveGatewayOperation.mockImplementation(async (userId: number, input: any) => {
    const key = payloadKey(userId, input);
    const existing = openRows.get(key);
    if (existing && existing.idempotency_key === input.idempotencyKey) {
      return { created: false, paymentId: existing.id, traceId: 'trace-existing', result: IN_PROGRESS };
    }
    const row = { id: nextId++, idempotency_key: input.idempotencyKey, payment_status: 'created' };
    openRows.set(key, row);
    return { created: true, paymentId: row.id, traceId: `trace-${row.id}` };
  });
  mocks.executeReservedGatewayOperation.mockImplementation(async () => {
    txLog.push('gateway');
    return PENDING;
  });
}

let svc: WalletService;

beforeEach(async () => {
  vi.clearAllMocks();
  txLog.length = 0;
  openRows.clear();
  nextId = 900;
  svc = new WalletService();

  mocks.findByUserId.mockResolvedValue(WALLET);
  mocks.lockByUserId.mockResolvedValue({ id: WALLET.id, user_id: 1, currency_code: 'EGP' });
  mocks.findDepositCustomer.mockResolvedValue([
    { full_name: 'Test Player', email: 'test@example.test', full_phone: '01000000000' },
  ]);
  mocks.findOpenWalletTopup.mockResolvedValue(null);
  mocks.reserveGatewayOperation.mockResolvedValue({ created: true, paymentId: 501, traceId: 'trace-new' });
  mocks.executeReservedGatewayOperation.mockImplementation(async () => {
    txLog.push('gateway');
    return PENDING;
  });
  mocks.createGatewayIntention.mockResolvedValue(PENDING);
  mocks.withTransaction.mockImplementation(async (fn: any) => {
    txLog.push('begin');
    try {
      const result = await fn({ execute: vi.fn(), query: vi.fn() });
      txLog.push('commit');
      return result;
    } catch (err) {
      txLog.push('rollback');
      throw err;
    }
  });

  // Warm the dynamically imported mocked modules so concurrent calls cannot race
  // the Vitest mock interceptor.
  const { paymentRepository } = await import('../../payment/infrastructure/repositories/payment.repository.js');
  expect(paymentRepository.findOpenWalletTopup).toBe(mocks.findOpenWalletTopup);
  const { paymentService } = await import('../../payment/application/payment.service.js');
  expect(paymentService.reserveGatewayOperation).toBe(mocks.reserveGatewayOperation);
});

describe('Atomic reservation — single request', () => {
  it('reserves inside the wallet-lock transaction and calls the gateway only after commit', async () => {
    const result = await svc.deposit(1, 250, 'card', 'https://example.test/wallet', 'key-topup-1');

    expect(mocks.lockByUserId).toHaveBeenCalledWith(1, expect.anything());
    expect(mocks.findOpenWalletTopup).toHaveBeenCalledWith(1, 250, 'EGP', 'card', 15, expect.anything(), true);
    expect(mocks.reserveGatewayOperation).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        referenceType: 'wallet_topup',
        amount: 250,
        idempotencyKey: 'key-topup-1',
      }),
      'intention',
      expect.anything(),
    );
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(result.clientSecret).toBe('cs_first');
    // Commit strictly precedes the provider call.
    expect(txLog).toEqual(['begin', 'commit', 'gateway']);
  });

  it('runs the guard and reservation on the SAME transaction connection', async () => {
    await svc.deposit(1, 250, 'card', undefined, 'key-topup-1');

    const lockConn = mocks.lockByUserId.mock.calls[0][1];
    const guardConn = mocks.findOpenWalletTopup.mock.calls[0][5];
    const reserveConn = mocks.reserveGatewayOperation.mock.calls[0][3];
    expect(lockConn).toBeTruthy();
    expect(guardConn).toBe(lockConn);
    expect(reserveConn).toBe(lockConn);
  });

  it('a same-key retry reports the real state without a second gateway call', async () => {
    const first = await svc.deposit(1, 250, 'card', undefined, 'key-topup-1');

    mocks.reserveGatewayOperation.mockResolvedValueOnce({
      created: false,
      paymentId: 501,
      traceId: 'trace-existing',
      result: IN_PROGRESS,
    });

    const retry = await svc.deposit(1, 250, 'card', undefined, 'key-topup-1');

    expect(first.clientSecret).toBe('cs_first');
    expect(retry.success).toBe(false);
    expect(retry.clientSecret).toBeNull();
    expect(retry.status).toBe('processing');
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(2);
    expect(mocks.reserveGatewayOperation.mock.calls[1][1].idempotencyKey).toBe('key-topup-1');
  });

  // B38-F1-04 — a keyless top-up has no durable operation identity, so it must
  // fail validation before the lock, the reservation or any provider call.
  it('rejects a keyless top-up before the transaction and before any gateway call', async () => {
    await expect(svc.deposit(1, 250, 'card')).rejects.toThrow(/idempotencyKey is required/i);

    expect(mocks.withTransaction).not.toHaveBeenCalled();
    expect(mocks.lockByUserId).not.toHaveBeenCalled();
    expect(mocks.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.createGatewayIntention).not.toHaveBeenCalled();
    expect(txLog).toEqual([]);
  });
});

describe('Atomic reservation — concurrency (mocked serialization)', () => {
  it('two concurrent different-key requests create exactly one reservation and one gateway call', async () => {
    useSerialTransactions();
    useSharedStore();

    const [a, b] = await Promise.all([
      svc.deposit(1, 250, 'card', undefined, 'key-concurrent-a'),
      svc.deposit(1, 250, 'card', undefined, 'key-concurrent-b'),
    ]);

    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(openRows.size).toBe(1);
    expect(txLog.filter((entry) => entry === 'gateway')).toHaveLength(1);

    const payable = [a, b].filter((r) => !!r.clientSecret);
    const blocked = [a, b].filter((r) => !r.clientSecret);
    expect(payable).toHaveLength(1);
    expect(blocked).toHaveLength(1);
    expect(blocked[0].status).toBe('processing');
    expect(blocked[0].message).toMatch(/already being processed/i);
  });

  it('two concurrent same-key requests create one reservation and one gateway call', async () => {
    useSerialTransactions();
    useSharedStore();

    const [a, b] = await Promise.all([
      svc.deposit(1, 250, 'card', undefined, 'key-concurrent-same'),
      svc.deposit(1, 250, 'card', undefined, 'key-concurrent-same'),
    ]);

    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(2);
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(openRows.size).toBe(1);
    expect(txLog.filter((entry) => entry === 'gateway')).toHaveLength(1);

    const payable = [a, b].filter((r) => !!r.clientSecret);
    expect(payable).toHaveLength(1);
  });

  it('different users create independent reservations', async () => {
    useSerialTransactions();
    useSharedStore();
    mocks.findByUserId.mockImplementation(async (userId: number) => ({ ...WALLET, user_id: userId }));
    mocks.lockByUserId.mockImplementation(async (userId: number) => ({ id: WALLET.id, user_id: userId, currency_code: 'EGP' }));

    const [a, b] = await Promise.all([
      svc.deposit(1, 250, 'card', undefined, 'key-user-1'),
      svc.deposit(2, 250, 'card', undefined, 'key-user-2'),
    ]);

    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(2);
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(2);
    expect(openRows.size).toBe(2);
    expect(a.clientSecret).toBe('cs_first');
    expect(b.clientSecret).toBe('cs_first');
  });

  it('a different economic payload is treated as a new operation (documented semantics)', async () => {
    useSerialTransactions();
    useSharedStore();

    const first = await svc.deposit(1, 250, 'card', undefined, 'key-amount-250');
    const second = await svc.deposit(1, 300, 'card', undefined, 'key-amount-300');

    expect(first.clientSecret).toBe('cs_first');
    expect(second.clientSecret).toBe('cs_first');
    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(2);
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(2);
    expect(openRows.size).toBe(2);
  });

  it('a terminal/cleared previous operation no longer blocks a new key', async () => {
    mocks.findOpenWalletTopup.mockResolvedValueOnce(null);

    const result = await svc.deposit(1, 250, 'card', undefined, 'fresh-key-after-terminal');

    expect(mocks.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(mocks.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(result.clientSecret).toBe('cs_first');
  });
});

describe('Atomic reservation — failure handling', () => {
  it('maps a wallet lock wait timeout to a retryable 503 with no reservation and no gateway call', async () => {
    mocks.lockByUserId.mockRejectedValueOnce({ code: 'ER_LOCK_WAIT_TIMEOUT' });

    const failure = await svc.deposit(1, 250, 'card', undefined, 'key-lock').catch((err) => err);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure.statusCode).toBe(503);
    expect(failure.code).toBe('SYSTEM_SERVICE_UNAVAILABLE');
    expect(mocks.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(txLog).toEqual(['begin', 'rollback']);
  });

  it('maps a deadlock to a retryable 503 with no reservation and no gateway call', async () => {
    mocks.lockByUserId.mockRejectedValueOnce({ code: 'ER_LOCK_DEADLOCK' });

    const failure = await svc.deposit(1, 250, 'card', undefined, 'key-deadlock').catch((err) => err);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure.statusCode).toBe(503);
    expect(mocks.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  it('a reservation error rolls the transaction back and never calls the gateway', async () => {
    mocks.reserveGatewayOperation.mockRejectedValueOnce(new ConflictError('reservation failed'));

    await expect(svc.deposit(1, 250, 'card', undefined, 'key-reservation-error'))
      .rejects.toThrow(/reservation failed/);

    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(txLog).toEqual(['begin', 'rollback']);
  });

  it('a guard read failure keeps the fail-closed 503 and rolls back', async () => {
    mocks.findOpenWalletTopup.mockRejectedValueOnce(new Error('db read failed'));

    const failure = await svc.deposit(1, 250, 'card', undefined, 'key-guard').catch((err) => err);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure.statusCode).toBe(503);
    expect(failure.errorCode).toBe('SERVICE_UNAVAILABLE');
    expect(failure.message).toMatch(/could not verify your existing top-ups/i);
    expect(mocks.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(txLog).toEqual(['begin', 'rollback']);
  });

  it('refuses to proceed if the locked wallet row is missing or not owned by the user', async () => {
    mocks.lockByUserId.mockResolvedValueOnce({ id: 7, user_id: 999, currency_code: 'EGP' });

    await expect(svc.deposit(1, 250, 'card', undefined, 'key-wallet-mismatch'))
      .rejects.toThrow(/Wallet is not available/);

    expect(mocks.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(mocks.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(txLog).toEqual(['begin', 'rollback']);
  });
});
