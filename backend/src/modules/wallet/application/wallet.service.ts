import type mysql from 'mysql2/promise';
import { walletRepository } from '../infrastructure/repositories/wallet.repository.js';
import { walletApplicationRepository } from '../infrastructure/repositories/wallet-application.repository.js';
import { transactionService } from '../../financial/application/transaction.service.js';
import { ConflictError, AppError, ValidationError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { withTransaction } from '../../../database/database.transaction.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { isFeatureEnabled } from '../../../shared/utils/feature-flags.js';
import { withdrawWalletHandler, type WithdrawWalletPayload } from '../commands/withdraw-wallet.command.js';
import type { Command } from '../../../shared/command/command-base.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';

const log = createModuleLogger('wallet');

/**
 * B38-R3-B — lazy, single-flight module handles.
 *
 * `payment.service` imports this module, so the dependency must stay dynamic.
 * Caching the import PROMISE (not just the module) makes concurrent top-ups share
 * one resolution instead of racing an import per request.
 */
let paymentServicePromise: Promise<typeof import('../../payment/application/payment.service.js')> | null = null;
let paymentRepositoryPromise: Promise<typeof import('../../payment/infrastructure/repositories/payment.repository.js')> | null = null;

function loadPaymentService() {
  paymentServicePromise ??= import('../../payment/application/payment.service.js');
  return paymentServicePromise;
}

function loadPaymentRepository() {
  paymentRepositoryPromise ??= import('../../payment/infrastructure/repositories/payment.repository.js');
  return paymentRepositoryPromise;
}

export class WalletService {
  /**
   * B38-R2R — how long an unfinished wallet top-up blocks a duplicate top-up of
   * the same amount/currency/method. Matches the payment expiry window so a row
   * that never reached the gateway cannot block top-ups forever.
   */
  private static readonly OPEN_TOPUP_WINDOW_MINUTES = 15;

  async getMyWallet(userId: number) {
    let wallet = await walletRepository.findByUserId(userId);
    if (!wallet) {
      const userRows = await walletApplicationRepository.findUserCurrency(userId);
      const currency = (userRows[0] as any)?.default_currency || 'EGP';
      await walletApplicationRepository.createWallet(userId, currency);
      wallet = await walletRepository.findByUserId(userId);
    }
    return {
      id: wallet.id,
      balance: Number(wallet.balance),
      reserved_balance: Number(wallet.reserved_balance || 0),
      // Canonical available balance (single authority) — balance minus reserved
      // funds. The frontend must display this value directly rather than
      // reconstructing `balance − reserved_balance` client-side.
      available_balance: Number(wallet.balance) - Number(wallet.reserved_balance || 0),
      currencyCode: wallet.currency_code,
      isLocked: !!wallet.is_locked,
    };
  }

  async deposit(
    userId: number,
    amount: number,
    paymentMethod: string,
    returnUrl?: string,
    idempotencyKey?: string,
  ) {
    // B38-F1-04 — a wallet top-up has NO durable business identity before the
    // reservation (the wallet id is reused by legitimate future top-ups), so a
    // keyless request must fail closed here, before any DB/provider work. The
    // old keyless fallback reached `createGatewayIntention` with no local row.
    if (!idempotencyKey) {
      throw new ValidationError(
        'An idempotencyKey is required to start a wallet top-up. Retries of the same top-up must reuse the same key.',
      );
    }

    const wallet = await this.getMyWallet(userId);

    // Create a payment_transactions row up-front via the gateway intention flow
    // (same as booking prepare / marketplace checkout). Paymob's Intention API
    // always returns "pending", so the wallet is credited by the
    // wallet-payment.listener on the `payment:succeeded` event (webhook/confirm/sync).
    const { paymentService } = await loadPaymentService();
    const userRows = await walletApplicationRepository.findDepositCustomer(userId);
    const user = userRows[0] as any;

    // B38-R3-B — ATOMIC WALLET RESERVATION.
    //
    // One short transaction:
    //   1. lock the user's `user_wallets` row (uk_wallet_user = DB mutex);
    //   2. run the open-top-up guard on the SAME connection with a locking read
    //      (FOR UPDATE → current read, never an old REPEATABLE READ snapshot);
    //   3. create the reservation on the SAME connection.
    // The transaction commits before ANY provider I/O. The wallet row lock is
    // never held during the Paymob call.
    //
    // Same economic payload + different key → the existing safe "processing"
    // response, no second reservation. Same key → the reservation path runs so
    // fingerprint validation (B38-R2) stays active. Same-key terminals remain
    // terminal; the guard still releases after the 15-minute window.
    //
    // Fail closed (B38-R2R.1) is preserved: a guard read failure rolls the
    // transaction back and returns a retryable 503 without a provider call.
    const chargeInput = {
      referenceType: 'wallet_topup' as const,
      referenceId: wallet.id,
      amount,
      currency: wallet.currencyCode,
      paymentMethod: paymentMethod as 'card',
      returnUrl: returnUrl || undefined,
      idempotencyKey,
      customerName: user?.full_name,
      customerPhone: user?.full_phone,
      customerEmail: user?.email,
    };

    let gate: { blockedOpen?: any; reserved?: any } = {};
    try {
      gate = await withTransaction(async (conn) => {
        const lockedWallet = await walletRepository.lockByUserId(userId, conn);
        if (!lockedWallet
          || (lockedWallet.user_id != null && Number(lockedWallet.user_id) !== Number(userId))) {
          // The wallet exists (getMyWallet ensures it); a mismatch/missing row is
          // an inconsistent state. Roll back — never proceed without the lock.
          throw new ConflictError('Wallet is not available right now — please retry');
        }

        let openTopup: any = null;
        try {
          const { paymentRepository } = await loadPaymentRepository();
          openTopup = await paymentRepository.findOpenWalletTopup(
            userId,
            amount,
            wallet.currencyCode,
            paymentMethod,
            WalletService.OPEN_TOPUP_WINDOW_MINUTES,
            conn,
            true,
          );
        } catch (guardErr) {
          log.error(
            { err: guardErr, userId, amount },
            'wallet.deposit: unable to verify open top-ups — refusing to create a new intention',
          );
          throw new AppError(
            'We could not verify your existing top-ups right now. Please try again in a moment.',
            503,
            'SERVICE_UNAVAILABLE',
            { code: ErrorCodes.SYSTEM_SERVICE_UNAVAILABLE },
          );
        }

        const sameOperation = !!idempotencyKey
          && String(openTopup?.idempotency_key || '') === idempotencyKey;
        if (openTopup && !sameOperation) {
          return { blockedOpen: openTopup };
        }

        // B38-F1-04 — always reserve (the keyless path is rejected above).
        const reserved = await paymentService.reserveGatewayOperation(userId, chargeInput, 'intention', conn);
        return { reserved };
      });
    } catch (err: any) {
      if (err?.code === 'ER_LOCK_WAIT_TIMEOUT' || err?.code === 'ER_LOCK_DEADLOCK') {
        log.warn({ err, userId }, 'wallet.deposit: wallet row lock contention — retryable');
        throw new AppError(
          'Your wallet is busy right now. Please try again in a moment.',
          503,
          'SERVICE_UNAVAILABLE',
          { code: ErrorCodes.SYSTEM_SERVICE_UNAVAILABLE },
        );
      }
      throw err;
    }

    if (gate.blockedOpen) {
      return {
        success: false,
        paymentId: Number(gate.blockedOpen.id),
        clientSecret: null,
        publicKey: process.env.PAYMOB_PUBLIC_KEY || '',
        status: 'processing',
        message: 'A top-up of this amount is already being processed. Please wait a moment and try again.',
      };
    }

    // ── Reservation committed. Only now may the provider be invoked. ──
    if (!gate.reserved) {
      // Defensive fail-closed: never fall back to a gateway-first initiation.
      throw new AppError(
        'Your top-up could not be reserved. Please try again in a moment.',
        503,
        'SERVICE_UNAVAILABLE',
        { code: ErrorCodes.SYSTEM_SERVICE_UNAVAILABLE },
      );
    }
    const gwResult = gate.reserved.created
      ? await paymentService.executeReservedGatewayOperation(userId, chargeInput, 'intention', gate.reserved)
      : gate.reserved.result;

    if (!gwResult.success) {
      return {
        success: false,
        paymentId: gwResult.paymentId ?? undefined,
        clientSecret: null,
        publicKey: process.env.PAYMOB_PUBLIC_KEY || '',
        status: gwResult.status || 'failed',
        message: (gwResult as any).errorMessage || 'Payment gateway rejected the transaction',
      };
    }

    // B38-R2 — an in-progress/final operation already owns this key. Never
    // start (or pretend to start) a second charge; report the real state.
    if ((gwResult as any).inProgress || (gwResult as any).status === 'paid') {
      return {
        success: false,
        paymentId: gwResult.paymentId,
        clientSecret: null,
        publicKey: process.env.PAYMOB_PUBLIC_KEY || '',
        status: (gwResult as any).status || 'processing',
        message: (gwResult as any).status === 'paid'
          ? 'This top-up was already completed.'
          : 'This top-up is already being processed. Please wait a moment and try again.',
      };
    }

    return {
      success: false,
      paymentId: gwResult.paymentId,
      clientSecret: gwResult.clientSecret || null,
      publicKey: process.env.PAYMOB_PUBLIC_KEY || '',
      status: 'pending',
      message: 'Payment requires action — complete the card form',
    };
  }

  async withdraw(
    userId: number, amount: number, notes?: string,
    branchFinancialDetailsId?: number, conn?: mysql.PoolConnection,
  ) {
    if (!conn && isFeatureEnabled('WALLET_V2_WITHDRAW')) {
      return this.withdrawV2(userId, amount, notes, branchFinancialDetailsId);
    }

    const wallet = await this.getMyWallet(userId);
    if (Number(wallet.balance) < amount) throw new Error('Insufficient balance');

    let withdrawalId = 0;
    const doDeduction = async (c: mysql.PoolConnection) => {
      const state = await walletRepository.lockAndGetBalance(wallet.id, c);
      if (!state) throw new ConflictError('Wallet is locked');
      const balance = state.balance - amount;
      const updated = await walletRepository.updateBalance(wallet.id, balance, state.version, c);
      if (!updated) throw new ConflictError('Concurrent wallet update');

      withdrawalId = await walletApplicationRepository.insertPendingWithdrawal({
        userId, walletId: wallet.id, amount, branchFinancialDetailsId,
      }, c);

      await transactionService.createWalletWithdraw({
        userId, walletId: wallet.id, amount,
        description: notes || 'Withdrawal request',
      }, c);

      return balance;
    };

    const newBalance = conn ? await doDeduction(conn) : await withTransaction(doDeduction);

    // Canonical accounting trigger — same event as the submission flow.
    // One withdrawal request → one canonical `withdrawal_request` posting.
    if (withdrawalId) {
      try {
        eventBusV2.emit('wallet:withdrawal-submitted', {
          withdrawalId,
          userId,
          amount,
          reason: notes || 'Withdrawal request',
        });
      } catch {}
    }

    eventBusV2.emit('wallet:withdrawal', {
      walletId: wallet.id,
      userId,
      amount,
      balance: newBalance,
      currency: wallet.currencyCode,
    });
    if (newBalance < 50) {
      eventBusV2.emit('wallet:low-balance', {
        userId,
        balance: newBalance,
        currency: wallet.currencyCode,
      });
    }
    return { success: true, balance: newBalance };
  }

  private async withdrawV2(userId: number, amount: number, notes?: string, branchFinancialDetailsId?: number) {
    const wallet = await this.getMyWallet(userId);

    let withdrawalId = 0;

    const command: Command = {
      commandId: `withdraw-wallet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      commandType: 'WithdrawWallet',
      aggregateType: 'wallet',
      aggregateId: String(wallet.id),
      payload: { walletId: wallet.id, userId, amount, description: notes } satisfies WithdrawWalletPayload,
      correlationId: `wd_${Date.now()}`,
    };

    const result = await commandPipeline.execute(command, {
      validate: async () => withdrawWalletHandler.validate(command),
      execute: async (cmd, conn) => {
        const withdrawResult = await withdrawWalletHandler.execute(cmd, conn);

        withdrawalId = await walletApplicationRepository.insertPendingWithdrawal({
          userId, walletId: wallet.id, amount, branchFinancialDetailsId,
        }, conn);

        await transactionService.createWalletWithdraw({
          userId, walletId: wallet.id, amount,
          description: notes || 'Withdrawal request',
        }, conn);

        return withdrawResult;
      },
      events: (cmd, res) => withdrawWalletHandler.events!(cmd, res),
    });

    if (result.status === 'error') {
      throw new Error(`WithdrawWallet failed: ${result.message}`);
    }

    const data = result.data!;

    // Canonical accounting trigger — same event as the submission flow.
    if (withdrawalId) {
      try {
        eventBusV2.emit('wallet:withdrawal-submitted', {
          withdrawalId,
          userId,
          amount,
          reason: notes || 'Withdrawal request',
        });
      } catch {}
    }

    eventBusV2.emit('wallet:withdrawal', {
      walletId: wallet.id,
      userId,
      amount,
      balance: data.newBalance,
      currency: wallet.currencyCode,
    });
    if (data.newBalance < 50) {
      eventBusV2.emit('wallet:low-balance', {
        userId,
        balance: data.newBalance,
        currency: wallet.currencyCode,
      });
    }

    return { success: true, balance: data.newBalance };
  }

  async getTransactions(userId: number, filters: {
    type?: string; from?: string; to?: string; page: number; limit: number;
  }) {
    return transactionService.getUserTransactions(userId, filters.page, filters.limit);
  }
}

export const walletService = new WalletService();
