import { eventBusV2 } from '../../../shared/event-bus/index.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { depositWalletHandler, type DepositWalletPayload } from '../commands/deposit-wallet.command.js';
import { walletRepository } from '../infrastructure/repositories/wallet.repository.js';
import { transactionRepository } from '../../financial/infrastructure/transaction.repository.js';
import { transactionService } from '../../financial/application/transaction.service.js';
import { NotFoundError, ValidationError, ConflictError } from '../../../shared/errors/app-error.js';
import type { Command } from '../../../shared/command/command-base.js';

const log = createModuleLogger('wallet-payment-listener');

/** The single authoritative duplicate guard for a wallet top-up credit. */
const WALLET_TOPUP_DUPLICATE_KEY = 'uq_wallet_txn_ref';

/**
 * True only for a MySQL duplicate-key error raised by
 * `wallet_transactions.uq_wallet_txn_ref`.
 *
 * mysql2 reports `code`/`errno` and keeps the raw server text in `message` (and
 * `sqlMessage`). The constraint name is matched inside that text, following the
 * existing project convention (tournaments/registration-duplicate.ts). Any
 * other duplicate — another table, another key, or an unrecognised shape — is
 * not a verified duplicate and must propagate.
 */
function isWalletTransactionDuplicateError(err: any): boolean {
  if (!err) return false;
  const isDuplicate = err.code === 'ER_DUP_ENTRY' || err.errno === 1062;
  if (!isDuplicate) return false;
  const text = `${err.sqlMessage ?? ''} ${err.message ?? ''}`;
  return text.includes(WALLET_TOPUP_DUPLICATE_KEY);
}

/**
 * A duplicate is treated as an idempotent success only when the credit for THIS
 * payment reference and THIS wallet is already committed. Without that proof the
 * original error is propagated (never suppressed).
 */
async function isVerifiedDuplicateCredit(
  err: unknown,
  paymentId: number,
  walletId: number,
): Promise<boolean> {
  if (!isWalletTransactionDuplicateError(err)) return false;
  try {
    const rows = await walletRepository.findTransactionsByReference('payment', paymentId);
    return rows.some((row: any) =>
      row?.reference_type === 'payment'
      && Number(row?.reference_id) === paymentId
      && Number(row?.wallet_id) === walletId
      && row?.direction === 'credit');
  } catch (verifyErr) {
    log.error(
      { verifyErr, paymentId, walletId },
      'Wallet topup duplicate verification failed — propagating the original error',
    );
    return false;
  }
}

/**
 * Credits the wallet when a card top-up payment succeeds.
 *
 * Wallet deposits create a `payment_transactions` row (reference_type =
 * 'wallet_topup') up-front via the gateway intention flow. Paymob's Intention
 * API always returns "pending", so the credit is performed asynchronously here
 * on the canonical `payment:succeeded` event (fired by webhook / confirm / sync).
 *
 * Accounting: the canonical posting for a wallet top-up is produced by the
 * Accounting Engine (`accounting-event.listener.ts` → `wallet_topup` →
 * ledger_entries → general_ledger). This listener is responsible ONLY for the
 * OPERATIONAL wallet state:
 *   - `transactions` + `transaction_entries` (wallet-flow double-entry — operational)
 *   - `wallet_transactions` (user-facing history — feeds reports/dashboard/CRM)
 *
 * It MUST NOT write `ledger_entries` or `financial_journal_entries` — those are
 * the canonical accounting engine's responsibility (single source of truth).
 *
 * Idempotency: the wallet transaction is keyed by (source_type='wallet',
 * source_id=paymentId) — a duplicate event skips the credit.
 *
 * Consistency gate: `transactions(source_type, source_id)` is a NON-unique
 * index, so a source transaction row alone does NOT prove the wallet credit
 * happened. The handler reconciles the source row against the exact
 * `wallet_transactions` credit (same payment reference, same destination wallet,
 * direction = 'credit') before deciding. A partial or contradictory pair is an
 * integrity failure: it is logged and thrown, never deposited and never marked
 * successful.
 *
 * Fail-closed contract (U2/U4): this handler never reports success for a credit
 * that did not happen. Malformed payloads, a missing wallet, a failed command or
 * a repository error are logged with context and rethrown so the durable replay
 * worker retries the delivery and, when exhausted, routes it to the existing
 * DLQ. The authoritative duplicate guard is the database unique key
 * `wallet_transactions.uq_wallet_txn_ref (reference_type, reference_id)`,
 * verified in the catch path; the consistency gate above decides whether a
 * deposit may be attempted at all and is never a substitute for that unique key.
 */
export function registerWalletPaymentListeners() {
  eventBusV2.on('payment:succeeded', async (data: any) => {
    if (data.referenceType !== 'wallet_topup') return;

    // Required immutable event data — fail closed instead of returning success
    // for a credit that can never happen (U2). The value is validated once here
    // so the deposit, the ledger rows and the wallet history all use the same
    // numbers.
    const paymentId = Number(data.paymentId);
    const userId = Number(data.metadata?.userId);
    const amount = Number(data.amount);
    if (!Number.isInteger(paymentId) || paymentId <= 0
      || !Number.isInteger(userId) || userId <= 0
      || !Number.isFinite(amount) || amount <= 0) {
      log.error(
        { event: 'payment:succeeded', referenceType: data.referenceType, paymentId, userId, amount },
        'Wallet topup event is missing a valid paymentId/userId/positive amount — failing closed',
      );
      throw new ValidationError(
        'Wallet topup payment:succeeded event is missing a valid paymentId, userId or positive amount',
        undefined,
        { paymentId, userId, amount },
      );
    }

    // Wallet id of the destination, recorded only when the lookup succeeded, so
    // the duplicate classifier below never guesses a wallet.
    let duplicateCheckWalletId: number | null = null;
    try {
      // The destination wallet must be known BEFORE the consistency decision:
      // only then can a wallet-history row be proved to belong to this wallet.
      const wallet = await walletRepository.findByUserId(userId);
      if (!wallet) {
        // U2 — the payment succeeded but the destination wallet is missing.
        // Never report success: the credit must stay retryable and visible.
        log.error({ paymentId, userId }, 'Wallet topup: wallet not found for successful topup — failing closed');
        throw new NotFoundError('Wallet');
      }
      duplicateCheckWalletId = Number(wallet.id);

      // Consistency gate. The operational source row and the user-facing wallet
      // credit are written in ONE transaction, so they must agree. Neither the
      // non-unique `transactions` index nor the `wallet_transactions` unique key
      // alone can classify a partially applied prior operation.
      const sourceRows = await transactionRepository.findBySource('wallet', paymentId);
      const creditRows = await walletRepository.findTransactionsByReference('payment', paymentId);
      const matchingCredit = creditRows.some((row: any) =>
        row?.reference_type === 'payment'
        && Number(row?.reference_id) === paymentId
        && Number(row?.wallet_id) === Number(wallet.id)
        && row?.direction === 'credit');

      if (sourceRows.length > 0) {
        if (matchingCredit) {
          // Fully consistent prior credit: idempotent success. No second
          // deposit command and no duplicate wallet:deposit / wallet:low-balance
          // notification.
          log.info(
            { paymentId, walletId: wallet.id },
            'Wallet topup already credited and consistent — idempotent skip',
          );
          return;
        }
        log.error(
          { paymentId, userId, walletId: wallet.id, sourceRows: sourceRows.length, creditRows: creditRows.length },
          'Wallet topup inconsistency: source transaction without a matching wallet credit — refusing to deposit',
        );
        throw new ConflictError(
          `Wallet topup ${paymentId} is inconsistent: a source transaction exists without a matching wallet credit (wallet ${wallet.id})`,
        );
      }

      if (creditRows.length > 0) {
        // A wallet credit for this payment reference without its source
        // transaction: a partial prior operation. Never deposit again and never
        // report success.
        log.error(
          { paymentId, userId, walletId: wallet.id, creditRows: creditRows.length },
          'Wallet topup inconsistency: wallet credit without a source transaction — refusing to deposit',
        );
        throw new ConflictError(
          `Wallet topup ${paymentId} is inconsistent: a wallet credit exists without a source transaction (wallet ${wallet.id})`,
        );
      }

      const command: Command = {
        commandId: `DepositWallet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        commandType: 'DepositWallet',
        aggregateType: 'wallet',
        aggregateId: String(wallet.id),
        payload: { walletId: wallet.id, userId, amount, currency: wallet.currency_code } satisfies DepositWalletPayload,
        correlationId: `dep_${paymentId}`,
      };

      const result = await commandPipeline.execute(command, {
        validate: async () => depositWalletHandler.validate(command),
        execute: async (cmd, conn) => {
          const depositResult = await depositWalletHandler.execute(cmd, conn);

          // Wallet-flow double-entry ledger (transactions + transaction_entries) — OPERATIONAL.
          await transactionService.createWalletTopup({
            userId,
            walletId: wallet.id,
            amount,
            sourceType: 'wallet',
            sourceId: paymentId,
            description: `Card deposit (payment #${paymentId})`,
          }, conn);

          // User-facing wallet history row — feeds financial reports, admin
          // dashboard KPIs, CRM profile and payment reconciliation.
          await walletRepository.createTransaction({
            walletId: wallet.id,
            type: 'deposit',
            amount,
            direction: 'credit',
            referenceType: 'payment',
            referenceId: paymentId,
            description: `Card deposit (payment #${paymentId})`,
          }, conn);

          return depositResult;
        },
        events: (cmd, res) => depositWalletHandler.events!(cmd, res),
      });

      if (result.status === 'error') {
        throw new Error(`DepositWallet failed: ${result.message}`);
      }

      const newBalance = result.data!.newBalance;
      eventBusV2.emit('wallet:deposit', {
        walletId: wallet.id,
        userId,
        amount,
        balance: newBalance,
        currency: wallet.currency_code,
      });
      if (newBalance < 50) {
        eventBusV2.emit('wallet:low-balance', {
          userId,
          balance: newBalance,
          currency: wallet.currency_code,
        });
      }

      log.info({ paymentId, walletId: wallet.id, amount, newBalance }, 'Wallet credited via payment:succeeded');
    } catch (err: any) {
      // U4 — a duplicate on the authoritative unique key means this exact
      // payment credit is already committed. Only then is the delivery a
      // verified no-op; everything else is rethrown so the durable worker can
      // retry instead of marking a lost deposit as processed.
      if (duplicateCheckWalletId !== null
        && await isVerifiedDuplicateCredit(err, paymentId, duplicateCheckWalletId)) {
        log.info(
          { paymentId, userId, walletId: duplicateCheckWalletId },
          'Wallet topup duplicate rejected by uq_wallet_txn_ref — already credited (idempotent)',
        );
        return;
      }
      log.error({ err, paymentId, userId }, 'Wallet: topup credit failed on payment succeeded');
      throw err;
    }
  });

  eventBusV2.on('payment:failed-event', async (data: any) => {
    if (data.referenceType !== 'wallet_topup') return;
    log.warn({ paymentId: data.paymentId, userId: data.metadata?.userId, reason: data.reason }, 'Wallet topup payment failed — no credit');
  });

  eventBusV2.on('payment:cancelled-event', async (data: any) => {
    if (data.referenceType !== 'wallet_topup') return;
    log.warn({ paymentId: data.paymentId, userId: data.metadata?.userId }, 'Wallet topup payment cancelled — no credit');
  });

  eventBusV2.on('payment:expired-event', async (data: any) => {
    if (data.referenceType !== 'wallet_topup') return;
    log.warn({ paymentId: data.paymentId, userId: data.metadata?.userId }, 'Wallet topup payment expired — no credit');
  });

  log.info('Wallet payment listeners registered');
}
