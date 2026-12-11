export interface PaymentRequest {
  amount: number;
  currency: string;
  referenceId: number;
  // R5-B — 'booking_series' is a SINGLE gateway transaction for a whole recurring
  // series. It deliberately carries no per-occurrence meaning at the gateway: the
  // gateway sees exactly one amount (the authoritative series total), never one
  // call per occurrence. `referenceId` is the booking_series.id (see Part 4).
  referenceType: 'booking' | 'booking_series' | 'booking_prepare' | 'order' | 'subscription' | 'wallet_topup' | 'academy' | 'tournament';
  customerEmail?: string;
  customerPhone?: string;
  customerName?: string;
  customerAddress?: Record<string, any>;
  description?: string;
  returnUrl?: string;
  metadata?: Record<string, string>;
  /** Correlation token persisted on the local payment row (e.g. booking_prepare
   *  prepareId UUID). Used to build a parseable Paymob `special_reference` so the
   *  webhook can re-correlate even when the Accept order id differs from the
   *  intention order id. */
  idempotencyKey?: string;
}

/**
 * B38-R3-A — explicit provider-outcome classification.
 *
 *  - 'success' : the provider explicitly confirms the action.
 *  - 'failed'  : the provider explicitly and authoritatively rejected the action
 *                in a way that proves nothing was created (e.g. validation
 *                rejection). ONLY this outcome may enter the definitive
 *                failure path.
 *  - 'unknown' : the outcome cannot be proven (timeout, network error, HTTP
 *                5xx, rate limiting, auth/token failure, malformed response,
 *                provider-confirmed pending). It MUST remain recoverable and
 *                must never be persisted as terminal `failed`.
 */
export type PaymentOutcome = 'success' | 'failed' | 'unknown';

export interface PaymentResult {
  success: boolean;
  transactionId: string;
  gatewayReference?: string;
  paymentUrl?: string;
  clientSecret?: string;
  intentionId?: string;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  /**
   * B38-R3-A — optional for backward compatibility with pre-existing
   * implementations/tests. Consumers MUST classify conservatively: a missing
   * outcome is never treated as a definitive failure.
   */
  outcome?: PaymentOutcome;
  errorMessage?: string;
  rawResponse?: unknown;
}

export interface RefundRequest {
  transactionId: string;
  amount: number;
  reason?: string;
}

/**
 * A-1 — explicit refund outcome classification (mirrors `PaymentOutcome`).
 *
 *  - 'success' : the provider explicitly confirms the refund.
 *  - 'failed'  : the provider authoritatively rejected the request in a way that
 *                proves NO refund was created (validation/business rejection,
 *                auth input error). ONLY this outcome may clear a refund arm.
 *  - 'unknown' : the outcome cannot be proven (timeout, transport error, 5xx,
 *                429, malformed body, pending/ambiguous provider response,
 *                an ID without an affirmative status). The refund arm MUST be
 *                preserved; recovery decides.
 */
export type RefundOutcome = 'success' | 'failed' | 'unknown';

export interface RefundResult {
  success: boolean;
  refundId: string;
  status: 'pending' | 'processed' | 'failed';
  /**
   * A-1 — optional for backward compatibility with existing producers
   * (e.g. MockGateway). Consumers MUST classify conservatively: a missing
   * outcome is never treated as a definitive failure.
   */
  outcome?: RefundOutcome;
  errorMessage?: string;
}

/**
 * Gateway-side refund state, used to resolve an uncertain refund attempt
 * (crash between gateway success and local commit). The refund flow FAILS
 * CLOSED unless a provider returns a conclusive outcome:
 *  - 'refunded'      → the gateway confirms money moved (amount in minor units).
 *  - 'not_refunded'  → the gateway has no record of a refund — safe to re-execute.
 *  - 'unknown'       → provider unreachable / inconclusive — never execute nor
 *                      finalize; surface a retryable, reconcilable error.
 */
export type RefundState =
  | { outcome: 'refunded'; refundedCents: number; isFullyRefunded: boolean }
  | { outcome: 'not_refunded'; refundedCents: number }
  | { outcome: 'unknown'; reason: string };

export interface GatewayConfig {
  provider: 'mock' | 'paymob' | 'fawry';
  apiKey?: string;
  secretKey?: string;
  publicKey?: string;
  merchantId?: string;
  hmacSecret?: string;
  /** True when explicitly configured for sandbox/test mode. Never treated as proof of credential scope. */
  sandbox: boolean;
  /** Optional explicit base URL override. Must remain unset unless explicitly configured and authorized. */
  baseUrl?: string;
}

export interface PaymentGateway {
  readonly provider: string;
  charge(request: PaymentRequest): Promise<PaymentResult>;
  refund(request: RefundRequest): Promise<RefundResult>;
  /** Query the gateway for the true refund state of a transaction. MUST never throw — return 'unknown' on any failure. */
  getRefundState(transactionId: string): Promise<RefundState>;
  verifyWebhook(payload: unknown, signature: string): Promise<boolean>;
  getTransactionStatus(gatewayReference: string, orderId?: number): Promise<PaymentResult>;
}
