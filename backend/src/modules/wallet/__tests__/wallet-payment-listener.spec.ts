import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { ConflictError } from '../../../shared/errors/app-error.js';

/**
 * U1 / U2 / U4 — wallet top-up credit path (mock-only).
 *
 * The real `wallet-payment.listener` and the real `DepositWallet` command run
 * against mocked repositories, a mocked command pipeline and a mocked event bus:
 * **no database, no Redis, no provider I/O**.
 *
 * Pinned contract:
 *  - a `wallet_topup` `payment:succeeded` credits through exactly ONE command;
 *  - the deposit, the financial transaction, the wallet history row and the
 *    outbox event share ONE caller-supplied transaction connection;
 *  - a malformed payload / missing wallet / failed command / repository error is
 *    REJECTED (fail-closed) instead of being reported as success;
 *  - only a duplicate on `wallet_transactions.uq_wallet_txn_ref` for the same
 *    payment reference AND wallet is treated as an idempotent success, and only
 *    after the committed row is verified;
 *  - a `transactions` source row alone is NOT a completed deposit: the source
 *    row and the wallet credit must agree (same payment, same wallet, credit)
 *    before the handler may skip or deposit, and any partial/contradictory pair
 *    is rejected;
 *  - terminal events (`failed` / `cancelled` / `expired`) never mutate the wallet.
 *
 * The concurrency test at the bottom MODELS row-lock serialization. It proves the
 * command goes through the locking read instead of an optimistic read; it does
 * NOT prove real InnoDB `SELECT ... FOR UPDATE` behaviour.
 */

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  pipelineExecute: vi.fn(),
  findBySource: vi.fn(),
  findByUserId: vi.fn(),
  findById: vi.fn(),
  lockAndGetBalance: vi.fn(),
  persistBalanceUpdate: vi.fn(),
  createTransaction: vi.fn(),
  findTransactionsByReference: vi.fn(),
  createWalletTopup: vi.fn(),
}));

const handlers = new Map<string, (data: any) => Promise<void>>();

vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: {
    on: (event: string, handler: (data: any) => Promise<void>) => {
      handlers.set(event, handler);
    },
    emit: mocks.emit,
    getInMemoryHandlers: vi.fn(() => []),
  },
}));

vi.mock('../infrastructure/repositories/wallet.repository.js', () => ({
  walletRepository: {
    findByUserId: mocks.findByUserId,
    findById: mocks.findById,
    lockAndGetBalance: mocks.lockAndGetBalance,
    persistBalanceUpdate: mocks.persistBalanceUpdate,
    createTransaction: mocks.createTransaction,
    findTransactionsByReference: mocks.findTransactionsByReference,
  },
}));

vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({
  transactionRepository: { findBySource: mocks.findBySource },
}));

vi.mock('../../financial/application/transaction.service.js', () => ({
  transactionService: { createWalletTopup: mocks.createWalletTopup },
}));

vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: mocks.pipelineExecute },
}));

const fakeConn = { execute: vi.fn(), query: vi.fn() } as any;

const WALLET = {
  id: 7,
  user_id: 1,
  balance: '100.00',
  currency_code: 'EGP',
  is_locked: 0,
  version: 1,
};

function succeededEvent(overrides: Record<string, unknown> = {}) {
  return {
    paymentId: 42,
    referenceType: 'wallet_topup',
    referenceId: WALLET.id,
    amount: 50,
    metadata: { userId: 1 },
    ...overrides,
  };
}

function duplicateError(key = 'uq_wallet_txn_ref') {
  const message = `Duplicate entry 'payment-42-7' for key 'wallet_transactions.${key}'`;
  const err: any = new Error(message);
  err.code = 'ER_DUP_ENTRY';
  err.errno = 1062;
  err.sqlMessage = message;
  return err;
}

function succeededHandler() {
  const handler = handlers.get('payment:succeeded');
  expect(handler).toBeTypeOf('function');
  return handler!;
}

beforeAll(async () => {
  const { registerWalletPaymentListeners } = await import('../application/wallet-payment.listener.js');
  registerWalletPaymentListeners();
});

beforeEach(() => {
  vi.resetAllMocks();

  mocks.findBySource.mockResolvedValue([]);
  mocks.findByUserId.mockResolvedValue({ ...WALLET });
  mocks.lockAndGetBalance.mockResolvedValue({ balance: 100, reserved_balance: 0, version: 1 });
  mocks.persistBalanceUpdate.mockResolvedValue(undefined);
  mocks.createWalletTopup.mockResolvedValue(11);
  mocks.createTransaction.mockResolvedValue(12);
  mocks.findTransactionsByReference.mockResolvedValue([]);

  // The pipeline opens the transaction and runs the real command handler on its
  // connection — exactly what the real pipeline does around `handler.execute`.
  mocks.pipelineExecute.mockImplementation(async (cmd: any, handler: any) => ({
    status: 'processed',
    data: await handler.execute(cmd, fakeConn),
  }));
});

describe('wallet top-up — registration', () => {
  it('registers the payment lifecycle handlers', () => {
    for (const event of ['payment:succeeded', 'payment:failed-event', 'payment:cancelled-event', 'payment:expired-event']) {
      expect(handlers.get(event)).toBeTypeOf('function');
    }
  });
});

describe('wallet top-up — success path', () => {
  it('credits through exactly one DepositWallet command with the event values', async () => {
    await succeededHandler()(succeededEvent());

    expect(mocks.pipelineExecute).toHaveBeenCalledTimes(1);
    const command = mocks.pipelineExecute.mock.calls[0][0] as any;
    expect(command.commandType).toBe('DepositWallet');
    expect(command.aggregateType).toBe('wallet');
    expect(command.aggregateId).toBe('7');
    expect(command.payload).toMatchObject({ walletId: 7, userId: 1, amount: 50, currency: 'EGP' });
    expect(command.correlationId).toBe('dep_42');

    expect(mocks.emit).toHaveBeenCalledWith('wallet:deposit', expect.objectContaining({
      walletId: 7, userId: 1, amount: 50, balance: 150, currency: 'EGP',
    }));
    expect(mocks.emit).not.toHaveBeenCalledWith('wallet:low-balance', expect.anything());
  });

  it('emits wallet:low-balance only when the credited balance stays below the threshold', async () => {
    mocks.lockAndGetBalance.mockResolvedValue({ balance: 0, reserved_balance: 0, version: 1 });

    await succeededHandler()(succeededEvent({ amount: 20 }));

    expect(mocks.emit).toHaveBeenCalledWith('wallet:low-balance', expect.objectContaining({
      userId: 1, balance: 20, currency: 'EGP',
    }));
  });

  it('uses ONE transaction connection for balance, ledger, history and outbox', async () => {
    await succeededHandler()(succeededEvent());

    const conn = mocks.lockAndGetBalance.mock.calls[0][1];
    expect(conn).toBe(fakeConn);
    expect(mocks.persistBalanceUpdate.mock.calls[0][3]).toBe(conn);
    expect(mocks.createWalletTopup.mock.calls[0][1]).toBe(conn);
    expect(mocks.createTransaction.mock.calls[0][1]).toBe(conn);

    // The outbox event for the deposit is produced by the command's `events`
    // factory on the same command the pipeline emitted for this transaction.
    const handler = mocks.pipelineExecute.mock.calls[0][1] as any;
    const events = handler.events(mocks.pipelineExecute.mock.calls[0][0], { walletId: 7, userId: 1, newBalance: 150, aggregateVersion: 2 });
    expect(events[0].eventName).toBe('wallet.deposited');
    expect(events[0].context.aggregateVersion).toBe(2);
  });
});

describe('wallet top-up — idempotency', () => {
  it('does not create a second deposit when the event is delivered again', async () => {
    await succeededHandler()(succeededEvent());
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);
    mocks.findTransactionsByReference.mockResolvedValue([
      { reference_type: 'payment', reference_id: 42, wallet_id: 7, direction: 'credit' },
    ]);

    await succeededHandler()(succeededEvent());

    expect(mocks.pipelineExecute).toHaveBeenCalledTimes(1);
    expect(mocks.emit).toHaveBeenCalledTimes(1);
  });

  it('is an idempotent success when BOTH the source row and the matching wallet credit exist', async () => {
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);
    mocks.findTransactionsByReference.mockResolvedValue([
      { reference_type: 'payment', reference_id: 42, wallet_id: 7, direction: 'credit' },
    ]);

    await expect(succeededHandler()(succeededEvent())).resolves.toBeUndefined();

    // The destination wallet is resolved first (the credit must be matched
    // against it), but no deposit is attempted and nothing is announced twice.
    expect(mocks.findByUserId).toHaveBeenCalledTimes(1);
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.lockAndGetBalance).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rejects when a source transaction exists WITHOUT a matching wallet credit', async () => {
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);
    mocks.findTransactionsByReference.mockResolvedValue([]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/inconsistent: a source transaction exists without a matching wallet credit/);

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rejects when the wallet credit exists but belongs to another wallet', async () => {
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);
    mocks.findTransactionsByReference.mockResolvedValue([
      { reference_type: 'payment', reference_id: 42, wallet_id: 999, direction: 'credit' },
    ]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/inconsistent: a source transaction exists without a matching wallet credit/);

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rejects when the wallet credit has the wrong direction', async () => {
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);
    mocks.findTransactionsByReference.mockResolvedValue([
      { reference_type: 'payment', reference_id: 42, wallet_id: 7, direction: 'debit' },
    ]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/inconsistent: a source transaction exists without a matching wallet credit/);

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });

  it('rejects when the wallet credit has the correct wallet and direction but a WRONG payment reference', async () => {
    mocks.findBySource.mockResolvedValue([{ id: 900, source_type: 'wallet', source_id: 42 }]);

    const wrongReferences = [
      // Same wallet, credit direction, but a different payment id.
      { reference_type: 'payment', reference_id: 999, wallet_id: 7, direction: 'credit' },
      // Same id and wallet, credit direction, but a different reference type.
      { reference_type: 'booking_refund', reference_id: 42, wallet_id: 7, direction: 'credit' },
    ];

    for (const row of wrongReferences) {
      mocks.findTransactionsByReference.mockResolvedValue([row]);

      const failure = await succeededHandler()(succeededEvent()).catch((err) => err);
      expect(failure).toBeInstanceOf(ConflictError);
      expect(failure.message).toMatch(/inconsistent: a source transaction exists without a matching wallet credit/);
    }

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.lockAndGetBalance).not.toHaveBeenCalled();
    expect(mocks.persistBalanceUpdate).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rejects when a wallet credit exists WITHOUT a source transaction', async () => {
    mocks.findBySource.mockResolvedValue([]);
    mocks.findTransactionsByReference.mockResolvedValue([
      { reference_type: 'payment', reference_id: 42, wallet_id: 7, direction: 'credit' },
    ]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/inconsistent: a wallet credit exists without a source transaction/);

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a wallet-credit lookup failure instead of treating it as absence', async () => {
    mocks.findTransactionsByReference.mockRejectedValueOnce(new Error('history read failed'));

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/history read failed/);

    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('treats a verified duplicate of the exact payment reference as an idempotent success', async () => {
    mocks.pipelineExecute.mockRejectedValueOnce(duplicateError());
    // The consistency gate sees a clean slate; the duplicate is raised by the DB
    // unique key inside the transaction (gate/TOCTOU window), so the verification
    // read afterwards must find the already-committed row.
    mocks.findTransactionsByReference
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { reference_type: 'payment', reference_id: 42, wallet_id: 7, direction: 'credit' },
      ]);

    await expect(succeededHandler()(succeededEvent())).resolves.toBeUndefined();

    expect(mocks.findTransactionsByReference).toHaveBeenCalledWith('payment', 42);
    // Nothing new to announce: the first delivery already emitted this deposit.
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a duplicate raised by a DIFFERENT constraint', async () => {
    mocks.pipelineExecute.mockRejectedValueOnce(duplicateError('uk_wallet_user'));
    mocks.findTransactionsByReference.mockResolvedValueOnce([]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Duplicate entry/);
    // Only the gate read ran — a duplicate on another constraint is never
    // verified as a wallet credit.
    expect(mocks.findTransactionsByReference).toHaveBeenCalledTimes(1);
  });

  it('propagates a duplicate when the committed credit cannot be verified', async () => {
    mocks.pipelineExecute.mockRejectedValueOnce(duplicateError());
    mocks.findTransactionsByReference.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Duplicate entry/);
  });

  it('propagates a duplicate when the committed credit belongs to another wallet', async () => {
    mocks.pipelineExecute.mockRejectedValueOnce(duplicateError());
    mocks.findTransactionsByReference
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { reference_type: 'payment', reference_id: 42, wallet_id: 999, direction: 'credit' },
      ]);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Duplicate entry/);
  });

  it('propagates the original duplicate when verification itself fails', async () => {
    mocks.pipelineExecute.mockRejectedValueOnce(duplicateError());
    mocks.findTransactionsByReference
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('read failed'));

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Duplicate entry/);
  });
});

describe('wallet top-up — fail-closed paths', () => {
  it('rejects when the command pipeline reports an error', async () => {
    mocks.pipelineExecute.mockResolvedValueOnce({ status: 'error', code: 'CONFLICT', message: 'already processed' });

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/DepositWallet failed/);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a repository exception from the wallet lookup', async () => {
    mocks.findByUserId.mockRejectedValueOnce(new Error('db down'));

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/db down/);
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });

  it('propagates a repository exception from the pre-check', async () => {
    mocks.findBySource.mockRejectedValueOnce(new Error('pre-check down'));

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/pre-check down/);
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });

  it('rejects when the destination wallet does not exist', async () => {
    mocks.findByUserId.mockResolvedValueOnce(null);

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Wallet not found/);
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates a locked-wallet rejection from the command', async () => {
    mocks.lockAndGetBalance.mockResolvedValue(null);
    mocks.findById.mockResolvedValue({ ...WALLET, is_locked: 1 });

    await expect(succeededHandler()(succeededEvent())).rejects.toThrow(/Wallet is locked/);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('rejects malformed payloads instead of reporting success', async () => {
    const invalid = [
      succeededEvent({ paymentId: 0 }),
      succeededEvent({ paymentId: 'abc' }),
      succeededEvent({ metadata: {} }),
      succeededEvent({ metadata: { userId: 0 } }),
      succeededEvent({ amount: 0 }),
      succeededEvent({ amount: -5 }),
      succeededEvent({ amount: 'not-a-number' }),
    ];

    for (const event of invalid) {
      await expect(succeededHandler()(event)).rejects.toThrow(/missing a valid paymentId, userId or positive amount/);
    }
    expect(mocks.findBySource).not.toHaveBeenCalled();
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });
});

describe('wallet top-up — unrelated events', () => {
  it('ignores reference types other than wallet_topup', async () => {
    await succeededHandler()(succeededEvent({ referenceType: 'booking', referenceId: 88 }));

    expect(mocks.findBySource).not.toHaveBeenCalled();
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
  });

  it('terminal events never mutate the wallet', async () => {
    for (const event of ['payment:failed-event', 'payment:cancelled-event', 'payment:expired-event']) {
      const handler = handlers.get(event);
      expect(handler).toBeTypeOf('function');
      await handler!(succeededEvent({ reason: 'declined' }));
    }

    expect(mocks.findBySource).not.toHaveBeenCalled();
    expect(mocks.findByUserId).not.toHaveBeenCalled();
    expect(mocks.lockAndGetBalance).not.toHaveBeenCalled();
    expect(mocks.persistBalanceUpdate).not.toHaveBeenCalled();
    expect(mocks.createWalletTopup).not.toHaveBeenCalled();
    expect(mocks.createTransaction).not.toHaveBeenCalled();
    expect(mocks.pipelineExecute).not.toHaveBeenCalled();
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

describe('wallet top-up — concurrency model (row-lock serialization)', () => {
  it('credits two different payments into one wallet without losing either', async () => {
    let balance = 100;
    let version = 1;
    let held: Promise<void> | null = null;
    let releaseHeld: (() => void) | null = null;

    // Models `SELECT ... FOR UPDATE`: the lock is acquired by the read and held
    // until the balance write completes (the real lock is held until COMMIT).
    mocks.lockAndGetBalance.mockImplementation(async () => {
      while (held) await held;
      held = new Promise<void>((resolve) => {
        releaseHeld = resolve;
      });
      return { balance, reserved_balance: 0, version };
    });

    mocks.persistBalanceUpdate.mockImplementation(async (_walletId: number, newBalance: number, expectedVersion: number) => {
      try {
        // A deposit that bypassed the lock would read a stale version and fail
        // here — the pre-fix behaviour that silently dropped the second credit.
        if (expectedVersion !== version) throw new Error('AggregateVersionConflict');
        balance = newBalance;
        version += 1;
      } finally {
        const release = releaseHeld;
        held = null;
        releaseHeld = null;
        release?.();
      }
    });

    await Promise.all([
      succeededHandler()(succeededEvent({ paymentId: 501, amount: 50 })),
      succeededHandler()(succeededEvent({ paymentId: 502, amount: 70 })),
    ]);

    expect(balance).toBe(220);
    expect(version).toBe(3);
    expect(mocks.persistBalanceUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.emit).toHaveBeenCalledTimes(2);
  });
});
