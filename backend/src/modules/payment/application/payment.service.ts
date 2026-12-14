import { randomUUID } from 'node:crypto';
import { paymentRepository, type RefundIntent } from '../infrastructure/repositories/payment.repository.js';
import { paymentStatusRepository } from '../infrastructure/repositories/payment-status.repository.js';
import { paymentGateway } from '../../../shared/services/gateway/gateway-factory.js';
import type { RefundState, PaymentResult, RefundResult } from '../../../shared/services/gateway/payment-gateway.types.js';
import { walletService } from '../../wallet/application/wallet.service.js';
import { walletRepository } from '../../wallet/infrastructure/repositories/wallet.repository.js';
import { transactionService } from '../../financial/application/transaction.service.js';
import { NotFoundError, ConflictError, ValidationError } from '../../../shared/errors/app-error.js';
import { withTransaction } from '../../../database/database.transaction.js';
import type { ChargeInput } from '../presentation/payment.dto.js';
import type mysql from 'mysql2/promise';
import { getRedisClient } from '../../../infrastructure/redis/redis.client.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';
import { commandPipeline } from '../../../shared/command/command-pipeline.js';
import { isFeatureEnabled } from '../../../shared/utils/feature-flags.js';
import { processPaymentHandler, type ProcessPaymentPayload } from '../commands/process-payment.command.js';
import type { Command } from '../../../shared/command/command-base.js';
import {
  classifyPaymobWebhookTransaction,
  type PaymobWebhookClassification,
} from '../domain/paymob-webhook-classification.js';


const log = createModuleLogger('payment');

const FINAL_STATES = new Set(['paid', 'failed', 'cancelled', 'expired', 'refunded']);

/**
 * B38-R3-A — conservative classification of a provider result.
 *
 * A definitive failure is accepted ONLY when the provider explicitly said so
 * (`outcome === 'failed'` and `success === false`). A missing outcome from an
 * older producer is treated as UNKNOWN unless `success === true`, so an
 * unclassified failure can never be promoted to a terminal payment failure.
 */
function classifyPaymentOutcome(result: PaymentResult | null | undefined): 'success' | 'failed' | 'unknown' {
  if (!result) return 'unknown';
  if (result.success === true) {
    // A producer that also claims a definitive failure is contradictory → never trust it.
    return result.outcome === 'failed' ? 'unknown' : 'success';
  }
  if (result.outcome === 'failed') return 'failed';
  return 'unknown';
}

/**
 * A-1 — conservative refund-outcome classification.
 *
 * Only `success: true` (without a contradictory failed marker) is a success.
 * Only an explicit `outcome: 'failed'` is a definitive rejection that proves no
 * refund was created (and may therefore clear a refund arm). Everything else —
 * timeout, reset, 5xx, 429, malformed body, pending, ambiguous, or a missing
 * outcome — is `unknown` and MUST preserve the armed intent.
 */
function classifyRefundOutcome(result: RefundResult | null | undefined): 'success' | 'failed' | 'unknown' {
  if (!result) return 'unknown';
  if (result.success === true) return result.outcome === 'failed' ? 'unknown' : 'success';
  if (result.outcome === 'failed') return 'failed';
  return 'unknown';
}

function safeJsonParse(raw: string): any | null {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * B38-R3-B — outcome of the reservation phase.
 * `created: true` means the row exists but the provider has NOT been called yet;
 * the caller must commit the transaction (if any) before execution.
 */
export interface ReservedGatewayOperation {
  created: boolean;
  paymentId: number;
  traceId: string;
  /** Present when created === false: the existing same-key/final response. */
  result?: any;
}

// ── Card refund crash-window hardening ───────────────────────────────
// After a gateway refund succeeds remotely, the local row is marked 'refunded'
// and the accounting event emitted in the SAME commit. A process crash between
// gateway success and that commit leaves the row 'paid' — a naive retry would
// re-call the gateway and double-refund. The durable refund intent (committed
// BEFORE the gateway call, stored in gateway_response JSON) records executedAt:
//   - within REFUND_RESOLUTION_WINDOW_MS of an arm, a retry refuses to re-call
//     the gateway — it either observes the executor's committed 'refunded'
//     (idempotent) or defers until the window passes;
//   - after the window, a retry asks the gateway for the true refund state and
//     only re-executes when the gateway POSITIVELY reports not_refunded;
//   - any uncertainty fails closed (no second gateway call, no false finalize).
const REFUND_RESOLUTION_WINDOW_MS = 60_000;
const REFUND_DEFER_STEP_MS = 40;
const REFUND_DEFER_MAX_ITERATIONS = 40;

/** Parameters describing one card-refund operation (crash-window hardened). */
type CardRefundOp = {
  paymentId: number;
  /** Paymob ORDER id (correlation / refund-state order lookup). NEVER a refund target. */
  gatewayRef: string;
  /** Paymob TRANSACTION id — the only identifier the refund API accepts (PY-01). */
  transactionId: string;
  currency: string;
  amount: number;
  amountCents: number;
  reason?: string;
  traceId: string;
};

/**
 * R5-D2-B — options for an allocation-scoped PARTIAL refund of a recurring
 * series payment. When `allocationId` is supplied, `refund()` routes to the
 * multi-partial engine: amount <= allocation refundable balance, payment stays
 * `paid` until fully refunded, idempotent per (payment + allocation + key).
 * Normal single-booking refunds call `refund()` WITHOUT options and keep their
 * exact existing behavior.
 */
export interface RefundOptions {
  allocationId?: number;
  seriesId?: number;
  idempotencyKey?: string;
}

const PCI_SENSITIVE_FIELDS = new Set([
  'pan', 'card_number', 'cvv', 'cvv2', 'exp', 'expiry', 'expire',
  'source_data', 'card_holder', 'card_holder_name', 'billing_data',
  'first_6_digits', 'last_4_digits', 'bin', 'sub_brand',
]);

function sanitizeGatewayResponse(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return sanitizeGatewayResponse(JSON.parse(raw)); } catch { return null; }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return raw as Record<string, any>;
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(raw as Record<string, any>)) {
    if (PCI_SENSITIVE_FIELDS.has(key.toLowerCase().replace(/_/g, '').replace(/-/g, ''))) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      cleaned[key] = sanitizeGatewayResponse(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}



export class PaymentService {
  async charge(userId: number, input: ChargeInput) {
    // PHASE 1 (temporary) — Wallet is NOT an active payment/collection method
    // system-wide. New charges must use Card / Cash. The wallet remains fully
    // active as a VALUE STORE: refunds credit it, deposits fund it, withdrawals
    // spend it, and historical wallet-payment rows stay readable. chargeByWallet
    // is kept (dormant) for history / future re-activation.
    if ((input.paymentMethod as string) === 'wallet') {
      throw new ConflictError(
        'Wallet is temporarily unavailable as a payment method. Please use Card or Cash.',
      );
    }

    // B38-R2-F1 — this service is also called directly by internal modules, so
    // the API-boundary rejection must be mirrored here (defense in depth). A bank
    // transfer has no provider verification on this path: accepting it would
    // route to the immediate-paid V2 pipeline, record a successful payment, and
    // emit payment:succeeded/payment:completed without anything being settled.
    if ((input.paymentMethod as string) === 'bank_transfer') {
      throw new ValidationError(
        'Bank transfer is not supported by this payment endpoint. Bank transfers must be recorded through the dedicated approval or payout flow.',
      );
    }

    // Card / online payments need the real gateway to produce a clientSecret
    // or paymentUrl for the frontend card widget. chargeV2 skips the gateway
    // entirely (CQRS pipeline only) and never returns these fields.
    if (input.paymentMethod === 'card') {
      return this.chargeByGateway(userId, input);
    }

    if (isFeatureEnabled('PAYMENT_V2_PROCESS')) {
      return this.chargeV2(userId, input);
    }

    return this.chargeByGateway(userId, input);
  }

  private async chargeByWallet(userId: number, input: ChargeInput) {
    const traceId = randomUUID();

    // ── Idempotency: if client sends idempotencyKey, check for existing payment ──
    if (input.idempotencyKey) {
      const existing = await paymentRepository.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        if ((existing as any).payment_status === 'paid') {
          log.info({ traceId, existingPaymentId: (existing as any).id, idempotencyKey: input.idempotencyKey }, 'Wallet charge idempotency hit — already paid');
          return { success: true, paymentId: (existing as any).id, traceId, status: 'paid' };
        }
        if ((existing as any).payment_status === 'pending') {
          log.info({ traceId, existingPaymentId: (existing as any).id, idempotencyKey: input.idempotencyKey }, 'Wallet charge idempotency hit — returning existing pending');
          return { success: true, paymentId: (existing as any).id, traceId, status: 'pending' };
        }
      }
    }

    const wallet = await walletRepository.findByUserId(userId);
    if (!wallet) {
      throw new NotFoundError('Wallet not found');
    }

    let paymentId = 0;
    let newBalance = 0;

    // ── Atomic: payment creation + wallet debit + ledger + events ──
    await withTransaction(async (conn) => {
      // 1. Create payment_transactions row inside the transaction
      const created = await paymentRepository.create({
        userId,
        bookingId: input.referenceType === 'booking' ? input.referenceId : undefined,
        orderId: input.referenceType === 'order' ? input.referenceId : undefined,
        referenceId: input.referenceType !== 'booking' && input.referenceType !== 'order' ? input.referenceId : undefined,
        referenceType: input.referenceType,
        paymentMethod: 'wallet',
        gatewayProvider: 'wallet_system',
        gatewayReference: `wallet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        amount: input.amount,
        status: 'pending',
        traceId,
        idempotencyKey: input.idempotencyKey,
      }, conn);
      paymentId = created.id;

      // 2. Lock wallet + validate availability (W2: a wallet can only spend
      // balance minus reserved funds — reserved money belongs to an in-flight
      // withdrawal and must never be spendable).
      const state = await walletRepository.lockAndGetBalance(wallet.id, conn);
      if (!state) throw new ConflictError('Wallet is locked');
      const reserved = Number((state as any).reserved_balance ?? 0);
      const available = state.balance - reserved;
      if (available < input.amount) {
        throw new ConflictError(`Insufficient available wallet balance: ${available} < ${input.amount}`);
      }

      // 3. Debit wallet balance
      newBalance = state.balance - input.amount;
      const updated = await walletRepository.updateBalance(wallet.id, newBalance, state.version, conn);
      if (!updated) throw new ConflictError('Concurrent wallet update — please retry');

      // 4. Create wallet_transactions row for user-facing history
      await walletRepository.createTransaction({
        walletId: wallet.id,
        type: 'payment',
        amount: input.amount,
        direction: 'debit',
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        description: `${input.referenceType} payment #${input.referenceId}`,
      }, conn);

      // 5. Create double-entry ledger (transactions + transaction_entries)
      const mappedSourceType = input.referenceType === 'order' ? 'marketplace' : input.referenceType;
      await transactionService.createWalletPayment({
        userId,
        walletId: wallet.id,
        amount: input.amount,
        sourceType: mappedSourceType,
        sourceId: input.referenceId,
        description: `Wallet payment for ${input.referenceType} #${input.referenceId}`,
      }, conn);

      // 6. Lock the payment record + mark it paid + emit events
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new ConflictError('Payment locked by another process');

      await this._processPaymentOutcome(
        conn, locked, 'paid', `wallet_${paymentId}`, traceId, 'wallet',
      );

      // NOTE: canonical accounting for this payment is produced by the
      // Accounting Engine (accounting-event.listener.ts) via payment:succeeded.
      // No financial_journal_entries write here — single source of truth.
    });

    log.info({ traceId, paymentId, userId, amount: input.amount, referenceType: input.referenceType, newBalance }, 'Wallet payment completed');

    return {
      success: true,
      paymentId,
      status: 'paid',
      balance: newBalance,
      traceId,
    };
  }

  private async chargeByGateway(userId: number, input: ChargeInput) {
    if (!input.idempotencyKey) {
      // B38-F1-04 — fail closed BEFORE the provider. Every gateway initiation
      // must be preceded by a durable local reservation. The old keyless
      // gateway-first path (charge, then insert) is no longer reachable.
      throw new ValidationError(
        'An idempotencyKey is required to start a card payment. Retries of the same payment must reuse the same key.',
      );
    }
    return this.initiateReservedGatewayOperation(userId, input, 'charge');
  }

  /**
   * B38 — reserved, concurrency-safe gateway initiation.
   *
   * The row is inserted and committed BEFORE the gateway call, using
   * `uk_idempotency_key` as the atomic gate. Concurrent same-key requests get
   * the existing row and never reach the gateway. The provider reference is
   * persisted immediately after the response; uncertain outcomes leave the row
   * in `processing` so a retry cannot start a second initiation.
   */
  private async initiateReservedGatewayOperation(
    userId: number,
    input: ChargeInput,
    mode: 'charge' | 'intention',
  ): Promise<any> {
    const reserved = await this.reserveGatewayOperation(userId, input, mode);
    if (!reserved.created) return reserved.result;
    return this.executeReservedGatewayOperation(userId, input, mode, reserved);
  }

  /**
   * B38-R3-B — reserve only (no provider call).
   *
   * Safe to call inside a caller-owned transaction: the INSERT (and the
   * duplicate-key lookup) use the supplied connection. The caller MUST commit
   * before calling `executeReservedGatewayOperation`; the gateway call must never
   * run while the reservation transaction (or the wallet row lock) is open.
   *
   * Returns `created: true` for a fresh reservation, or `created: false` with the
   * existing same-key/final-operation response. Fingerprint validation and user
   * scoping are preserved exactly.
   */
  async reserveGatewayOperation(
    userId: number,
    input: ChargeInput,
    mode: 'charge' | 'intention' = 'charge',
    conn?: mysql.PoolConnection,
  ): Promise<ReservedGatewayOperation> {
    const traceId = randomUUID();
    const idempotencyKey = input.idempotencyKey as string;

    const reservation = await paymentRepository.reservePayment({
      userId,
      idempotencyKey,
      bookingId: input.referenceType === 'booking' ? input.referenceId : null,
      orderId: input.referenceType === 'order' ? input.referenceId : null,
      referenceId: input.referenceType !== 'booking' && input.referenceType !== 'order'
        ? (input.referenceId ?? null)
        : null,
      referenceType: input.referenceType,
      paymentMethod: input.paymentMethod,
      gatewayProvider: paymentGateway.provider,
      amount: input.amount,
      currency: input.currency || 'EGP',
      traceId,
      requestFingerprint: input.requestFingerprint,
    }, conn);

    if (!reservation.created) {
      const existing: any = reservation.existing;
      this.assertSamePaymentFingerprint(existing, input, userId);
      const status = String(existing.payment_status || 'created');
      const base = { paymentId: existing.id, traceId, idempotent: true } as Record<string, unknown>;

      if (status === 'paid') {
        return {
          created: false,
          paymentId: existing.id,
          traceId,
          result: mode === 'charge'
            ? { ...base, success: true, status: 'paid' }
            : { ...base, success: true, status: 'paid', clientSecret: null, intentionId: null },
        };
      }

      if (status === 'created' || status === 'pending' || status === 'processing') {
        // Safe in-progress response: never initiate a second charge.
        return {
          created: false,
          paymentId: existing.id,
          traceId,
          result: mode === 'charge'
            ? { ...base, success: true, status, inProgress: true }
            : { ...base, success: true, status, inProgress: true, clientSecret: null, intentionId: null },
        };
      }

      // failed / cancelled / expired / refunded — a retry must use a new key.
      const message = 'Previous payment attempt is final; use a new idempotency key';
      return {
        created: false,
        paymentId: existing.id,
        traceId,
        result: mode === 'charge'
          ? { ...base, success: false, status, errorMessage: message }
          : { ...base, success: false, status, errorMessage: message, clientSecret: null },
      };
    }

    return { created: true, paymentId: reservation.id, traceId };
  }

  /**
   * B38-R3-B — invoke the provider for an already-committed reservation and
   * persist the R3-A outcome classification. Never call this before the
   * reservation transaction (and any caller-owned row lock) has committed.
   */
  async executeReservedGatewayOperation(
    userId: number,
    input: ChargeInput,
    mode: 'charge' | 'intention',
    reserved: ReservedGatewayOperation,
  ): Promise<any> {
    const traceId = reserved.traceId;
    const idempotencyKey = input.idempotencyKey as string;
    const paymentId = reserved.paymentId;
    let paymentResult: Awaited<ReturnType<typeof paymentGateway.charge>>;
    try {
      paymentResult = await paymentGateway.charge({
        amount: input.amount,
        currency: input.currency || 'EGP',
        referenceId: input.referenceId,
        referenceType: input.referenceType,
        idempotencyKey,
        returnUrl: input.returnUrl,
        customerEmail: input.customerEmail,
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        customerAddress: input.customerAddress,
      });
    } catch (err) {
      // Provider outcome unknown: keep the reservation and mark it processing.
      // A retry with the same key returns in-progress instead of charging again.
      await paymentRepository.markGatewayUncertain(paymentId).catch((markErr: unknown) => {
        log.error({ err: markErr, paymentId }, 'Failed to mark payment uncertain after gateway throw');
      });
      throw err;
    }

    const outcome = classifyPaymentOutcome(paymentResult);

    if (outcome === 'failed') {
      await paymentRepository.markGatewayFailed(paymentId, paymentResult.rawResponse, input.requestFingerprint).catch((markErr: unknown) => {
        log.error({ err: markErr, paymentId }, 'Failed to mark payment failed after explicit gateway failure');
      });
      return mode === 'charge'
        ? {
            success: false,
            paymentId,
            traceId,
            status: 'failed',
            paymentUrl: paymentResult.paymentUrl,
            clientSecret: paymentResult.clientSecret,
            intentionId: paymentResult.intentionId,
            transactionId: paymentResult.transactionId,
            errorMessage: paymentResult.errorMessage,
          }
        : {
            success: false,
            paymentId,
            traceId,
            status: 'failed',
            clientSecret: null,
            errorMessage: paymentResult.errorMessage,
          };
    }

    if (outcome === 'unknown' || !paymentResult.success) {
      // B38-R3-A — the provider outcome is UNKNOWN (timeout/network/5xx/auth/
      // malformed). Keep the reservation recoverable; never write a terminal
      // failure and never hand out a payable result.
      await paymentRepository.markGatewayUncertain(paymentId).catch((markErr: unknown) => {
        log.error({ err: markErr, paymentId }, 'Failed to mark payment uncertain after unknown gateway outcome');
      });
      log.warn(
        {
          paymentId,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          errorMessage: paymentResult.errorMessage,
        },
        'Gateway outcome unknown — payment kept processing (no definitive failure)',
      );
      const unknownMessage = paymentResult.errorMessage
        || 'Payment gateway outcome is unknown — the payment remains pending verification';
      return mode === 'charge'
        ? {
            success: false,
            unknown: true,
            paymentId,
            traceId,
            status: 'processing',
            errorMessage: unknownMessage,
          }
        : {
            success: false,
            unknown: true,
            paymentId,
            traceId,
            status: 'processing',
            clientSecret: null,
            errorMessage: unknownMessage,
          };
    }

    let persisted = false;
    try {
      persisted = await paymentRepository.markGatewayInitiated(
        paymentId,
        paymentResult.gatewayReference || '',
        paymentResult.rawResponse,
        'pending',
        input.requestFingerprint,
      );
    } catch (err) {
      // Never hide the persistence error: the remote intention may exist even
      // though the local state could not be written.
      log.error({ err, paymentId, idempotencyKey }, 'Gateway succeeded but local initiation update failed');
    }

    if (!persisted) {
      // Re-read once: if the UPDATE actually committed (driver error after
      // commit), the payable result is still safe to return.
      let current: any = null;
      try {
        current = await paymentRepository.findById(paymentId);
      } catch (readErr) {
        log.error({ err: readErr, paymentId }, 'Gateway succeeded but local payment re-read failed');
      }
      const refMatches = !!current
        && String(current.gateway_reference || '') === String(paymentResult.gatewayReference || '')
        && !!paymentResult.gatewayReference;
      persisted = !!current && current.payment_status === 'pending' && refMatches;
    }

    if (!persisted) {
      // B38-R3-A — the provider created the intention but the local state could
      // not be persisted. Never report a safely payable success: keep the row
      // recoverable and surface an unknown result (no client secret / URL).
      await paymentRepository.markGatewayUncertain(paymentId).catch((markErr: unknown) => {
        log.error({ err: markErr, paymentId }, 'Failed to mark payment uncertain after local persistence failure');
      });
      log.error(
        { paymentId, idempotencyKey, gatewayReference: paymentResult.gatewayReference },
        'Provider succeeded but local payment state was not persisted — returning unknown (no payable result)',
      );
      return mode === 'charge'
        ? {
            success: false,
            unknown: true,
            paymentId,
            traceId,
            status: 'processing',
            errorMessage: 'Payment was created but could not be confirmed locally. Please wait a moment and try again.',
          }
        : {
            success: false,
            unknown: true,
            paymentId,
            traceId,
            status: 'processing',
            clientSecret: null,
            errorMessage: 'Payment was created but could not be confirmed locally. Please wait a moment and try again.',
          };
    }

    return mode === 'charge'
      ? {
          success: true,
          paymentId,
          traceId,
          status: 'pending',
          paymentUrl: paymentResult.paymentUrl,
          clientSecret: paymentResult.clientSecret,
          intentionId: paymentResult.intentionId,
          transactionId: paymentResult.transactionId,
        }
      : {
          success: true,
          paymentId,
          traceId,
          clientSecret: paymentResult.clientSecret || null,
          intentionId: paymentResult.intentionId || null,
        };
  }

  /**
   * B38 / B38-R2R — same key must describe the same payment operation.
   *
   * The rules are deliberately strict:
   *   - the key is scoped to the reserving user (a key alone never grants
   *     visibility of another user's payment);
   *   - when the reservation stored an operation fingerprint, the retry MUST
   *     present the SAME fingerprint. Omitting it is a mismatch, never a bypass;
   *   - a retry that presents a fingerprint the reservation never stored is also
   *     a mismatch (that key was first used by a flow that does not fingerprint).
   */
  private assertSamePaymentFingerprint(existing: any, input: ChargeInput, userId?: number): void {
    const amountMatches = Number(existing.amount) === Number(input.amount);
    const currencyMatches =
      String(existing.currency || 'EGP').toUpperCase() === String(input.currency || 'EGP').toUpperCase();
    const typeMatches = (existing.reference_type || null) === (input.referenceType || null);
    const storedRef = existing.reference_type === 'booking'
      ? existing.booking_id
      : existing.reference_type === 'order'
        ? existing.order_id
        : existing.reference_id;
    const existingRef = storedRef == null ? null : Number(storedRef);
    const inputRef = input.referenceId == null ? null : Number(input.referenceId);
    const refMatches = existingRef === inputRef;
    const methodMatches = String(existing.payment_method) === String(input.paymentMethod);
    const userMatches = userId == null || existing.user_id == null || Number(existing.user_id) === Number(userId);

    // B38-R2R — strict fingerprint symmetry:
    //   stored + input  -> must be identical
    //   stored + absent -> mismatch (missing fingerprint cannot bypass)
    //   absent + input  -> mismatch (reservation was never fingerprinted)
    //   absent + absent -> legacy flow, nothing to compare
    const storedFingerprint = this.extractStoredRequestFingerprint(existing);
    const fingerprintMatches = storedFingerprint
      ? input.requestFingerprint === storedFingerprint
      : !input.requestFingerprint;

    if (!amountMatches || !currencyMatches || !typeMatches || !refMatches
      || !methodMatches || !userMatches || !fingerprintMatches) {
      throw new ConflictError(
        'Idempotency key was already used with a different payment payload',
      );
    }
  }

  /** B38-R2 — read the operation fingerprint persisted on the reservation row. */
  private extractStoredRequestFingerprint(existing: any): string | null {
    const raw = existing?.gateway_response;
    if (!raw) return null;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return typeof parsed?.requestFingerprint === 'string' ? parsed.requestFingerprint : null;
    } catch {
      return null;
    }
  }

  /**
   * Handle payment gateway webhook (idempotent + transactional).
   *
   * Only final payment outcomes may change payment state:
   *   paid / success / captured / authorized  →  paid
   *   failed                                  →  failed
   *   cancelled                               →  cancelled
   *   expired                                 →  expired
   *   All other statuses (intended, created, pending, processing, waiting) → ignored.
   */
  async handleWebhook(payload: unknown, signature: string) {
    const valid = await paymentGateway.verifyWebhook(payload, signature);
    if (!valid) {
      log.error({
        msg: 'HMAC verification failed',
        payloadKeys: Object.keys(payload as any),
        hasObj: !!(payload as any)?.obj,
        signatureLength: signature?.length,
      });
      throw new Error('Invalid webhook signature');
    }

    const data = payload as any;
    const isIntentionWebhook = !!data.obj;
    const obj = data.obj ?? data;

    // ── R2-1..R2-3 — Paymob transaction classification ───────────────────
    // Only values that belong to the SIGNED Transaction HMAC contract may
    // classify a callback (Round 2.1: is_refunded / is_voided / is_capture /
    // has_parent_transaction). `is_refund` and `parent_transaction` are NOT
    // signed, so they can only make an otherwise unclassifiable payload
    // ambiguous — they never turn a payload into a refund and never let a
    // refund-related payload fall through to the charge path.
    //
    // Refund / Void / Capture / child / ambiguous callbacks are QUARANTINED:
    // acknowledged (so Paymob stops retrying), logged with their signed fields
    // and left without any financial state change. The provider contract
    // available to this repository cannot identify the local refund intent
    // (no signed refund id, no signed allocation id, and the durable intent
    // does not persist its allocation id), so automatic reconciliation would
    // guess. Signature verification already ran above, before this branch.
    const classification = classifyPaymobWebhookTransaction(obj);
    if (classification.kind !== 'charge') {
      return this._quarantineWebhookCallback(classification, obj);
    }

    // ── Replay protection (Redis "done" marker, 24h TTL) ─────────────
    // B39 — the marker is written only AFTER the webhook has been applied.
    // Writing it before processing turned any crash, any processing failure and
    // even a still-pending delivery into a 24h duplicate, so the gateway's retry
    // was answered "duplicate" and the payment was never processed.
    // Redis is an optimisation, not the authority: the durable guarantee is the
    // conditional payment-status update in _processPaymentOutcome (a final state
    // is written exactly once and its events are emitted once). Unavailability
    // is therefore logged with an explicit code instead of a silent bypass.
    const webhookId = obj.id || data.id || obj.merchant_order_id || obj.intention_id || data.transaction_id;
    if (webhookId) {
      try {
        const redis = getRedisClient();
        const alreadyProcessed = await redis.get(`webhook:processed:${webhookId}`);
        if (alreadyProcessed) {
          log.info({ webhookId }, 'Duplicate webhook rejected (replay protection)');
          return { received: true, note: 'duplicate (replay protected)' };
        }
      } catch (err) {
        log.warn(
          { err, webhookId, code: 'WEBHOOK_REPLAY_DEGRADED' },
          'Webhook replay protection unavailable — continuing on the durable payment-status guard',
        );
      }
    }

    // ── Timestamp check (informational only — Paymob timestamps can     ─
    //    be older than 5 min due to delivery delays / retries)           ─
    const timestamp = obj.created_at || obj.timestamp || data.timestamp || data.created_at;
    if (timestamp) {
      const webhookTime = new Date(timestamp).getTime();
      const ageMs = Date.now() - webhookTime;
      if (Number.isNaN(webhookTime) || Math.abs(ageMs) > 5 * 60 * 1000) {
        log.warn({ webhookId, timestamp, ageMs }, 'Webhook timestamp outside 5min window — processing anyway');
      }
    }

    // Collect all possible gateway references from the payload
    const intentionOrderId = obj.intention_order_id;
    const intentionId = obj.intention_id;
    const orderId = obj.order?.id;
    const rootOrderId = data.order?.id;
    const txnId = obj.id;
    const merchantOrderId = obj.order?.merchant_order_id;

    // PY-01 / PY-10 — `obj.id` is the Paymob TRANSACTION id; `obj.order.id` is
    // the Paymob ORDER id. They are semantically distinct and neither is ever
    // derived from the other. Only the transaction id may be used for refunds.
    const providerTransactionId = txnId != null && String(txnId).trim().length > 0
      ? String(txnId).trim()
      : '';

    const possibleRefs = [...new Set(
      [intentionOrderId, intentionId, orderId, rootOrderId, txnId]
        .filter(v => v != null)
        .map(v => String(v))
    )];

    if (possibleRefs.length === 0) {
      log.error({ msg: 'Missing gateway reference from webhook payload' });
      throw new Error('Missing gateway reference');
    }

    log.info({
      webhookSource: isIntentionWebhook ? 'intention' : 'accept',
      possibleRefs,
      objStatus: obj.status,
      objKeys: Object.keys(obj),
      merchantOrderId,
    }, 'Webhook received');

    // --- Determine new payment status ---
    let newStatus: string | null = null;

    if (isIntentionWebhook) {
      // Intention API: payment outcome is conveyed via boolean flags
      // (success + pending), NOT a string "status" field.
      if (obj.pending === true) {
        log.info({ possibleRefs, objSuccess: obj.success, objPending: obj.pending }, 'Intention API webhook: transaction still pending, ignoring');
        return { received: true, note: 'ignored' };
      }
      if (obj.success === true) {
        newStatus = 'paid';
      } else {
        newStatus = 'failed';
      }

      if (newStatus === 'failed') {
        log.warn({ possibleRefs, objSuccess: obj.success, objPending: obj.pending }, 'Intention webhook: payment failed');
      }
    } else {
      // Accept API webhook: use success flag, but respect pending
      if (obj.success === true) {
        newStatus = 'paid';
      } else if (obj.pending === true) {
        log.info({ possibleRefs, objStatus: obj.status }, 'Accept API webhook: transaction still pending, ignoring');
        return { received: true, note: 'ignored' };
      } else {
        newStatus = 'failed';
      }

      if (newStatus === 'failed') {
        log.warn({ possibleRefs, objStatus: obj.status, objSuccess: obj.success }, 'Accept webhook: payment failed');
      }
    }

    // --- Resolve gateway reference by trying each possible ref ---
    let resolvedGatewayRef = '';
    let preCheck = null as any;

    // Exact gateway_reference match first (fast path — the webhook carries the
    // intention order id directly, or the row was already correlated to the real
    // order id by a previous webhook).
    for (const ref of possibleRefs) {
      preCheck = await paymentRepository.findByGatewayRef(ref);
      if (preCheck) {
        resolvedGatewayRef = ref;
        break;
      }
    }

    // Booking PREPARE correlation: the local row stores gateway_reference = the
    // Paymob INTENTION order id, but the Accept/iframe webhook carries a
    // DIFFERENT transaction order id. Re-correlate via the persisted intention
    // JSON (intention_id / intention_order_id / special_reference == the
    // webhook's merchant_order_id). This is the root-cause fix for the
    // "payment stays pending after Paymob success" production defect.
    if (!preCheck) {
      const correlation = await paymentRepository.findByWebhookCorrelation(possibleRefs, merchantOrderId);
      if (correlation?.ambiguous) {
        log.error(
          { possibleRefs, merchantOrderId, candidates: correlation.candidates },
          'Webhook: ambiguous correlation — quarantined (no payment state change)',
        );
        return { received: true, note: 'ambiguous correlation', ambiguous: true };
      }
      preCheck = correlation?.match ?? null;
      if (preCheck) {
        // Use the webhook's REAL Accept order id if present, else keep the row's
        // stored intention order id — either way the row is now resolved.
        resolvedGatewayRef = String(orderId || rootOrderId || (preCheck as any).gateway_reference || '');
        log.warn({ possibleRefs, matchedId: (preCheck as any).id, resolvedGatewayRef }, 'Webhook: booking_prepare correlated via intention JSON');
      }
    }

    // Fallback: try to find by merchant_order_id (contains our custom reference)
    if (!preCheck && merchantOrderId && typeof merchantOrderId === 'string') {
      const parts = merchantOrderId.split('_');
      const refId = Number(parts[parts.length - 2]);
      if (refId > 0) {
        const refType = parts.slice(0, parts.length - 2).join('_');
        const candidates = await paymentRepository.findByReferenceCandidates(refType, refId, 2);
        if (candidates.length > 1) {
          log.error(
            { merchantOrderId, refType, refId, candidates: candidates.length },
            'Webhook: ambiguous legacy reference — quarantined (no payment state change)',
          );
          return { received: true, note: 'ambiguous correlation', ambiguous: true };
        }
        preCheck = candidates[0] || null;
        if (preCheck) {
          resolvedGatewayRef = String(preCheck.gateway_reference || '');
          log.warn({ merchantOrderId, matchedId: (preCheck as any).id }, 'Webhook: matched via merchant_order_id');
        }
      }
    }

    if (!preCheck) {
      log.error({ possibleRefs, merchantOrderId }, 'Payment transaction not found via any reference');
      throw new NotFoundError('Payment transaction');
    }

    // Persist the REAL Accept transaction order id onto the local row so the
    // webhook/sync/expiry jobs resolve it by the same id going forward.
    // Best-effort: ignores UNIQUE collisions (a concurrent webhook may already
    // have persisted the same real id). resolvedGatewayRef is only set to the
    // real id when the row actually stores it (lockByGatewayRef below depends
    // on the stored value).
    const realOrderId = String(orderId || rootOrderId || obj.id || '');
    if (realOrderId && realOrderId !== String(preCheck.gateway_reference || '')) {
      try {
        const persisted = await paymentRepository.persistGatewayReference(preCheck.id, realOrderId);
        if (persisted) {
          resolvedGatewayRef = realOrderId;
          log.info({ paymentId: preCheck.id, from: preCheck.gateway_reference, to: realOrderId }, 'Webhook: gateway_reference re-correlated to real Accept order id');
        } else {
          resolvedGatewayRef = String(preCheck.gateway_reference || resolvedGatewayRef);
        }
      } catch (persistErr: any) {
        log.warn({ err: persistErr, paymentId: preCheck.id }, 'Webhook: could not persist real order id (best-effort)');
        resolvedGatewayRef = String(preCheck.gateway_reference || resolvedGatewayRef);
      }
    }

    const traceId = (preCheck as any).trace_id || '';

    // --- cancelled / expired → direct status update + cancel pending booking ---
    if (newStatus === 'cancelled' || newStatus === 'expired') {
      const result = await withTransaction(async (conn) => {
        // B38-R3-C — a correlated row may have no stored reference; lock it by id.
        const transaction = resolvedGatewayRef
          ? await paymentRepository.lockByGatewayRef(resolvedGatewayRef, conn)
          : await paymentRepository.lockById(preCheck.id, conn);
        if (!transaction) throw new NotFoundError('Payment transaction');
        const updateResult = await paymentStatusRepository.cancelPending(transaction.id, newStatus, conn);
        if (updateResult.affectedRows > 0) {
          log.info({ traceId, txnId: transaction.id, status: newStatus }, 'Payment cancelled/expired via webhook');
          const refId = transaction.reference_type === 'booking' && transaction.booking_id
            ? transaction.booking_id
            : transaction.reference_id || transaction.order_id || transaction.booking_id || null;
          const eventName = newStatus === 'cancelled' ? 'payment:cancelled-event' as const : 'payment:expired-event' as const;
          await eventBusV2.emit(eventName, {
            paymentId: transaction.id,
            userId: transaction.user_id,
            referenceType: transaction.reference_type,
            referenceId: refId,
            metadata: {
              userId: transaction.user_id,
              paymentMethod: transaction.payment_method,
            },
          }, undefined, conn);
        }
        return { idempotent: updateResult.affectedRows === 0 };
      });
      await this.markWebhookProcessed(webhookId);
      return result;
    }

    // --- paid / failed → full outcome processing ---
    log.info({ gatewayRef: resolvedGatewayRef, newStatus, traceId }, 'PAYMENT PATH = WEBHOOK');
    const paidResult = await withTransaction(async (conn) => {
      // B38-R3-C — a correlated row may have no stored reference; lock it by id.
      const transaction = resolvedGatewayRef
        ? await paymentRepository.lockByGatewayRef(resolvedGatewayRef, conn)
        : await paymentRepository.lockById(preCheck.id, conn);
      if (!transaction) throw new NotFoundError('Payment transaction');

      // PY-01 — record the provider TRANSACTION id from the callback (`obj.id`).
      //   - only a PAID callback is recorded: a later failed attempt must never
      //     replace the transaction that actually captured the money;
      //   - the id is never the order id, and a payload whose `obj.id` equals the
      //     order id is treated as ambiguous and skipped;
      //   - stored inside `gateway_response` (existing JSON) — no schema change —
      //     and first-write-wins inside the write helper.
      if (newStatus === 'paid' && providerTransactionId
        && providerTransactionId !== String(orderId ?? '')
        && providerTransactionId !== String(rootOrderId ?? '')) {
        const recordOutcome = await paymentRepository.writeGatewayTransactionId(
          transaction.id,
          providerTransactionId,
          conn,
        );
        if (recordOutcome === 'already_recorded') {
          log.info(
            { paymentId: transaction.id },
            'Provider transaction id already recorded — keeping the first one',
          );
        } else if (recordOutcome === 'unsupported_shape') {
          log.warn(
            { paymentId: transaction.id },
            'Legacy gateway_response is not a JSON object — transaction id not recorded (refund will fail closed)',
          );
        } else if (recordOutcome === 'missing_row') {
          log.warn(
            { paymentId: transaction.id },
            'Payment row disappeared while recording the provider transaction id',
          );
        }
      }

      return this._processPaymentOutcome(
        conn, transaction, newStatus as 'paid' | 'failed',
        resolvedGatewayRef, traceId, 'webhook', obj.status, obj.success,
      );
    });

    // Events already emitted inside _processPaymentOutcome — no duplicate needed here.

    await this.markWebhookProcessed(webhookId);
    return paidResult;
  }

  /**
   * R2-1..R2-6 — acknowledge and quarantine a non-charge Paymob callback.
   *
   * Guarantees: no database access, no provider request, no payment /
   * allocation / refund / accounting mutation, and no Redis replay marker.
   * Duplicate and out-of-order deliveries are therefore safe by construction:
   * the result is derived only from the callback's signed fields, so it is
   * stable and side-effect free. Not writing the marker is deliberate (R2-7):
   * a quarantined delivery must stay investigable, and a later delivery for
   * the same id must not be answered "duplicate" by a marker written for an
   * event that was never reconciled.
   *
   * No correlation against local rows is attempted: this repository has no
   * signed field that identifies the original payment or the durable refund
   * intent. The minimum evidence required is documented in
   * docs/payment/paymob.md ("Refund callback correlation").
   */
  private _quarantineWebhookCallback(
    classification: PaymobWebhookClassification,
    obj: Record<string, any>,
  ) {
    // `obj.id` is the callback's own transaction id (the refund/capture/void
    // transaction). The original transaction is recorded separately and never
    // substituted for it (R2-3).
    const transactionId = obj?.id != null ? String(obj.id) : null;
    const parentTransactionId = obj?.parent_transaction != null ? String(obj.parent_transaction) : null;
    const amountCents = Number(obj?.amount_cents);
    const currency = typeof obj?.currency === 'string' ? obj.currency : null;
    const pending = obj?.pending === true;
    const providerStatus = typeof obj?.status === 'string' ? obj.status.toLowerCase() : '';
    const failed = obj?.success === false
      || ['failed', 'declined', 'rejected', 'cancelled', 'canceled', 'voided', 'expired'].includes(providerStatus);

    const quarantine = {
      kind: classification.kind,
      reason: classification.reason,
      transactionId,
      parentTransactionId,
      amountCents: Number.isFinite(amountCents) ? amountCents : null,
      currency,
      providerStatus: providerStatus || null,
      pending,
      failed,
      signed: classification.signed,
      unsignedHints: classification.unsignedHints,
    };

    log.warn(
      quarantine,
      'Paymob callback quarantined — no financial reconciliation is performed',
    );

    return {
      received: true,
      note: `${classification.kind} callback acknowledged (quarantined; no financial reconciliation is performed)`,
      quarantine,
    };
  }

  /**
   * B39 — mark a webhook id as fully processed, AFTER its outcome was applied.
   *
   * Best effort by design: the durable guarantee is the conditional payment
   * status update (a final state and its events are written exactly once), so a
   * Redis failure must neither fail the delivery nor be treated as missing
   * protection. Only terminal outcomes call this; `ignored` (still pending) and
   * `ambiguous correlation` deliveries deliberately do not, so a later,
   * meaningful delivery for the same id is still processed.
   */
  private async markWebhookProcessed(webhookId: unknown): Promise<void> {
    if (!webhookId) return;
    try {
      const redis = getRedisClient();
      await redis.set(`webhook:processed:${webhookId}`, 'done', 'EX', 86400);
    } catch (err) {
      log.warn(
        { err, webhookId, code: 'WEBHOOK_REPLAY_MARK_FAILED' },
        'Webhook processed but the replay marker could not be stored',
      );
    }
  }

  /**
   * Synchronize pending payments by polling Paymob.
   * Should be called by a scheduled job every ~5 minutes.
   */
  async syncPendingPayments(shouldCallGateway?: () => boolean) {
    const payments = await paymentRepository.findPendingPayments(1);
    if (payments.length === 0) return { synced: 0 };

    log.info({ count: payments.length }, 'Starting payment sync');

    let synced = 0;
    for (const ptx of payments as any[]) {
      try {
        // Round 2.10I/J — the scheduled caller may revoke permission at any
        // time. Re-check immediately before EVERY provider request so a
        // mid-batch change stops the remaining batch instead of issuing more
        // outbound calls. Manual callers omit the callback and are unchanged.
        if (shouldCallGateway && !shouldCallGateway()) {
          log.info(
            { code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED', processed: synced, total: payments.length },
            'Automated Paymob outbound disabled — stopping payment sync batch',
          );
          break;
        }
        const remoteStatus = await paymentGateway.getTransactionStatus(ptx.gateway_reference, ptx.order_id);
        const traceId = ptx.trace_id || '';
        const outcome = classifyPaymentOutcome(remoteStatus);
        // B38-R3-A — only a definitive provider outcome may change local state.
        // Pending/unknown/timeout/auth/5xx results are skipped, never failed.
        const newStatus: 'paid' | 'failed' | null =
          outcome === 'success' ? 'paid' :
          outcome === 'failed' ? 'failed' : null;

        if (newStatus === 'failed') {
          log.warn({ txnId: ptx.id, gatewayRef: ptx.gateway_reference, remoteStatus: remoteStatus.status }, 'Sync detected definitively failed payment');
        }

        if (!newStatus) {
          log.info(
            { txnId: ptx.id, gatewayRef: ptx.gateway_reference, status: remoteStatus.status, errorMessage: remoteStatus.errorMessage },
            'Sync outcome not definitive — payment left unchanged',
          );
          continue;
        }

        log.info({ txnId: ptx.id, gatewayRef: ptx.gateway_reference, newStatus, traceId }, 'PAYMENT PATH = SYNC_JOB');
        await withTransaction(async (conn) => {
          const locked = await paymentRepository.lockByGatewayRef(ptx.gateway_reference, conn);
          if (!locked) return;
          const result = await this._processPaymentOutcome(
            conn, locked, newStatus, ptx.gateway_reference, traceId, 'sync',
            remoteStatus.status, remoteStatus.success,
          );
          if (!result.idempotent) synced++;
        });

        log.info({ traceId, txnId: ptx.id, gatewayRef: ptx.gateway_reference, newStatus }, 'Payment synced');
      } catch (err) {
        log.error({ txnId: ptx.id, gatewayRef: ptx.gateway_reference, error: String(err) }, 'Sync failed for payment');
      }
    }

    log.info({ synced, total: payments.length }, 'Payment sync complete');
    return { synced, total: payments.length };
  }

  /**
   * Manual recovery for a specific payment by gateway reference.
   * Admin-initiated — calls getTransactionStatus() on Paymob and runs
   * _processPaymentOutcome() with the same idempotency protections as webhook/sync.
   */
  async recoverPayment(gatewayReference: string, initiatedBy: number) {
    const transaction = await paymentRepository.findByGatewayRef(gatewayReference);
    if (!transaction) throw new NotFoundError('Payment transaction not found for gateway reference');

    const traceId = (transaction as any).trace_id || '';
    log.info({ traceId, gatewayRef: gatewayReference, initiatedBy }, 'Manual recovery initiated');

    const remoteStatus = await paymentGateway.getTransactionStatus(gatewayReference, (transaction as any).order_id);
    const outcome = classifyPaymentOutcome(remoteStatus);
    // B38-R3-A — an unknown lookup must never be converted into a local failure.
    if (outcome === 'unknown') {
      log.warn(
        { traceId, gatewayRef: gatewayReference, status: remoteStatus.status, errorMessage: remoteStatus.errorMessage },
        'Manual recovery outcome unknown — no local state change',
      );
      return {
        recovered: false,
        note: 'Provider outcome unknown — no update performed; retry later or await webhook/reconciliation',
        remoteStatus: remoteStatus.status,
      };
    }
    const newStatus: 'paid' | 'failed' = outcome === 'success' ? 'paid' : 'failed';

    let recovered = false;
    let idempotent = true;
    await withTransaction(async (conn) => {
      const locked = await paymentRepository.lockByGatewayRef(gatewayReference, conn);
      if (!locked) return;
      const result = await this._processPaymentOutcome(
        conn, locked, newStatus, gatewayReference, traceId, 'manual',
        remoteStatus.status, remoteStatus.success,
      );
      idempotent = result.idempotent;
      if (!idempotent) recovered = true;
    });

    log.info({ traceId, gatewayRef: gatewayReference, recovered, idempotent, initiatedBy }, 'Manual recovery completed');
    return {
      recovered,
      idempotent,
      gatewayReference,
      paymentStatus: newStatus,
      remoteStatus: remoteStatus.status,
    };
  }

  /**
   * Single unified method for processing a payment outcome.
   * Called by webhook, sync, manual recovery, and confirm paths.
   * Runs inside an existing transaction with FOR UPDATE lock
   * already held on the payment row.
   *
   * Updates the payment status and emits outcome events
   * (payment:succeeded/payment:failed-event + payment:completed/payment:failed).
   * Business modules handle their own fulfillment via event listeners.
   *
   * If any step fails, the entire transaction rolls back.
   */
  private async _processPaymentOutcome(
    conn: mysql.PoolConnection,
    transaction: any,
    newStatus: 'paid' | 'failed',
    gatewayRef: string,
    traceId: string,
    source: 'webhook' | 'sync' | 'manual' | 'confirm' | 'wallet' | 'expiry',
    gatewayStatus?: string,
    payloadSuccess?: boolean,
  ): Promise<{ idempotent: boolean }> {
    // Idempotency: skip if already in a final state
    if (FINAL_STATES.has(transaction.payment_status)) {
      log.info({ traceId, txnId: transaction.id, status: transaction.payment_status, source }, 'Already final — idempotent skip');
      return { idempotent: true };
    }

    // Log every status change (BEFORE every UPDATE)
    log.info({
      traceId, source,
      txnId: transaction.id,
      orderId: transaction.order_id,
      oldStatus: transaction.payment_status,
      newStatus,
      gatewayStatus: gatewayStatus ?? null,
      gatewayRef,
    }, 'Payment status change');

    if (newStatus === 'failed') {
      log.warn({
        traceId, source,
        txnId: transaction.id,
        orderId: transaction.order_id,
        oldStatus: transaction.payment_status,
        newStatus,
        gatewayStatus: gatewayStatus ?? null,
        gatewayRef,
      }, 'Payment failed');
    }

    // Update payment status (safe conditional — only if still mutable)
    const updateResult = await paymentStatusRepository.markOutcome(transaction.id, newStatus, conn);

    if (updateResult.affectedRows === 0) {
      // Another process beat us — idempotent exit
      log.info({ traceId, txnId: transaction.id, source }, 'Race condition — another process already updated status');
      return { idempotent: true };
    }

    // ── SINGLE CANONICAL EMISSION POINT ──
    // Emit directly within the transaction (conn) so:
    //   1. published_events is written atomically with the status update
    //   2. emit()'s own onAfterCommit fires in-memory handlers (booking listener,
    //      notification engine, socket publisher) after commit — no nested hook nesting.
    const freshRows = await paymentStatusRepository.findOutcomeProjection(transaction.id, conn);
    const fresh = (freshRows as any[])[0] || transaction;
    const refId = fresh.reference_type === 'booking' && fresh.booking_id
      ? fresh.booking_id
      : fresh.reference_id || fresh.order_id || fresh.booking_id || null;
    const commonMeta = {
      gatewayRef,
      userId: fresh.user_id,
      paymentMethod: fresh.payment_method,
      currency: fresh.currency || 'EGP',
      gateway: paymentGateway.provider,
    };
    if (newStatus === 'paid') {
      await eventBusV2.emit('payment:succeeded', {
        paymentId: fresh.id,
        referenceType: fresh.reference_type,
        referenceId: refId,
        amount: Number(fresh.amount),
        metadata: commonMeta,
      }, undefined, conn);
      await eventBusV2.emit('payment:completed', {
        paymentId: fresh.id,
        userId: fresh.user_id,
        amount: Number(fresh.amount),
        currency: commonMeta.currency,
        gateway: commonMeta.gateway,
      }, undefined, conn);
    } else if (newStatus === 'failed') {
      await eventBusV2.emit('payment:failed-event', {
        paymentId: fresh.id,
        referenceType: fresh.reference_type,
        referenceId: refId,
        amount: Number(fresh.amount),
        reason: gatewayStatus || `Payment ${newStatus}`,
        metadata: commonMeta,
      }, undefined, conn);
      await eventBusV2.emit('payment:failed', {
        paymentId: fresh.id,
        userId: fresh.user_id,
        amount: Number(fresh.amount),
        currency: commonMeta.currency,
        error: gatewayStatus || `Payment ${newStatus}`,
      }, undefined, conn);
    }

    // NOTE: canonical accounting for this payment outcome is produced by the
    // Accounting Engine (accounting-event.listener.ts) via payment:succeeded /
    // payment:failed-event. No financial_journal_entries write here.

    log.info({ traceId, txnId: transaction.id, status: newStatus, source }, 'Payment outcome processed');

    return { idempotent: false };
  }

  /**
   * Immediate payment confirmation endpoint.
   * Verifies with Paymob, then runs _processPaymentOutcome (same as webhook).
   * Returns immediately if already confirmed (idempotent).
   */
  async confirmPayment(paymentId: number) {
    const transaction = await paymentRepository.findById(paymentId);
    if (!transaction) throw new NotFoundError('Payment transaction');

    const traceId = (transaction as any).trace_id || randomUUID();

    const meta = {
      paymentId,
      gatewayReference: transaction.gateway_reference,
      orderId: (transaction as any).order_id,
      referenceType: (transaction as any).reference_type,
      paymentMethod: (transaction as any).payment_method,
      confirmationSource: 'confirm',
    } as Record<string, unknown>;

    // Already in a final paid state → idempotent success
    if ((transaction as any).payment_status === 'paid') {
      log.info({ ...meta, localStatus: 'paid', idempotent: true }, 'Payment already confirmed — idempotent');
      return { confirmed: true, idempotent: true, paymentStatus: 'paid' };
    }

    log.info({ ...meta, localStatus: transaction.payment_status }, 'Payment confirmation requested');

    // B38-R3-A — never call a provider lookup without a real reference.
    const gatewayRef = typeof transaction.gateway_reference === 'string'
      ? transaction.gateway_reference.trim()
      : '';
    if (!gatewayRef) {
      log.warn({ ...meta }, 'Payment confirmation skipped — no gateway reference to verify');
      return {
        confirmed: false,
        paymentStatus: 'pending',
        note: 'Payment has no gateway reference — awaiting webhook or reconciliation',
      };
    }

    // ── Verify with Paymob (retry up to 60s for pending → paid transition) ──
    const RETRY_MS = 60_000;
    const POLL_INTERVAL = 1_000;
    const verifyStart = Date.now();
    let remoteStatus: PaymentResult | undefined;
    let paymobError: string | undefined;
    let definitive: 'paid' | 'failed' | null = null;
    let lastRemoteStatus = 'unknown';

    while (Date.now() - verifyStart < RETRY_MS) {
      paymobError = undefined;
      remoteStatus = undefined;
      try {
        remoteStatus = await paymentGateway.getTransactionStatus(
          gatewayRef,
          (transaction as any).order_id,
        );
      } catch (err: unknown) {
        paymobError = err instanceof Error ? err.message : String(err);
      }

      if (!paymobError && remoteStatus) {
        lastRemoteStatus = remoteStatus.status || 'unknown';
        const outcome = classifyPaymentOutcome(remoteStatus);
        if (outcome === 'success') { definitive = 'paid'; break; }
        if (outcome === 'failed') { definitive = 'failed'; break; }
        // pending / unknown → keep polling. An unknown outcome MUST NOT end
        // polling as a failure.
      } else {
        log.warn(
          { ...meta, error: paymobError, verificationDurationMs: Date.now() - verifyStart },
          'Paymob verification inconclusive — will retry',
        );
      }

      await new Promise((r) => setTimeout(r, POLL_INTERVAL));
    }

    const verificationDurationMs = Date.now() - verifyStart;

    if (!definitive) {
      // B38-R3-A — no conclusive provider outcome: leave the payment recoverable.
      log.warn(
        { ...meta, paymobError, lastRemoteStatus, verificationDurationMs },
        'Paymob outcome unknown after retries — payment left recoverable',
      );
      return {
        confirmed: false,
        paymentStatus: 'pending',
        error: paymobError,
        note: 'Provider outcome unknown — payment remains recoverable; relying on webhook/reconciliation',
        remoteStatus: lastRemoteStatus,
        verificationDurationMs,
      };
    }

    const newStatus = definitive;
    let confirmed = false;
    let idempotent = false;
    let outcomeError: string | undefined;

    try {
      await withTransaction(async (conn) => {
        const locked = await paymentRepository.lockById(paymentId, conn);
        if (!locked) return;
        const result = await this._processPaymentOutcome(
          conn, locked, newStatus, gatewayRef, traceId, 'confirm',
          lastRemoteStatus, remoteStatus?.success,
        );
        idempotent = result.idempotent;
        if (!idempotent) confirmed = true;
      });
    } catch (err: unknown) {
      outcomeError = err instanceof Error ? err.message : String(err);
    }
    // After confirming the booking, the payment_transaction now has a booking_id.
    let bookingId: number | null = null;
    if (confirmed && newStatus === 'paid') {
      const updated = await paymentRepository.findById(paymentId);
      bookingId = (updated as any)?.booking_id || null;
    }

    log.info({
      ...meta,
      paymobStatus: lastRemoteStatus,
      localStatus: newStatus,
      idempotent,
      bookingId,
      confirmationSource: 'confirm',
      verificationDurationMs,
      finalStatus: newStatus,
      error: outcomeError || undefined,
    }, 'Payment confirmation processed');

    return {
      confirmed,
      idempotent,
      paymentStatus: newStatus,
      bookingId,
      paymobStatus: lastRemoteStatus,
      verificationDurationMs,
      error: outcomeError,
    };
  }

  /**
   * Get current payment status from DB.
   */
  async getPaymentStatus(paymentId: number) {
    const transaction = await paymentRepository.findById(paymentId);
    if (!transaction) throw new NotFoundError('Payment transaction');
    return {
      paymentId: (transaction as any).id,
      userId: (transaction as any).user_id,
      paymentStatus: (transaction as any).payment_status,
      referenceType: (transaction as any).reference_type,
      bookingId: (transaction as any).booking_id,
      orderId: (transaction as any).order_id,
      gatewayReference: (transaction as any).gateway_reference,
      updatedAt: (transaction as any).updated_at,
    };
  }

  /**
   * B38-R3-C — read-only operational report for payments whose provider outcome
   * cannot be proven.
   *
   * SAFETY: no raw provider payloads, client secrets, tokens or credentials are
   * returned. Only safe derived flags/identifiers are exposed. No state changes,
   * no provider calls, no automatic reopening.
   */
  async getUnresolvedPayments(limit = 100) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
    const [openRows, legacyRows] = await Promise.all([
      paymentRepository.findOpenPaymentsWithoutReference(safeLimit),
      paymentRepository.findLegacyFailedCandidates(safeLimit, 30),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      limits: { perCategory: safeLimit, legacySinceDays: 30 },
      openWithoutReference: (openRows as any[]).map((row) => this.describeUnresolvedPayment(row)),
      legacyFailedCandidates: (legacyRows as any[]).map((row) => this.describeLegacyFailedCandidate(row)),
      limitations: [
        'A missing gateway_reference does not prove the provider was never called.',
        'Existing data cannot distinguish "gateway not attempted" from "provider outcome unknown"; both are reported as unknown and are never expired or failed automatically.',
        'A provider payload is summarized from gateway_response without secrets; a row with no stored provider payload cannot be correlated automatically.',
        'Legacy failed candidates are read-only and are never reopened automatically; existing data cannot prove a misclassification.',
        'A gateway_reference on a failed row does not prove provider success; it only proves the provider assigned an identifier at some point.',
        'A failed state does not prove a timeout, and a timeout cannot be proven from the stored fields.',
        'Historical provider outcomes were not preserved; the report cannot distinguish an incorrect legacy failure from a genuine rejection and never verifies with the provider.',
        'Recovery by special_reference requires a Paymob lookup capability that is not implemented in this integration.',
      ],
    };
  }

  private describeUnresolvedPayment(row: any) {
    const provider = this.summarizeProviderPayload(row?.gateway_response);
    return {
      paymentId: Number(row.id),
      userId: row.user_id != null ? Number(row.user_id) : null,
      referenceType: row.reference_type ?? null,
      referenceId: row.reference_id != null ? Number(row.reference_id) : null,
      bookingId: row.booking_id != null ? Number(row.booking_id) : null,
      orderId: row.order_id != null ? Number(row.order_id) : null,
      paymentStatus: row.payment_status,
      createdAt: row.created_at,
      ageMinutes: row.age_minutes != null ? Number(row.age_minutes) : null,
      idempotencyKey: row.idempotency_key ?? null,
      hasGatewayReference: !!String(row.gateway_reference || '').trim(),
      hasProviderPayload: provider.hasProviderPayload,
      providerReference: provider.providerReference,
      specialReference: provider.specialReference,
      requestFingerprintPresent: provider.requestFingerprintPresent,
      outcome: 'unknown' as const,
      classification: provider.hasProviderPayload ? 'provider_payload_present' : 'unknown_outcome_no_reference',
      recoverableAutomatically: false,
    };
  }

  private describeLegacyFailedCandidate(row: any) {
    const provider = this.summarizeProviderPayload(row?.gateway_response);
    const hasGatewayReference = !!String(row?.gateway_reference || '').trim();
    return {
      paymentId: Number(row.id),
      userId: row.user_id != null ? Number(row.user_id) : null,
      referenceType: row.reference_type ?? null,
      referenceId: row.reference_id != null ? Number(row.reference_id) : null,
      paymentStatus: row.payment_status,
      gatewayProvider: row.gateway_provider ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? null,
      ageMinutes: row.age_minutes != null ? Number(row.age_minutes) : null,
      idempotencyKey: row.idempotency_key ?? null,
      hasGatewayReference,
      hasProviderPayload: provider.hasProviderPayload,
      providerReference: provider.providerReference,
      specialReference: provider.specialReference,
      classification: hasGatewayReference
        ? ('failed_with_gateway_reference' as const)
        : ('failed_without_gateway_reference' as const),
      candidateOnly: true as const,
      inclusionReason: hasGatewayReference
        ? 'Failed row with a stored gateway reference: the provider assigned a reference, but neither the failed state nor the reference proves success or a timeout. Manual investigation required.'
        : 'Failed row with no stored gateway reference: the failure may be a definitive rejection or a path that never reached the provider. Manual investigation required.',
      note: 'Review candidate only. Existing data cannot prove this failed row was a misclassified unknown outcome, and no provider verification is claimed. Never reopened automatically.',
    };
  }

  /** Whitelisted summary of gateway_response — never returns secrets. */
  private summarizeProviderPayload(raw: unknown) {
    const empty = {
      hasProviderPayload: false,
      providerReference: null as string | null,
      specialReference: null as string | null,
      requestFingerprintPresent: false,
    };
    const parsed = typeof raw === 'string' ? safeJsonParse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;

    const obj = parsed as Record<string, any>;
    const provider = obj.provider && typeof obj.provider === 'object' && !Array.isArray(obj.provider)
      ? obj.provider as Record<string, any>
      : obj;
    const candidate = provider?.intention_order_id
      ?? provider?.order?.id
      ?? provider?.id
      ?? null;
    const specialReference = typeof provider?.special_reference === 'string' ? provider.special_reference : null;

    return {
      hasProviderPayload: candidate != null || !!specialReference,
      providerReference: candidate != null ? String(candidate) : null,
      specialReference,
      requestFingerprintPresent: typeof obj.requestFingerprint === 'string',
    };
  }

  // Fulfillment removed — PaymentService is now generic.
  // Business modules subscribe to payment:succeeded / payment:failed-event
  // to handle their own fulfillment.

  /**
   * Refund a payment.
   *
   * options (R5-D2-B) — when supplied, routes to the allocation-scoped PARTIAL
   * refund engine for a recurring series payment. `allocationId` + an
   * idempotency key identify one refund operation on one refundable unit; the
   * payment stays `paid` until the full amount is returned. Normal
   * single-booking refunds keep their exact existing behavior (no options).
   */
  async refund(paymentId: number, amount: number, reason?: string, options?: RefundOptions) {
    const transaction = await paymentRepository.findById(paymentId);
    if (!transaction) throw new NotFoundError('Payment transaction');

    const traceId = (transaction as any).trace_id || randomUUID();
    const paymentMethod = (transaction as any).payment_method || 'card';

    // ── Wallet-paid payment (R4) ──
    // Wallet funds live in user_wallets.balance — the gateway has no record of
    // a synthetic wallet charge, so refunding it through the gateway either
    // fails (Paymob) or falsely "succeeds" (MockGateway) and reverses the GL
    // wallet-liability without ever crediting the wallet. Refund by moving the
    // money back through the canonical wallet credit path, then emit the
    // canonical payment:refunded accounting event ONLY after the credit
    // persisted. Idempotency: exactly one (payment_refund, paymentId) row + the
    // paid→refunded guard, both inside the transaction.
    if (paymentMethod === 'wallet') {
      const userId = (transaction as any).user_id;
      const wallet = await walletRepository.findByUserId(userId);
      if (!wallet) {
        throw new Error(`Cannot refund wallet payment ${paymentId}: user ${userId} has no wallet`);
      }

      await withTransaction(async (conn) => {
        const state = await walletRepository.lockAndGetBalance(wallet.id, conn);
        if (!state) throw new ConflictError('Wallet is locked');

        const newBalance = state.balance + amount;
        const updated = await walletRepository.updateBalance(wallet.id, newBalance, state.version, conn);
        if (!updated) throw new ConflictError('Concurrent wallet update — please retry');

        await walletRepository.createTransaction({
          walletId: wallet.id,
          type: 'refund',
          amount,
          direction: 'credit',
          referenceType: 'payment_refund',
          referenceId: paymentId,
          description: reason || `Refund for payment #${paymentId}`,
        }, conn);

        const result = await paymentStatusRepository.markWalletRefunded(paymentId, conn);
        if (result.affectedRows === 0) {
          throw new Error(`Payment ${paymentId} is not in 'paid' state — cannot mark refunded`);
        }

        await eventBusV2.emit('payment:refunded', {
          paymentId,
          userId,
          amount,
          reason,
          traceId,
          referenceType: (transaction as any).reference_type,
          // For subscription payments the business reference lives in
          // `reference_id` (booking_id/order_id are NULL) — fall back to it so a
          // subscription refund reaches the accounting listener with a valid id.
          referenceId: (transaction as any).order_id || (transaction as any).booking_id || (transaction as any).reference_id || null,
          metadata: { paymentMethod: 'wallet' },
        }, undefined, conn);
      });

      log.info({ traceId, paymentId, amount, reason }, 'Wallet payment refunded (wallet credited)');
      return { success: true, refundId: `wallet_${paymentId}`, paymentId };
    }

    // ── Card / gateway payment ──
    // Crash-window hardened refund (approved Option B design).
    //
    // R5-D2-B — an allocation-scoped PARTIAL refund for a recurring series
    // payment (options.allocationId) routes to the dedicated multi-partial
    // engine below; normal single-booking refunds keep `_refundCard` unchanged.
    if (options?.allocationId) {
      if (paymentMethod !== 'card') {
        throw new ConflictError('Allocation partial refunds are only supported for card payments');
      }
      return this._refundSeriesAllocation(transaction, amount, reason, traceId, options);
    }
    return this._refundCard(transaction, amount, reason, traceId);
  }

  /**
   * D-1 (B) — enforce AT MOST ONE unresolved refund operation per original
   * payment.
   *
   * MUST be called while holding the payment row lock (`lockById`, i.e. inside
   * the transaction that is about to create or arm an intent). Because every
   * intent write happens under that lock, the invariant holds across multiple
   * application instances — no in-process mutex is used.
   *
   * "Unresolved" means: armed for provider execution (`executedAt != null`) but
   * not completed. An intent that was never armed (`executedAt == null`) has no
   * provider effect and does not block.
   *
   * Fails closed when the intent collection cannot be interpreted.
   */
  private assertNoUnresolvedRefundOperation(
    raw: unknown,
    options: { excludeAllocationKey?: string; excludeLegacyIntent?: boolean } = {},
  ): void {
    const intents = paymentRepository.readAllocationRefundIntents(raw);
    if (intents === null) {
      throw new ConflictError(
        'Cannot determine the allocation refund state for this payment (gateway_response.allocRefunds is unreadable) — reconcile before retrying',
      );
    }

    const unresolvedAllocation = Object.entries(intents).filter(([key, intent]) =>
      key !== options.excludeAllocationKey
      && intent?.executedAt != null
      && intent?.status !== 'completed');

    const legacy = options.excludeLegacyIntent ? null : paymentRepository.readRefundIntent(raw);
    const legacyUnresolved = !!legacy && legacy.executedAt != null && legacy.status !== 'completed';

    if (unresolvedAllocation.length > 0 || legacyUnresolved) {
      throw new ConflictError(
        'Another refund operation for this payment is unresolved (armed but not completed) — reconcile it before starting a new refund',
      );
    }
  }

  /**
   * D-1 (C) — recompute the local completed-refund baseline at recovery time.
   *
   * The stored `priorRefundedCents` is a snapshot and can miss refunds completed
   * afterwards, so it is NOT the decisive financial baseline. This reads the
   * authoritative local total while holding the payment row lock and re-checks
   * the B invariant (no other unresolved refund operation).
   *
   * `includeAllocations` is true only for recurring-series payments, the only
   * payments that can own `payment_allocations` rows.
   */
  private async localCompletedRefundCents(
    paymentId: number,
    options: { excludeAllocationKey?: string; includeAllocations: boolean },
  ): Promise<{ cents: number; latestAllocationIntent: RefundIntent | null }> {
    return withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      this.assertNoUnresolvedRefundOperation((locked as any).gateway_response, {
        excludeAllocationKey: options.excludeAllocationKey,
        excludeLegacyIntent: true,
      });
      // D-1/B — re-read the latest durable intent under the payment row lock.
      const latestAllocationIntent = options.excludeAllocationKey
        ? await paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, options.excludeAllocationKey)
        : null;
      if (!options.includeAllocations) return { cents: 0, latestAllocationIntent };
      const { paymentAllocationRepository } = await import('../../booking/infrastructure/repositories/payment-allocation.repository.js');
      const total = await paymentAllocationRepository.sumRefundedByPayment(paymentId, conn);
      const cents = Math.round(Number(total) * 100);
      if (!Number.isFinite(cents) || cents < 0) {
        throw new ConflictError(
          `Cannot recover the refund for payment ${paymentId}: the local completed refund total is invalid — reconcile before retry`,
        );
      }
      return { cents, latestAllocationIntent };
    });
  }

  /**
   * M1 — re-read the durable card-refund intent under the payment row lock.
   * Recovery decisions (status / completed / execution window) must never be
   * based on a pre-lock snapshot.
   */
  private async lockCurrentCardRefundState(
    paymentId: number,
  ): Promise<{ payment: any; legacyIntent: RefundIntent | null }> {
    return withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      return {
        payment: locked,
        legacyIntent: paymentRepository.readRefundIntent((locked as any).gateway_response),
      };
    });
  }

  /**
   * F-2 — re-read the allocation refund state under the payment row lock.
   *
   * The recovery loop must decide (completed / armed / defer / re-execute) from
   * the CURRENT durable state, never from a pre-lock `findById` snapshot. The
   * lock is released before `getRefundState`, so no database lock is ever held
   * across a provider call. Only the payment row is locked here (never the
   * allocation row first), preserving the established lock order
   * payment -> payment_allocations used by T1/T2/T3.
   */
  private async lockCurrentAllocationRefundState(
    paymentId: number,
    idempotencyKey: string,
  ): Promise<{ payment: any; intent: RefundIntent | null }> {
    return withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      return {
        payment: locked,
        intent: paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, idempotencyKey),
      };
    });
  }

  /**
   * B-2 — persist the provider refund identity into the durable intent as soon
   * as it is known, BEFORE local finalization. Never overwrites an existing,
   * different id. Best effort: a failed write keeps the intent armed and the
   * refund is finalized only on authoritative success (recovery remains
   * available), so it must not block completion.
   */
  private async persistRefundIdentity(
    paymentId: number,
    scope: { allocationKey?: string },
    refundId: string | null | undefined,
  ): Promise<void> {
    const id = typeof refundId === 'string' ? refundId.trim() : '';
    if (!id) return;
    try {
      await withTransaction(async (conn) => {
        const locked = await paymentRepository.lockById(paymentId, conn);
        if (!locked) return;
        if (scope.allocationKey) {
          const cur = await paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, scope.allocationKey);
          if (!cur || cur.gatewayRefundId) return;
          const updated: RefundIntent = { ...cur, gatewayRefundId: id, updatedAt: new Date().toISOString() };
          await paymentRepository.writeAllocationRefundIntent(
            paymentId, (locked as any).gateway_response, scope.allocationKey, updated, conn,
          );
          return;
        }
        const cur = paymentRepository.readRefundIntent((locked as any).gateway_response);
        if (!cur || cur.gatewayRefundId) return;
        const updated: RefundIntent = { ...cur, gatewayRefundId: id, updatedAt: new Date().toISOString() };
        await paymentStatusRepository.writeRefundIntent(
          paymentId,
          paymentRepository.writeGatewayResponse((locked as any).gateway_response, updated),
          conn,
        );
      });
    } catch (err: unknown) {
      log.error({ err, paymentId, scope }, 'Failed to persist provider refund id — finalization continues; recovery remains available');
    }
  }

  /**
   * Card/gateway refund with crash-window hardening (T1 + resolution loop +
   * T2 arm / T3 finalize). See refund() for the full rationale.
   */
  private async _refundCard(
    payment: any,
    amount: number,
    reason: string | undefined,
    traceId: string,
  ) {
    const paymentId = (payment as any).id;
    const op: CardRefundOp = {
      paymentId,
      gatewayRef: String((payment as any).gateway_reference || paymentId),
      // Resolved from the locked row (PY-01) before any intent is written.
      transactionId: '',
      currency: String((payment as any).currency || (payment as any).currency_code || 'EGP'),
      amount,
      amountCents: Math.round(amount * 100),
      reason,
      traceId,
    };

    const idempotentResult = { success: true, idempotent: true as const, refundId: `existing_refund_${paymentId}`, paymentId };

    // ── T1: durable refund intent (own committed transaction) ──────────
    const ensured = await withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      if ((locked as any).payment_status === 'refunded') return null;
      if ((locked as any).payment_status !== 'paid') {
        throw new ConflictError(`Payment ${paymentId} is not refundable from status '${(locked as any).payment_status}'`);
      }

      // D-1 (B) — a normal refund must not start while an allocation refund on
      // the same original payment is unresolved (its provider effect would be
      // indistinguishable). This operation's own legacy intent is excluded so a
      // crashed attempt can still be resumed/recovered.
      this.assertNoUnresolvedRefundOperation((locked as any).gateway_response, { excludeLegacyIntent: true });

      // PY-01 / PY-10 — the gateway refund API accepts ONLY the Paymob
      // TRANSACTION id. The order reference (`gateway_reference`) is a different
      // identifier and is never substituted. Missing → fail closed BEFORE any
      // durable refund intent is armed, so nothing can be executed blindly.
      const transactionId = paymentRepository.readGatewayTransactionId((locked as any).gateway_response);
      if (!transactionId) {
        throw new ConflictError(
          `Cannot refund payment ${paymentId}: the provider TRANSACTION id is not recorded (only the order reference is available). `
          + 'No refund was requested — reconcile the payment so the transaction callback is recorded, then retry.',
        );
      }
      op.transactionId = transactionId;

      const existing = paymentRepository.readRefundIntent((locked as any).gateway_response);
      if (existing) return existing;
      const intent = paymentRepository.newRefundIntent({
        amount,
        currency: op.currency,
        paymentAmount: Number((locked as any).amount),
      });
      await paymentStatusRepository.writeRefundIntent(
        paymentId,
        paymentRepository.writeGatewayResponse((locked as any).gateway_response, intent),
        conn,
      );
      return intent;
    });

    if (ensured == null) {
      // Already refunded — whoever executed it emitted the single accounting
      // reversal; never re-call the gateway.
      log.info({ traceId, paymentId }, 'Payment already refunded — idempotent, no second gateway refund');
      return idempotentResult;
    }
    let intent = ensured;

    // ── Resolution loop ──────────────────────────────────────────────────
    for (let iteration = 0; iteration <= REFUND_DEFER_MAX_ITERATIONS; iteration++) {
      // M1 — status and intent are read together, under the payment row lock.
      // A stale pre-lock intent must never authorize a provider refund or a
      // finalization decision.
      const { payment: row, legacyIntent } = await this.lockCurrentCardRefundState(paymentId);
      const rowStatus = (row as any).payment_status;
      if (rowStatus === 'refunded') {
        log.info({ traceId, paymentId }, 'Payment already refunded by concurrent execution — idempotent');
        return idempotentResult;
      }
      if (rowStatus !== 'paid') {
        throw new ConflictError(`Payment ${paymentId} is not refundable from status '${rowStatus}'`);
      }
      if (!legacyIntent) {
        throw new ConflictError(
          `Cannot recover the refund for payment ${paymentId}: the durable refund intent is missing — reconcile before retry`,
        );
      }
      intent = legacyIntent;

      // M1 — a durable intent that is already completed means the refund was
      // finalized by another execution: stop without any provider call.
      if (intent.status === 'completed') {
        log.info({ traceId, paymentId, opId: intent.opId }, 'Refund intent already completed under lock — idempotent');
        return idempotentResult;
      }

      if (intent.executedAt == null) {
        // Clean slate — execute (or re-execute after an explicit gateway
        // failure cleared the arm).
        const attempt = await this._executeCardRefund(op, intent);
        if ('deferred' in attempt) {
          await new Promise((r) => setTimeout(r, REFUND_DEFER_STEP_MS));
          continue;
        }
        return attempt.result;
      }

      const ageMs = Date.now() - new Date(intent.executedAt).getTime();
      if (ageMs < REFUND_RESOLUTION_WINDOW_MS) {
        // Fresh arm: a concurrent executor is live (we'll observe its committed
        // 'refunded' state) OR a crash happened inside the window (we must NOT
        // re-call — the first execution may still have landed).
        if (iteration >= REFUND_DEFER_MAX_ITERATIONS) {
          log.warn({ traceId, paymentId, opId: intent.opId }, 'Refund arm unresolved inside resolution window — refusing to re-execute');
          throw new ConflictError(`Refund for payment ${paymentId} is already being resolved; try again shortly`);
        }
        await new Promise((r) => setTimeout(r, REFUND_DEFER_STEP_MS));
        continue;
      }

      // Stale arm (past the cool-off): the gateway is the only source of truth.
      // Never re-call the gateway blind after an uncertain first attempt.
      let state: RefundState;
      try {
        state = await paymentGateway.getRefundState(op.gatewayRef);
      } catch (err: unknown) {
        log.error({ traceId, paymentId, err }, 'getRefundState threw — failing closed');
        state = { outcome: 'unknown', reason: err instanceof Error ? err.message : String(err) };
      }

      if (state.outcome === 'refunded') {
        // D-1 (C) — recompute the local completed baseline at recovery time.
        // The stored `intent.priorRefundedCents` is a snapshot and may miss
        // refunds completed afterwards (e.g. a completed allocation refund on
        // the same original payment), so it is not decisive.
        // M1-L1 — the booking-series decision must come from the LOCKED row,
        // never from the pre-loop payment snapshot.
        const includeAllocations = String((row as any).reference_type) === 'booking_series';
        const { cents: localCompletedCents } = await this.localCompletedRefundCents(paymentId, { includeAllocations });
        if (state.refundedCents < localCompletedCents) {
          throw new ConflictError(
            `Gateway shows ${state.refundedCents}¢ refunded for payment ${paymentId} but the local completed refund total is ${localCompletedCents}¢ — reconcile before retry`,
          );
        }
        const coveredByThisOperation = state.refundedCents - localCompletedCents;
        if (coveredByThisOperation < op.amountCents) {
          log.error({
            traceId, paymentId, opId: intent.opId,
            gatewayRefundedCents: state.refundedCents, priorRefundedCents: intent.priorRefundedCents,
            localCompletedCents, expectedCents: op.amountCents,
          }, 'Gateway refund amount insufficient for recovery — reconciling');
          throw new ConflictError(
            `Gateway shows ${state.refundedCents}¢ refunded for payment ${paymentId} (baseline ${localCompletedCents}¢ locally completed) but the operation needs ${op.amountCents}¢ — reconcile before retry`,
          );
        }
        await this._finalizeCardRefund(op, intent, {
          refundedCents: state.refundedCents,
          isFullyRefunded: state.isFullyRefunded,
          gatewayRefundId: null,
        });
        log.warn({ traceId, paymentId, refundedCents: state.refundedCents, opId: intent.opId }, 'Refund recovered from gateway state — finalized without a second gateway call');
        return idempotentResult;
      }

      if (state.outcome === 'not_refunded') {
        // Gateway has no record of a refund — safe to execute exactly once.
        const attempt = await this._executeCardRefund(op, intent);
        if ('deferred' in attempt) {
          await new Promise((r) => setTimeout(r, REFUND_DEFER_STEP_MS));
          continue;
        }
        return attempt.result;
      }

      // unknown → FAIL CLOSED: never execute, never finalize without proof.
      log.warn({ traceId, paymentId, reason: state.reason, opId: intent.opId }, 'Refund gateway state unknown — failing closed, no refund issued');
      throw new ConflictError(
        `Cannot verify refund state for payment ${paymentId} with the gateway (${state.reason}); no refund was issued — reconcile and retry`,
      );
    }

    throw new ConflictError(`Refund for payment ${paymentId} could not be resolved in time; try again shortly`);
  }

  /**
   * R5-D2-B — allocation-scoped PARTIAL refund for ONE recurring series
   * payment. Mirrors the crash-window hardened T1/T2/T3 lifecycle of the
   * normal card refund, but:
   *   - the authoritative balance comes from `payment_allocations`
   *     (balance = gross − refunded; payment remaining = amount − Σ refunded),
   *   - multiple partial refunds may each have their own durable intent
   *     keyed by (allocationId + idempotencyKey) in gateway_response,
   *   - the payment stays `paid` until the FULL amount is refunded, then flips
   *     to `refunded` exactly once (and emits the canonical payment:refunded,
   *     which drives the existing R5-D1 full-series reversal only at that point),
   *   - intermediate partials do NOT emit payment:refunded (D2-C owns partial
   *     accounting).
   * No gateway call is made directly here — everything goes through the
   * canonical `paymentGateway` abstraction.
   */
  private async _refundSeriesAllocation(
    payment: any,
    amount: number,
    reason: string | undefined,
    traceId: string,
    options: RefundOptions,
  ): Promise<any> {
    const paymentId = Number((payment as any).id);
    const allocationId = Number(options.allocationId);
    const idempotencyKey = options.idempotencyKey || `series-partial:${paymentId}:${allocationId}:${randomUUID()}`;
    const gatewayRef = String((payment as any).gateway_reference || paymentId);
    const currency = String((payment as any).currency || 'EGP');
    const op = {
      paymentId,
      allocationId,
      idempotencyKey,
      gatewayRef,
      // Resolved from the locked row (PY-01) before any intent is written.
      transactionId: '',
      currency,
      amount,
      amountCents: Math.round(amount * 100),
      reason,
      traceId,
      seriesId: options.seriesId != null ? Number(options.seriesId) : null,
      paymentAmount: Number((payment as any).amount || 0),
    };
    const r2 = (n: number) => Math.round(n * 100) / 100;

    const { paymentAllocationRepository } = await import('../../booking/infrastructure/repositories/payment-allocation.repository.js');

    // ── T1: durable intent + STRICT guards in ONE committed transaction ──
    let intent = await withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      if ((locked as any).payment_status === 'refunded') return null;
      if ((locked as any).payment_status !== 'paid') {
        throw new ConflictError(`Payment ${paymentId} is not refundable from status '${(locked as any).payment_status}'`);
      }
      if (String((locked as any).reference_type) !== 'booking_series') {
        throw new ConflictError('Allocation partial refunds are only valid for recurring series card payments');
      }
      if ((locked as any).gateway_settlement_id != null && Number((locked as any).gateway_settlement_id) !== 0) {
        throw new ConflictError('This payment is already gateway-settled — partial refunds are not supported');
      }
      if (op.amount <= 0) throw new ConflictError('Refund amount must be positive');

      // D-1 (B) — at most one unresolved refund operation per original payment.
      // The allocation guard excludes only THIS operation's key; a legacy
      // ordinary-refund intent on the same payment blocks as well.
      this.assertNoUnresolvedRefundOperation((locked as any).gateway_response, { excludeAllocationKey: idempotencyKey });

      const allocation = await paymentAllocationRepository.findByIdForUpdate(allocationId, conn);
      if (!allocation) throw new ConflictError(`Allocation ${allocationId} not found`);
      if (allocation.paymentTransactionId !== paymentId) throw new ConflictError('Allocation does not belong to this payment');
      const allocationBalance = r2(allocation.grossAmount - allocation.refundedAmount);
      if (op.amountCents > Math.round(allocationBalance * 100)) {
        throw new ConflictError('Refund amount exceeds the allocation refundable balance');
      }
      const totalRefunded = await paymentAllocationRepository.sumRefundedByPayment(paymentId, conn);
      const remaining = r2(op.paymentAmount - totalRefunded);
      if (op.amountCents > Math.round(remaining * 100)) {
        throw new ConflictError('Refund amount exceeds the payment remaining refundable balance');
      }

      // PY-01 / PY-10 — refunds require the Paymob TRANSACTION id; the order
      // reference is never substituted. Fail closed before arming any intent.
      const transactionId = paymentRepository.readGatewayTransactionId((locked as any).gateway_response);
      if (!transactionId) {
        throw new ConflictError(
          `Cannot refund payment ${paymentId}: the provider TRANSACTION id is not recorded (only the order reference is available). `
          + 'No refund was requested — reconcile the payment so the transaction callback is recorded, then retry.',
        );
      }
      op.transactionId = transactionId;

      const existing = await paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, idempotencyKey);
      if (existing) return existing;
      const fresh = paymentRepository.newAllocationRefundIntent({
        idempotencyKey, amount, currency,
        allocationId, seriesId: op.seriesId, paymentAmount: op.paymentAmount,
        // PY-01-F — baseline for recovery: everything already refunded on this
        // payment BEFORE this operation. Recovery compares the provider's
        // cumulative refunded amount against (baseline + this operation).
        priorRefundedCents: Math.round(totalRefunded * 100),
      });
      await paymentRepository.writeAllocationRefundIntent(paymentId, (locked as any).gateway_response, idempotencyKey, fresh, conn);
      return fresh;
    });

    if (intent == null) {
      log.info({ traceId, paymentId }, 'Series payment already refunded — idempotent, no second gateway refund');
      return { success: true, idempotent: true, refundId: `existing_refund_${paymentId}`, paymentId };
    }

    // ── Resolution loop (same semantics as the normal card refund) ──
    for (let iteration = 0; iteration <= REFUND_DEFER_MAX_ITERATIONS; iteration++) {
      // F-2 — the recovery decision must use the CURRENT durable state under
      // the payment row lock, never a pre-lock `findById` snapshot. The lock is
      // released here, before `getRefundState`, so no lock is held across the
      // provider call.
      const { payment: row, intent: latest } = await this.lockCurrentAllocationRefundState(paymentId, idempotencyKey);
      const rowStatus = (row as any).payment_status;
      if (rowStatus === 'refunded') {
        return { success: true, idempotent: true, refundId: intent.gatewayRefundId ?? `existing_refund_${paymentId}`, paymentId };
      }
      if (rowStatus !== 'paid') {
        throw new ConflictError(`Payment ${paymentId} is not refundable from status '${rowStatus}'`);
      }
      if (latest) intent = latest;

      if (intent.status === 'completed') {
        return { success: true, idempotent: true, refundId: intent.gatewayRefundId ?? `existing_refund_${paymentId}`, paymentId };
      }

      if (intent.executedAt == null) {
        const attempt = await this._executeAllocationRefund(op, intent);
        if ('deferred' in attempt) {
          await new Promise((res) => setTimeout(res, REFUND_DEFER_STEP_MS));
          continue;
        }
        return attempt.result;
      }

      const ageMs = Date.now() - new Date(intent.executedAt).getTime();
      if (ageMs < REFUND_RESOLUTION_WINDOW_MS) {
        if (iteration >= REFUND_DEFER_MAX_ITERATIONS) {
          throw new ConflictError(`Allocation refund for payment ${paymentId} is already being resolved; try again shortly`);
        }
        await new Promise((res) => setTimeout(res, REFUND_DEFER_STEP_MS));
        continue;
      }

      let state: RefundState;
      try {
        state = await paymentGateway.getRefundState(gatewayRef);
      } catch (err: unknown) {
        log.error({ traceId, paymentId, err }, 'getRefundState threw — failing closed');
        state = { outcome: 'unknown', reason: err instanceof Error ? err.message : String(err) };
      }

      if (state.outcome === 'refunded') {
        // D-1 (C) — the provider reports the CUMULATIVE refunded amount for the
        // original transaction while `op.amountCents` describes THIS operation
        // only. The decisive baseline is the local completed total recomputed
        // NOW (never the snapshot captured when the intent was created): a later
        // completed refund on another allocation would otherwise be attributed
        // to this intent.
        const { cents: localCompletedCents, latestAllocationIntent } = await this.localCompletedRefundCents(paymentId, {
          excludeAllocationKey: idempotencyKey,
          includeAllocations: true,
        });
        // D-1/B — the recovery decision uses the latest durable intent read
        // under the payment row lock (never a stale in-memory copy).
        if (latestAllocationIntent) intent = latestAllocationIntent;
        if (state.refundedCents < localCompletedCents) {
          throw new ConflictError(
            `Gateway shows ${state.refundedCents}¢ refunded for payment ${paymentId} but the local completed refund total is ${localCompletedCents}¢ — reconcile before retry`,
          );
        }
        const coveredByThisOperation = state.refundedCents - localCompletedCents;
        if (coveredByThisOperation < op.amountCents) {
          throw new ConflictError(
            `Gateway shows ${state.refundedCents}¢ refunded in total for payment ${paymentId} (baseline ${localCompletedCents}¢ locally completed) but this operation needs ${op.amountCents}¢ — reconcile before retry`,
          );
        }
        await this._finalizeAllocationRefund(op, { gatewayRefundId: null });
        return { success: true, idempotent: true, refundId: intent.gatewayRefundId ?? `existing_refund_${paymentId}`, paymentId };
      }

      if (state.outcome === 'not_refunded') {
        const attempt = await this._executeAllocationRefund(op, intent);
        if ('deferred' in attempt) {
          await new Promise((res) => setTimeout(res, REFUND_DEFER_STEP_MS));
          continue;
        }
        return attempt.result;
      }

      log.warn({ traceId, paymentId, reason: state.reason }, 'Allocation refund gateway state unknown — failing closed');
      throw new ConflictError(
        `Cannot verify refund state for payment ${paymentId} with the gateway (${state.reason}); no refund was issued — reconcile and retry`,
      );
    }

    throw new ConflictError(`Allocation refund for payment ${paymentId} could not be resolved in time; try again shortly`);
  }

  /** T2 arm + external gateway call for one allocation partial refund. */
  private async _executeAllocationRefund(
    op: { paymentId: number; allocationId: number; idempotencyKey: string; gatewayRef: string; transactionId: string; amount: number; amountCents: number; reason?: string; traceId: string; currency: string; seriesId: number | null; paymentAmount: number },
    intent: RefundIntent,
  ): Promise<{ deferred: true } | { result: any }> {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const { paymentAllocationRepository } = await import('../../booking/infrastructure/repositories/payment-allocation.repository.js');

    // T2 — durable arm.
    const arm = await withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(op.paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      if ((locked as any).payment_status === 'refunded') return { kind: 'idempotent' as const };
      if ((locked as any).payment_status !== 'paid') {
        throw new ConflictError(`Payment ${op.paymentId} is not refundable from status '${(locked as any).payment_status}'`);
      }
      // D-1 (B) — re-check immediately before arming (defence in depth).
      this.assertNoUnresolvedRefundOperation((locked as any).gateway_response, { excludeAllocationKey: op.idempotencyKey });
      const cur = (await paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, op.idempotencyKey)) ?? intent;
      // F-1 — a COMPLETED intent must never be re-armed, no matter what the
      // caller's (possibly stale) recovery snapshot says. `cur` is re-read here
      // inside the T2 transaction under the payment row lock, so it is the
      // authoritative durable state. Re-arming it would increment attempts,
      // advance executedAt and submit a SECOND refund to the provider (a partial
      // allocation refund keeps the payment `paid`, so the status guard above
      // does not catch it). Return the existing idempotent result instead.
      if (cur.status === 'completed') {
        return { kind: 'idempotent' as const };
      }
      if (cur.executedAt != null && Date.now() - new Date(cur.executedAt).getTime() < REFUND_RESOLUTION_WINDOW_MS) {
        return { kind: 'deferred' as const };
      }
      const alloc = await paymentAllocationRepository.findByIdForUpdate(op.allocationId, conn);
      if (!alloc) throw new ConflictError(`Allocation ${op.allocationId} not found`);
      const allocationBalance = r2(alloc.grossAmount - alloc.refundedAmount);
      if (op.amountCents > Math.round(allocationBalance * 100)) {
        throw new ConflictError('Refund amount exceeds the allocation refundable balance');
      }
      const totalRefunded = await paymentAllocationRepository.sumRefundedByPayment(op.paymentId, conn);
      const remaining = r2(Number((locked as any).amount || 0) - totalRefunded);
      if (op.amountCents > Math.round(remaining * 100)) {
        throw new ConflictError('Refund amount exceeds the payment remaining refundable balance');
      }
      const armed: RefundIntent = {
        ...cur,
        status: 'confirmed',
        attempts: cur.attempts + 1,
        executedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await paymentRepository.writeAllocationRefundIntent(op.paymentId, (locked as any).gateway_response, op.idempotencyKey, armed, conn);
      return { kind: 'armed' as const };
    });

    if (arm.kind === 'idempotent') {
      return { result: { success: true, idempotent: true, refundId: `existing_refund_${op.paymentId}`, paymentId: op.paymentId } };
    }
    if (arm.kind === 'deferred') return { deferred: true };

    // External gateway call (no transaction held; the arm is durable).
    const result = await paymentGateway.refund({
      transactionId: op.transactionId,
      amount: op.amount,
      reason: op.reason,
    });
    const outcome = classifyRefundOutcome(result);

    if (outcome === 'unknown') {
      // A-1 — preserve the armed intent; never re-issue on an uncertain result.
      log.warn(
        { traceId: op.traceId, paymentId: op.paymentId, gatewayError: result?.errorMessage },
        'Allocation refund outcome unknown — armed intent preserved; no second request',
      );
      throw new ConflictError(
        `Refund for payment ${op.paymentId} has an UNKNOWN provider outcome — the armed intent is preserved; reconcile before retrying`,
      );
    }

    if (outcome === 'failed') {
      // Authoritative rejection (nothing created) — clear the arm.
      await withTransaction(async (conn) => {
        const locked = await paymentRepository.lockById(op.paymentId, conn);
        if (!locked) return;
        const cur = (await paymentRepository.readAllocationRefundIntent((locked as any).gateway_response, op.idempotencyKey)) ?? intent;
        const cleared: RefundIntent = { ...cur, status: 'initiated', executedAt: null, updatedAt: new Date().toISOString() };
        await paymentRepository.writeAllocationRefundIntent(op.paymentId, (locked as any).gateway_response, op.idempotencyKey, cleared, conn);
      });
      throw new ConflictError(`Gateway refund failed for payment ${op.paymentId}: ${result.errorMessage || 'unknown error'} — retry`);
    }

    // B-2 — capture the provider refund identity before finalization.
    await this.persistRefundIdentity(op.paymentId, { allocationKey: op.idempotencyKey }, result.refundId);

    // T3 — finalize atomically with money movement.
    await this._finalizeAllocationRefund(op, { gatewayRefundId: result.refundId || null });
    return { result: { success: true, refundId: result.refundId || null, paymentId: op.paymentId } };
  }

  /**
   * T3 finalize for an allocation partial refund: advance the allocation
   * refunded_amount (bounded by gross), flip the payment to `refunded` ONLY
   * when the full amount has been returned (emitting the canonical
   * payment:refunded then), and mark the intent completed. Intermediate
   * partials keep the payment `paid` and emit nothing (D2-C owns partial
   * accounting).
   */
  private async _finalizeAllocationRefund(
    op: { paymentId: number; allocationId: number; idempotencyKey: string; gatewayRef: string; amount: number; amountCents: number; reason?: string; traceId: string; currency: string; seriesId: number | null; paymentAmount: number },
    info: { gatewayRefundId: string | null },
  ): Promise<void> {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const { paymentAllocationRepository } = await import('../../booking/infrastructure/repositories/payment-allocation.repository.js');

    await withTransaction(async (conn) => {
      const payment = await paymentRepository.lockById(op.paymentId, conn);
      if (!payment) throw new NotFoundError('Payment transaction');

      // H1 — the FINALIZATION decision must use the latest durable intent read
      // in this transaction, under the payment row lock. A stale pre-lock intent
      // must never authorize a second application of the same refund.
      const latest = await paymentRepository.readAllocationRefundIntent(
        (payment as any).gateway_response,
        op.idempotencyKey,
      );
      if (!latest) {
        throw new ConflictError(
          `Cannot finalize allocation refund for payment ${op.paymentId}: the durable refund intent is missing — reconcile before retry`,
        );
      }
      if (latest.status === 'completed') {
        // A concurrent/previous finalization already applied this operation.
        // Do NOT increase the allocation, do NOT emit accounting again.
        log.info(
          { traceId: op.traceId, paymentId: op.paymentId, idempotencyKey: op.idempotencyKey },
          'Allocation refund already finalized — idempotent, no second application',
        );
        return;
      }
      if (latest.status !== 'confirmed' || latest.executedAt == null) {
        // Contradictory durable state (e.g. an arm cleared by a provider
        // refusal) must never be converted into `completed`.
        throw new ConflictError(
          `Cannot finalize allocation refund for payment ${op.paymentId}: refund intent is in state '${latest.status}' — reconcile before retry`,
        );
      }

      // H1-L2 — the durable intent amount is the amount authorized for this
      // operation. Both values are currency-unit numbers; compare them in
      // integer minor units to avoid floating-point drift. A mismatch means the
      // operation cannot be proven to be the one the intent describes.
      const intentAmountCents = Math.round(Number(latest.amount) * 100);
      if (!Number.isFinite(intentAmountCents) || intentAmountCents <= 0 || intentAmountCents !== op.amountCents) {
        throw new ConflictError(
          `Cannot finalize allocation refund for payment ${op.paymentId}: the durable intent amount (${Number.isFinite(intentAmountCents) ? intentAmountCents : 'invalid'}¢) `
          + `does not match the operation amount (${op.amountCents}¢) — reconcile before retry`,
        );
      }

      const allocation = await paymentAllocationRepository.findByIdForUpdate(op.allocationId, conn);
      if (!allocation) throw new ConflictError(`Allocation ${op.allocationId} not found`);

      const newRefunded = Math.min(allocation.grossAmount, r2(allocation.refundedAmount + op.amount));
      // The repository owns the allocation update; the round2 balance and
      // status choice below remain application business rules.
      await paymentStatusRepository.markAllocationRefunded(
        op.allocationId,
        newRefunded,
        newRefunded >= allocation.grossAmount - 0.001 ? 'refunded' : newRefunded > 0 ? 'partially_refunded' : 'allocated',
        conn,
      );

      const totalRefunded = await paymentAllocationRepository.sumRefundedByPayment(op.paymentId, conn);
      const paymentAmount = Number(payment.amount || 0);
      const remaining = r2(paymentAmount - totalRefunded);

      const completed: RefundIntent = {
        ...latest,
        status: 'completed',
        gatewayRefundId: latest.gatewayRefundId ?? info.gatewayRefundId,
        updatedAt: new Date().toISOString(),
      };
      await paymentRepository.writeAllocationRefundIntent(op.paymentId, payment.gateway_response, op.idempotencyKey, completed, conn);

      if (remaining <= 0.01 || (payment.payment_status === 'paid' && remaining <= 0.01)) {
        const upd = await paymentStatusRepository.markRefundedById(op.paymentId, conn);
        // The final status flip is repository-owned and applied once;
        // per-line accounting below covers the whole returned amount.
        void upd; // final status flip (once); never re-emitted for intermediate partials.
      }

      // R5-D2-C — ONE canonical per-refund-line accounting signal per allocation
      // refund operation. The listener reverses exactly this allocation's slice
      // (idempotent per line id). Emitted for EVERY successful refund operation
      // (intermediate partials AND the final one) so reversals never pile onto a
      // series-wide event: the allocation refund path does NOT emit the full
      // series `payment:refunded` (which would double-reverse once all lines are
      // posted). R5-D1's full refund (no allocation context) keeps its own
      // payment:refunded → series-wide reversal, unchanged.
      await eventBusV2.emit('payment:allocation-refunded', {
        paymentId: op.paymentId,
        allocationId: op.allocationId,
        amount: op.amount,
        idempotencyKey: op.idempotencyKey,
        seriesId: op.seriesId,
        referenceType: String(payment.reference_type || 'booking_series'),
        referenceId: Number(payment.reference_id ?? op.seriesId ?? 0) || null,
        currency: op.currency,
        metadata: { paymentMethod: payment.payment_method, userId: payment.user_id },
      }, undefined, conn);
    });
  }

  /**
   * T2 arm + external call + T3 finalize for one refund execution.
   * Returns { deferred: true } when a concurrent caller owns the fresh arm — the
   * caller defers and re-reads until it observes the committed outcome.
   */
  private async _executeCardRefund(
    op: CardRefundOp,
    intent: RefundIntent,
  ): Promise<{ deferred: true } | { result: any }> {
    // ── T2: durable arm — own COMMITTED transaction (survives a crash) ──
    const arm = await withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(op.paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      if ((locked as any).payment_status === 'refunded') return { kind: 'idempotent' as const };
      if ((locked as any).payment_status !== 'paid') {
        throw new ConflictError(`Payment ${op.paymentId} is not refundable from status '${(locked as any).payment_status}'`);
      }
      // D-1 (B) — re-check immediately before arming: no other unresolved
      // refund operation may exist for this original payment.
      this.assertNoUnresolvedRefundOperation((locked as any).gateway_response, { excludeLegacyIntent: true });
      const cur = paymentRepository.readRefundIntent((locked as any).gateway_response) ?? intent;
      if (cur.executedAt != null && Date.now() - new Date(cur.executedAt).getTime() < REFUND_RESOLUTION_WINDOW_MS) {
        // A concurrent caller armed first — we must not double-execute.
        return { kind: 'deferred' as const };
      }
      const armed: RefundIntent = {
        ...cur,
        status: 'confirmed',
        attempts: cur.attempts + 1,
        executedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await paymentStatusRepository.writeRefundIntent(
        op.paymentId,
        paymentRepository.writeGatewayResponse((locked as any).gateway_response, armed),
        conn,
      );
      return { kind: 'armed' as const };
    });

    if (arm.kind === 'idempotent') {
      return { result: { success: true, idempotent: true, refundId: `existing_refund_${op.paymentId}`, paymentId: op.paymentId } };
    }
    if (arm.kind === 'deferred') return { deferred: true };

    // ── External gateway call (no transaction held; the arm is already
    //    committed, so a crash here is recoverable via getRefundState) ──
    const result = await paymentGateway.refund({
      transactionId: op.transactionId,
      amount: op.amount,
      reason: op.reason,
    });
    const outcome = classifyRefundOutcome(result);

    if (outcome === 'unknown') {
      // A-1 — never clear the arm and never re-issue on timeout/5xx/429/
      // malformed/pending/ambiguous outcomes. The committed arm is the only
      // durable protection against a second provider refund.
      log.warn(
        { traceId: op.traceId, paymentId: op.paymentId, gatewayError: result?.errorMessage },
        'Refund outcome unknown — armed intent preserved; no second request',
      );
      throw new ConflictError(
        `Refund for payment ${op.paymentId} has an UNKNOWN provider outcome — the armed intent is preserved; reconcile before retrying`,
      );
    }

    if (outcome === 'failed') {
      // Authoritative rejection that proves no refund was created: clear the arm
      // in its OWN committed update so a retry re-executes immediately.
      await withTransaction(async (conn) => {
        const locked = await paymentRepository.lockById(op.paymentId, conn);
        if (!locked) {
          // Payment vanished between execution and failure handling — nothing to clear.
          return;
        }
        const cur = paymentRepository.readRefundIntent((locked as any).gateway_response) ?? intent;
        const cleared: RefundIntent = {
          ...cur,
          status: 'initiated',
          executedAt: null,
          updatedAt: new Date().toISOString(),
        };
        await paymentStatusRepository.writeRefundIntent(
          op.paymentId,
          paymentRepository.writeGatewayResponse((locked as any).gateway_response, cleared),
          conn,
        );
      });
      log.error({ traceId: op.traceId, paymentId: op.paymentId, gatewayError: result.errorMessage }, 'Gateway refund failed (arm cleared)');
      return { result };
    }

    // B-2 — capture the provider refund identity before finalization.
    await this.persistRefundIdentity(op.paymentId, {}, result.refundId);

    // ── T3: finalize atomically under the row lock ──
    const finalized = await this._finalizeCardRefund(op, intent, {
      refundedCents: op.amountCents,
      isFullyRefunded: true,
      gatewayRefundId: (result as any).refundId || null,
    });
    if (finalized.idempotent) {
      return { result: { success: true, idempotent: true, refundId: `existing_refund_${op.paymentId}`, paymentId: op.paymentId } };
    }
    return { result: { success: true, refundId: (result as any).refundId, paymentId: op.paymentId } };
  }

  /**
   * Finalize a known-successful refund: mark 'refunded' + persist the completed
   * intent + emit the canonical payment:refunded accounting event, atomically
   * under the row lock (affectedRows guard). A crash inside rolls back the
   * status/event, but the T2 arm was already committed — the recovery path
   * gate-keeps any re-call of the gateway.
   */
  private async _finalizeCardRefund(
    op: CardRefundOp,
    intent: RefundIntent,
    state: { refundedCents: number; isFullyRefunded: boolean; gatewayRefundId: string | null },
  ) {
    return withTransaction(async (conn) => {
      const locked = await paymentRepository.lockById(op.paymentId, conn);
      if (!locked) throw new NotFoundError('Payment transaction');
      if ((locked as any).payment_status === 'refunded') {
        // Another path already finalized exactly one accounting reversal.
        return { idempotent: true };
      }
      if ((locked as any).payment_status !== 'paid') {
        throw new ConflictError(`Payment ${op.paymentId} is not refundable from status '${(locked as any).payment_status}'`);
      }
      const cur = paymentRepository.readRefundIntent((locked as any).gateway_response) ?? intent;
      const completed: RefundIntent = {
        ...cur,
        status: 'completed',
        executedAt: cur.executedAt ?? new Date().toISOString(),
        gatewayRefundId: state.gatewayRefundId ?? cur.gatewayRefundId,
        updatedAt: new Date().toISOString(),
      };
      const updated = await paymentStatusRepository.finalizeRefund(
        op.paymentId,
        paymentRepository.writeGatewayResponse((locked as any).gateway_response, completed),
        conn,
      );
      if (updated.affectedRows === 0) {
        // Under the row lock this must not happen; guard anyway so a state
        // change by another path cannot silently pass as a successful refund.
        throw new Error(`Payment ${op.paymentId} refund state lost under lock`);
      }
      await eventBusV2.emit('payment:refunded', {
        paymentId: op.paymentId,
        userId: (locked as any).user_id,
        amount: op.amount,
        reason: op.reason,
        traceId: op.traceId,
        referenceType: (locked as any).reference_type,
        referenceId: (locked as any).order_id || (locked as any).booking_id || (locked as any).reference_id || null,
        metadata: { paymentMethod: (locked as any).payment_method || 'card' },
      }, undefined, conn);

      // NOTE: canonical refund accounting is produced by the Accounting Engine
      // (accounting-event.listener.ts) via payment:refunded.
      // No financial_journal_entries write here.

      return { idempotent: false };
    });
  }

  /**
   * Expire stale payments that exceeded the timeout.
   * Should be called by a scheduled job every ~2 minutes.
   *
   * SAFETY: before marking a payment expired, verify its ACTUAL Paymob status.
   *   - Paymob confirms paid  → recover: mark local row paid and continue the
   *     normal payment:succeeded → booking:paid flow (never cancel a booking
   *     whose payment succeeded but whose webhook was lost/unmatched).
   *   - Paymob confirms failed/expired/cancelled → expire.
   *   - Paymob pending / unknown / unreachable → do NOT expire (leave for the
   *     webhook / sync job to resolve; never race-cancel a possibly-paid booking).
   */
  async expireStalePayments(timeoutMinutes: number = 15, shouldCallGateway?: () => boolean) {
    const payments = await paymentRepository.findPendingPayments(timeoutMinutes);
    if (payments.length === 0) return { expired: 0, recovered: 0 };

    log.info({ count: payments.length, timeoutMinutes }, 'Starting payment expiry');

    let expired = 0;
    let recovered = 0;
    for (const ptx of payments as any[]) {
      try {
        // Round 2.10I/J — re-check immediately before EVERY provider request.
        // Without provider evidence there is no safe local expiry/transition,
        // so the remaining batch is left untouched (never a false expiry).
        if (shouldCallGateway && !shouldCallGateway()) {
          log.info(
            { code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED', expired, recovered, total: payments.length },
            'Automated Paymob outbound disabled — stopping payment expiry batch',
          );
          break;
        }
        // ── Paymob verification BEFORE expiring ──
        // getTransactionStatus is keyed on the stored gateway_reference. For
        // booking_prepare the stored ref is the INTENTION order id — Paymob's
        // order API resolves it to the same paid order (the intention order is
        // the charge order), so a paid card booking is recovered, not expired.
        const remoteStatus = await paymentGateway.getTransactionStatus(ptx.gateway_reference, ptx.order_id);
        const outcome = classifyPaymentOutcome(remoteStatus);

        if (outcome === 'success') {
          log.info({ txnId: ptx.id, gatewayRef: ptx.gateway_reference }, 'Expiry: Paymob confirms PAID — recovering payment');
          await withTransaction(async (conn) => {
            const locked = await paymentRepository.lockById(ptx.id, conn);
            if (!locked) return;
            if (FINAL_STATES.has(locked.payment_status)) return;
            const result = await this._processPaymentOutcome(
              conn, locked, 'paid', ptx.gateway_reference, ptx.trace_id || '', 'expiry',
              remoteStatus.status, remoteStatus.success,
            );
            if (!result.idempotent) recovered++;
          });
          continue;
        }

        // B38-R3-A — expire ONLY on a definitive provider failure. Pending,
        // unknown, timeout, auth and 5xx outcomes must never cancel a payment.
        if (outcome !== 'failed') {
          log.info(
            { txnId: ptx.id, gatewayRef: ptx.gateway_reference, remoteStatus: remoteStatus.status, error: remoteStatus.errorMessage },
            'Expiry: provider outcome not definitive — skipping expiry',
          );
          continue;
        }

        // Paymob definitively confirms the payment is not paid → safe to expire locally.
        // F1-01 — emit the expiry event and count the expiry ONLY when the
        // conditional UPDATE actually transitioned the row. A concurrent paid
        // webhook wins the conditional gate; it must never be followed by an
        // expiry event that cancels the already-confirmed booking.
        let transitioned = false;
        await withTransaction(async (conn) => {
          const affected = await paymentStatusRepository.expireConfirmed(ptx.id, conn);
          // Fail-closed: anything other than a positive affected-row count means
          // we have no proof of the transition, so no event may be emitted.
          if (typeof affected !== 'number' || affected <= 0) {
            log.info(
              { txnId: ptx.id, gatewayRef: ptx.gateway_reference },
              'Expiry: payment already final — no expiry event emitted',
            );
            return;
          }
          const refId = ptx.reference_type === 'booking' && ptx.booking_id
            ? ptx.booking_id
            : ptx.reference_id || ptx.order_id || ptx.booking_id || null;
          await eventBusV2.emit('payment:expired-event', {
            paymentId: ptx.id,
            userId: ptx.user_id,
            referenceType: ptx.reference_type,
            referenceId: refId,
            metadata: {
              userId: ptx.user_id,
              paymentMethod: ptx.payment_method,
            },
          }, undefined, conn);
          transitioned = true;
        });
        if (transitioned) {
          expired++;
          log.info({ txnId: ptx.id, gatewayRef: ptx.gateway_reference, created: ptx.created_at, remoteStatus: remoteStatus.status }, 'Payment expired (Paymob confirmed not paid)');
        }
      } catch (err) {
        log.error({ err, txnId: ptx.id }, 'Failed to expire payment');
      }
    }

    log.info({ expired, recovered, total: payments.length }, 'Payment expiry complete');
    return { expired, recovered, total: payments.length };
  }

  private async chargeV2(userId: number, input: ChargeInput) {
    const traceId = randomUUID();
    const { id: paymentId } = await paymentRepository.create({
      userId,
      bookingId: input.referenceType === 'booking' ? input.referenceId : undefined,
      orderId: input.referenceType === 'order' ? input.referenceId : undefined,
      referenceType: input.referenceType,
      paymentMethod: input.paymentMethod,
      gatewayProvider: 'v2_pipeline',
      gatewayReference: `v2_${Date.now()}`,
      amount: input.amount,
      status: 'pending',
      traceId,
    });

    const command: Command = {
      commandId: `process-payment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      commandType: 'ProcessPayment',
      aggregateType: 'payment',
      aggregateId: String(paymentId),
      payload: { paymentId } satisfies ProcessPaymentPayload,
      correlationId: traceId,
    };

    const result = await commandPipeline.execute(command, {
      validate: async () => {},
      execute: async (cmd, conn) => processPaymentHandler.execute(cmd, conn),
      events: (cmd, res) => processPaymentHandler.events!(cmd, res),
    });

    if (result.status === 'error') {
      throw new Error(`ProcessPayment failed: ${result.message}`);
    }

    return { paymentId, traceId, success: true, status: 'paid' };
  }

  /**
   * Create a Paymob payment intention directly via the gateway.
   * Used by the booking prepare flow which MUST return a clientSecret
   * for the frontend card widget. Bypasses V2 pipeline routing.
   */
  async createGatewayIntention(userId: number, input: ChargeInput) {
    // PHASE 1 defense-in-depth — wallet must never reach a gateway intention.
    if ((input.paymentMethod as string) === 'wallet') {
      throw new ConflictError(
        'Wallet is temporarily unavailable as a payment method. Please use Card or Cash.',
      );
    }
    if (!input.idempotencyKey) {
      // B38-F1-04 — fail closed BEFORE the provider (see chargeByGateway).
      throw new ValidationError(
        'An idempotencyKey is required to create a payment intention. Retries of the same operation must reuse the same key.',
      );
    }
    return this.initiateReservedGatewayOperation(userId, input, 'intention');
  }

  async getTransactions(
    userId: number,
    page: number,
    limit: number,
    filters?: { status?: string; paymentMethod?: string; referenceType?: string },
  ) {
    return paymentRepository.findByUser(userId, page, limit, filters);
  }
}

export const paymentService = new PaymentService();
