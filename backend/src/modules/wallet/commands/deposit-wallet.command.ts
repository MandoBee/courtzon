import type { PoolConnection } from 'mysql2/promise';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { walletRepository } from '../infrastructure/repositories/wallet.repository.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import { planBalanceUpdate, isLowBalance } from '../domain/wallet-aggregate.js';
import type { Command, CommandHandler } from '../../../shared/command/command-base.js';

const log = createModuleLogger('wallet');

export interface DepositWalletPayload {
  walletId: number;
  userId: number;
  amount: number;
  currency?: string;
}

export interface DepositWalletResult {
  walletId: number;
  userId: number;
  newBalance: number;
  aggregateVersion?: number;
}

export const depositWalletHandler: CommandHandler<Command, DepositWalletResult> = {

  validate: async (command) => {
    const p = command.payload as unknown as DepositWalletPayload;
    if (!p.walletId || p.walletId <= 0) throw new Error('walletId is required and must be positive');
    if (!p.userId || p.userId <= 0) throw new Error('userId is required and must be positive');
    if (!p.amount || p.amount <= 0) throw new Error('amount must be positive');
  },

  execute: async (command, conn: PoolConnection) => {
    const p = command.payload as unknown as DepositWalletPayload;

    // U1 — serialize deposits per wallet with a row lock instead of an
    // optimistic read-then-update. Two different payments crediting the same
    // wallet used to read the same `version`; the loser threw a version
    // conflict (which the payment listener swallowed) and its deposit was lost.
    // `lockAndGetBalance` issues `SELECT ... FOR UPDATE`, so concurrent deposits
    // to the same wallet serialize on the row until this transaction ends.
    //
    // It returns null for a missing OR locked wallet (the WHERE clause requires
    // `is_locked = FALSE`), so the two cases are separated here to preserve the
    // existing error semantics ('Wallet not found' vs 'Wallet is locked').
    const locked = await walletRepository.lockAndGetBalance(p.walletId, conn);
    if (!locked) {
      const existing = await walletRepository.findById(p.walletId, conn);
      if (!existing) throw new NotFoundError('Wallet');
      throw new Error('Wallet is locked');
    }

    const transition = planBalanceUpdate({
      type: 'deposit',
      direction: 'credit',
      amount: p.amount,
      currentBalance: Number(locked.balance),
      currentVersion: locked.version,
      isLocked: false,
    });

    // The row lock already serializes writers; the version predicate stays as a
    // defensive assertion (zero rows affected would mean the lock contract was
    // violated) and still commits atomically with the surrounding transaction.
    await walletRepository.persistBalanceUpdate(p.walletId, transition.newBalance, locked.version, conn);

    if (isLowBalance(transition.newBalance)) {
      log.warn({ walletId: p.walletId, balance: transition.newBalance }, 'wallet.low_balance_after_deposit');
    }

    log.info({ walletId: p.walletId, userId: p.userId, amount: p.amount, version: transition.newVersion }, 'wallet.deposited');
    return { walletId: p.walletId, userId: p.userId, newBalance: transition.newBalance, aggregateVersion: transition.newVersion };
  },

  events: (command, result) => [{
    eventName: 'wallet.deposited',
    payload: {
      walletId: result.walletId,
      userId: result.userId,
      amount: (command.payload as unknown as DepositWalletPayload).amount,
      balance: result.newBalance,
      aggregateVersion: result.aggregateVersion,
    },
    context: {
      aggregateType: 'wallet',
      aggregateId: String(result.walletId),
      aggregateVersion: result.aggregateVersion || 1,
      correlationId: command.correlationId,
      causationId: command.commandId,
    },
  }],
};
