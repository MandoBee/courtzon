import type {
  PaymentGateway, PaymentRequest, PaymentResult, RefundRequest, RefundResult, RefundOutcome, RefundState, GatewayConfig,
} from './payment-gateway.types.js';

/**
 * Paymob payment gateway integration.
 *
 * Flow:
 * 1. charge() — creates a payment intention via Paymob's Intention API
 * 2. Returns `clientSecret`, `intentionId`, and `paymentUrl` (Unified Checkout redirect)
 * 3. Paymob sends webhook to /payments/webhook
 * 4. verifyWebhook() — validates HMAC signature
 *
 * Docs: https://docs.paymob.com/
 */
/**
 * PY-01-A — Paymob transaction ids are positive decimal integers. The value is
 * validated BEFORE any network call and is never coerced through Number() while
 * still ambiguous: a bad value must never become NaN/null and be transmitted.
 */
const PAYMOB_TRANSACTION_ID_PATTERN = /^[1-9]\d{0,15}$/;

/**
 * Accept only a trimmed positive decimal integer string that is also a safe JS
 * integer. Rejects empty/whitespace, signs, decimals, exponents, hex, letters,
 * zero, leading zeros and unsafe integers.
 */
function normalisePaymobTransactionId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!PAYMOB_TRANSACTION_ID_PATTERN.test(trimmed)) return null;
  const numeric = Number(trimmed);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) return null;
  return trimmed;
}

/** A-1/B-1 — refund identifiers are opaque provider tokens. */
const PAYMOB_REFUND_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function normalisePaymobRefundId(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const id = String(value).trim();
  return PAYMOB_REFUND_ID_PATTERN.test(id) ? id : null;
}

/**
 * A-1 — classify a 2xx refund payload conservatively.
 *
 * Only an affirmative success marker WITH a valid refund id is `success`.
 * A pending/processing body, a body with an id but no affirmative status, and a
 * contradictory body (failure marker + id) are all `unknown`. A failure marker
 * without any refund id is the only provider-side `failed` (nothing created).
 */
function classifyRefundPayload(data: Record<string, any>, refundId: string | null): RefundOutcome {
  const status = typeof data.status === 'string' ? data.status.toLowerCase() : '';
  const paymentStatus = typeof data.payment_status === 'string' ? data.payment_status.toLowerCase() : '';

  const pending = data.pending === true
    || ['pending', 'processing', 'created', 'intended', 'waiting'].includes(status)
    || ['pending', 'processing'].includes(paymentStatus);

  const failedMarker = data.success === false
    || ['failed', 'declined', 'rejected', 'cancelled', 'canceled', 'voided', 'expired'].includes(status)
    || ['failed', 'declined', 'cancelled', 'expired'].includes(paymentStatus);

  const successMarker = data.success === true
    || ['processed', 'refunded', 'completed', 'success', 'paid', 'captured', 'settled'].includes(status)
    || ['refunded', 'partially_refunded', 'paid'].includes(paymentStatus);

  if (pending) return 'unknown';
  if (failedMarker) return refundId ? 'unknown' : 'failed';
  if (successMarker && refundId) return 'success';
  return 'unknown';
}

export class PaymobGateway implements PaymentGateway {
  readonly provider = 'paymob';
  private config: GatewayConfig;
  private baseUrl: string;
  private cachedToken: string | null = null;
  private tokenExpiresAt: number = 0;

  /** Hard bound on pages scanned when following Paymob's `next` link. 5 pages
   *  × Paymob's default page size (10) = 50 records max — enough to locate the
   *  target transaction in normal merchant volumes, never unbounded. */
  private static readonly MAX_TRANSACTIONS_PAGES = 5;

  private static readonly LIVE_BASE_URL = 'https://accept.paymob.com';
  private static readonly ALLOWED_BASE_URLS = new Set<string>(['https://accept.paymob.com']);
  /** Paymob docs specify regional Unified Checkout hosts. This deployment uses Egypt/EGP. */
  private static readonly CHECKOUT_BASE_URL = 'https://eg.checkout.paymob.com';

  constructor(config: GatewayConfig) {
    this.config = config;
    // Host is intentionally fixed to the known official host unless an explicit override is provided.
    // PAYMOB_SANDBOX is configuration state only and is NOT used to infer credential scope or to switch hosts here.
    const override = typeof config.baseUrl === 'string' && config.baseUrl.trim().length > 0 ? config.baseUrl.trim() : undefined;
    if (override) {
      try {
        const u = new URL(override);
        if (u.protocol !== 'https:' || !PaymobGateway.ALLOWED_BASE_URLS.has(u.origin)) {
          throw new Error(`PaymobGateway: disallowed baseUrl override`);
        }
        this.baseUrl = u.origin;
      } catch {
        throw new Error('PaymobGateway: invalid baseUrl override');
      }
    } else {
      this.baseUrl = PaymobGateway.LIVE_BASE_URL;
    }
  }

  private async getAuthToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedToken && now < this.tokenExpiresAt) return this.cachedToken;

    const res = await fetch(`${this.baseUrl}/api/auth/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: this.config.apiKey }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Paymob auth token request failed (HTTP ${res.status})`);
    }
    const data = await res.json() as any;
    if (!data.token) throw new Error('Paymob auth token not returned');
    this.cachedToken = data.token;
    this.tokenExpiresAt = now + 55 * 60 * 1000;
    return data.token;
  }

  async charge(request: PaymentRequest): Promise<PaymentResult> {
    try {
      // special_reference doubles as Paymob's merchant_order_id — the ONLY
      // correlation key the Accept webhook reliably echoes back. For
      // booking_prepare the referenceId is undefined (the booking does not
      // exist yet), so we embed the idempotencyKey (prepareId UUID) instead —
      // NEVER "undefined" (booking_prepare_undefined_* cannot be re-parsed).
      const refToken = request.referenceId != null && Number.isFinite(Number(request.referenceId))
        ? request.referenceId
        : (request.idempotencyKey ?? 'noref');
      // B38 — when an idempotency key is supplied, the merchant reference must be
      // STABLE across retries. Appending Date.now() made every retry a distinct
      // Paymob order, so provider-side correlation/dedupe was impossible.
      // Callers without a key keep the legacy timestamped reference.
      //
      // B38-R2R — format note: Paymob's documented `special_reference` shape is
      // an opaque merchant order id (project docs example: `order_123_1234567890`);
      // NO numeric length limit is documented in Paymob's material available to
      // this repository, so none is asserted here. Our callers bound the composed
      // value themselves: the only flows that supply a key keep it short enough
      // that `special_reference` stays within the largest reference this
      // integration already transmitted (`booking_prepare_<uuid>_<timestamp>` = 66
      // chars). Do not grow the key bounds without provider confirmation.
      const specialReference = request.idempotencyKey
        ? `${request.referenceType}_${request.idempotencyKey}`
        : `${request.referenceType}_${refToken}_${Date.now()}`;
      const body = {
        amount: Math.round(request.amount * 100),
        currency: request.currency || 'EGP',
        payment_methods: [Number(this.config.merchantId)],
        billing_data: {
          first_name: request.customerName?.split(' ')[0] || 'Customer',
          last_name: request.customerName?.split(' ').slice(1).join(' ') || 'User',
          phone_number: request.customerPhone || '0000000000',
          email: request.customerEmail || 'customer@example.com',
          city: request.customerAddress?.city || 'N/A',
          country: request.customerAddress?.country || 'EG',
          state: request.customerAddress?.state || 'N/A',
          building: request.customerAddress?.building || 'N/A',
          floor: request.customerAddress?.floor || 'N/A',
          apartment: request.customerAddress?.apartment || 'N/A',
          street: request.customerAddress?.street || 'N/A',
        },
        customer: {
          first_name: request.customerName?.split(' ')[0] || 'Customer',
          last_name: request.customerName?.split(' ').slice(1).join(' ') || 'User',
          email: request.customerEmail || 'customer@example.com',
          phone_number: request.customerPhone || '0000000000',
        },
        special_reference: specialReference,
        notification_url: `${process.env.WEBHOOK_BASE_URL || process.env.APP_URL || 'http://localhost:3000'}/payments/webhook`,
        redirection_url: request.returnUrl || `${process.env.APP_URL || 'http://localhost:5173'}/payments/return`,
      };
      const response = await fetch(`${this.baseUrl}/v1/intention/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Token ${this.config.secretKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000),
      });

      if (!response.ok) {
        const httpStatus = response.status;
        // B38-R3-A — only an authoritative validation/business rejection proves
        // that Paymob did not create anything. Authentication, rate limiting,
        // 5xx and every other HTTP error are UNKNOWN, never definitive failure.
        const definitiveRejection = httpStatus === 400 || httpStatus === 422;
        return {
          success: false,
          transactionId: '',
          status: definitiveRejection ? 'failed' : 'pending',
          outcome: definitiveRejection ? 'failed' : 'unknown',
          errorMessage: definitiveRejection
            ? `Paymob intention rejected (HTTP ${httpStatus})`
            : `Paymob intention outcome unknown (HTTP ${httpStatus})`,
        };
      }
      const data = await response.json() as any;

      if (!data.id || !data.client_secret) {
        // HTTP 200 without a usable intention cannot prove that nothing was
        // created — keep the outcome unknown so the reservation stays recoverable.
        return {
          success: false,
          transactionId: '',
          status: 'pending',
          outcome: 'unknown',
          errorMessage: 'Paymob intention response was not usable — outcome unknown',
          rawResponse: data,
        };
      }

      const publicKey = this.config.publicKey || '';
      const intentionId = String(data.id);
      const clientSecret = data.client_secret;
      const paymobOrderId = String(data.intention_order_id || data.order?.id || data.id);

      return {
        success: true,
        transactionId: intentionId,
        gatewayReference: paymobOrderId,
        clientSecret,
        intentionId,
        paymentUrl: `${PaymobGateway.CHECKOUT_BASE_URL}/unifiedcheckout/?publicKey=${publicKey}&clientSecret=${clientSecret}`,
        status: 'pending',
        outcome: 'success',
        rawResponse: data,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Paymob request failed';
      // B38-R3-A — a thrown transport/timeout error proves nothing about whether
      // Paymob created the intention. Never report it as a definitive failure.
      return {
        success: false,
        transactionId: '',
        status: 'pending',
        outcome: 'unknown',
        errorMessage: message,
      };
    }
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    // PY-01-A / A-1 — validate locally BEFORE any network call. A locally
    // rejected request is an authoritative `failed` (nothing was sent).
    const transactionId = normalisePaymobTransactionId(request.transactionId);
    const amount = Number(request.amount);
    const amountCents = Math.round(amount * 100);
    if (!transactionId || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
      return {
        success: false,
        refundId: '',
        status: 'failed',
        outcome: 'failed',
        errorMessage: 'Invalid refund request (transaction id / amount): no refund request was sent',
      };
    }

    const unknown = (message: string, refundId = ''): RefundResult => ({
      success: false,
      refundId,
      status: 'pending',
      outcome: 'unknown',
      errorMessage: message,
    });

    try {
      const tokenRes = await fetch(`${this.baseUrl}/api/auth/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: this.config.apiKey }),
      });
      if (!tokenRes.ok) {
        // Authentication/token failures do not prove no refund was created.
        return unknown(`Paymob refund auth unavailable (HTTP ${tokenRes.status}) — outcome unknown`);
      }
      let tokenData: any;
      try { tokenData = await tokenRes.json(); } catch { return unknown('Paymob refund auth response was malformed — outcome unknown'); }
      const authToken = tokenData?.token;
      if (!authToken) return unknown('Paymob refund auth token missing — outcome unknown');

      const refundRes = await fetch(`${this.baseUrl}/api/acceptance/void_refund/refund`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          auth_token: authToken,
          transaction_id: Number(transactionId),
          amount_cents: amountCents,
        }),
      });

      if (!refundRes.ok) {
        // 400/422 are authoritative request rejections (nothing created).
        // Every other HTTP status is ambiguous (5xx, 429, auth, gateway errors).
        if (refundRes.status === 400 || refundRes.status === 422) {
          return {
            success: false,
            refundId: '',
            status: 'failed',
            outcome: 'failed',
            errorMessage: `Paymob refund rejected (HTTP ${refundRes.status}) — no refund was created`,
          };
        }
        return unknown(`Paymob refund outcome unknown (HTTP ${refundRes.status})`);
      }

      let refundData: any;
      try { refundData = await refundRes.json(); } catch { return unknown('Paymob refund response was malformed — outcome unknown'); }

      const refundId = normalisePaymobRefundId(refundData?.id);
      const outcome = classifyRefundPayload(refundData ?? {}, refundId);

      if (outcome === 'success' && refundId) {
        return { success: true, refundId, status: 'processed', outcome: 'success' };
      }
      if (outcome === 'failed') {
        return {
          success: false,
          refundId: '',
          status: 'failed',
          outcome: 'failed',
          errorMessage: typeof refundData?.message === 'string' ? refundData.message : 'Paymob refund rejected',
        };
      }
      // Pending, ambiguous, contradictory or id-without-status: never finalize.
      return unknown('Paymob refund response is not conclusive — outcome unknown', refundId ?? '');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Paymob refund failed';
      // Timeouts / resets / DNS failures never prove the refund was not created.
      return unknown(`Paymob refund outcome unknown: ${message}`);
    }
  }

  /**
   * Resolve the true refund state of a transaction — used ONLY to recover an
   * uncertain refund attempt (crash after the refund reached Paymob but before
   * our commit). Conservative by construction:
   *   - Reads ONLY well-documented Accept/Paymob fields (`refunded_amount_cents`,
   *     `is_refunded`, `payment_status`); never invents fields or endpoints.
   *   - Any network/parse/matching uncertainty → `{ outcome: 'unknown' }` so the
   *     caller fails closed (no second refund, no false finalize).
   *   - MUST never throw.
   *
   * Lookup strategy (in order, never unbounded):
   *   1. Numeric-id safety guard — synthetic/non-Paymob references cannot be
   *      resolved against Paymob and return 'unknown' immediately (prevents
   *      wasted scan and impossible matches; also closes the gap exposed by
   *      UAT where 637 local DB rows carry non-numeric gateway_reference).
   *   2. Accept transactions filtered by `?order_id=` — the deterministic
   *      Paymob filter (verified in sandbox) that returns only the matching
   *      order's records (original + refund children). One request, small
   *      result. Paymob's order API does NOT expose refund evidence, so it is
   *      NOT used as a lookup path here.
   *   3. Bounded pagination via `next` URL — only when step 2 fails, follow
   *      the Paymob `next` link up to MAX_TRANSACTIONS_PAGES, stopping early
   *      on match or when `next` is null. Never unbounded.
   *   4. No match → 'unknown'.
   */
  async getRefundState(transactionId: string): Promise<RefundState> {
    const FETCH_TIMEOUT_MS = 8000;

    // (1) Paymob order/transaction IDs are numeric. Non-numeric inputs are
    // synthetic/local and CANNOT be mapped to a Paymob record — return
    // 'unknown' immediately to keep the lookup bounded and deterministic.
    if (typeof transactionId !== 'string' || !/^\d+$/.test(transactionId)) {
      return { outcome: 'unknown', reason: 'unsupported paymob reference shape (non-numeric)' };
    }

    try {
      const authToken = await this.getAuthToken();
      if (!authToken) return { outcome: 'unknown', reason: 'Paymob auth failed' };

      // (2) Deterministic filtered lookup: only the target order's records.
      const filteredState = await this._readRefundStateFromOrderFiltered(authToken, transactionId, FETCH_TIMEOUT_MS);
      if (filteredState) return filteredState;

      // (3) Bounded paginated fallback: follow Paymob's `next` link.
      const pagedState = await this._readRefundStateFromPaginated(authToken, transactionId, FETCH_TIMEOUT_MS);
      if (pagedState) return pagedState;

      return { outcome: 'unknown', reason: `Paymob returned no conclusive refund state for transaction ${transactionId}` };
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      return { outcome: 'unknown', reason };
    }
  }

  /** Deterministic filtered lookup: `?order_id={id}` returns ONLY the target
   *  order's records (the original + any refund children). We pick the
   *  ORIGINAL record (is_refund !== true) so a refund child is never mistaken
   *  for the parent. Returns null when no record can be classified. */
  private async _readRefundStateFromOrderFiltered(
    authToken: string,
    transactionId: string,
    timeoutMs: number,
  ): Promise<RefundState | null> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/acceptance/transactions?order_id=${encodeURIComponent(transactionId)}`,
        { headers: { Authorization: `Bearer ${authToken}` }, signal: AbortSignal.timeout(timeoutMs) },
      );
      if (!res.ok) return null;
      const body = await res.json() as any;
      const list: any[] = Array.isArray(body) ? body : (body?.results ?? []);
      return this._classifyOriginalFromList(list, transactionId);
    } catch {
      return null;
    }
  }

  /** Bounded paginated fallback. Follows the Paymob `next` link at most
   *  MAX_TRANSACTIONS_PAGES times. Stops early when a definitive match is
   *  found or when `next` is null. Returns null when the bound is exhausted
   *  or any page fails — the caller reports 'unknown'. */
  private async _readRefundStateFromPaginated(
    authToken: string,
    transactionId: string,
    timeoutMs: number,
  ): Promise<RefundState | null> {
    let nextUrl: string | null = `${this.baseUrl}/api/acceptance/transactions?page=1`;
    for (let page = 1; page <= PaymobGateway.MAX_TRANSACTIONS_PAGES && nextUrl; page++) {
      try {
        const res = await fetch(nextUrl, {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return null;
        const body = await res.json() as any;
        const list: any[] = Array.isArray(body) ? body : (body?.results ?? []);
        const classified = this._classifyOriginalFromList(list, transactionId);
        if (classified) return classified;
        const candidate = typeof body?.next === 'string' && body.next ? body.next : null;
        nextUrl = candidate;
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Pick the ORIGINAL (non-refund) Paymob transaction matching `subject` and
   *  classify it via the existing field reader. A refund child transaction
   *  (`is_refund === true`, `parent_transaction` set) is NEVER selected as the
   *  match target — only the parent charge carries the cumulative refund
   *  evidence used by the recovery branch.
   *
   *  PY-01-B — when more than one DISTINCT original transaction matches, the
   *  evidence is ambiguous: return `unknown` instead of picking an arbitrary
   *  record. */
  private _classifyOriginalFromList(list: any[], subject: string): RefundState | null {
    const originals = list.filter((t) => {
      if (!t || typeof t !== 'object') return false;
      if (t.is_refund === true) return false; // never match a refund child
      return String(t.id) === subject || String(t?.order?.id) === subject;
    });
    if (originals.length === 0) return null;
    const distinctIds = new Set(originals.map((t) => String(t.id)));
    if (distinctIds.size > 1) {
      return { outcome: 'unknown', reason: `multiple original transactions matched ${subject}` };
    }
    return this._readRefundFields(originals[0]);
  }

  /**
   * Interpret a Paymob order/transaction object for refund evidence.
   *
   * PY-01-B — conservative by construction: a refund is only reported when the
   * provider exposes a consistent refund amount, and "no refund" is only
   * reported from an explicit zero refund amount on the matching ORIGINAL
   * transaction. Success/paid markers alone are NOT proof that no refund
   * happened, so they now yield `unknown` (which the refund service treats as
   * "never execute, never finalize").
   */
  private _readRefundFields(data: Record<string, any>): RefundState | null {
    const rawCents = data.refunded_amount_cents;
    let refundedCents: number = Number.NaN;
    if (typeof rawCents === 'number' && Number.isInteger(rawCents) && rawCents >= 0) {
      refundedCents = rawCents;
    } else if (typeof rawCents === 'string' && /^\d+$/.test(rawCents)) {
      refundedCents = Number(rawCents);
    } else if (rawCents !== undefined && rawCents !== null) {
      // Present but malformed (negative, fractional, non-numeric, object, ...).
      return { outcome: 'unknown', reason: 'malformed refunded_amount_cents' };
    }

    const paymentStatus = typeof data.payment_status === 'string' ? data.payment_status.toLowerCase() : '';
    const isRefunded = data.is_refunded === true;
    const refundFlag = isRefunded || paymentStatus === 'refunded' || paymentStatus === 'fully_refunded' || paymentStatus === 'partially_refunded';

    const capturedCents = Number(data.amount_cents);
    const capturedValid = Number.isInteger(capturedCents) && capturedCents > 0;

    // A refund larger than the captured amount is contradictory evidence.
    if (!Number.isNaN(refundedCents) && capturedValid && refundedCents > capturedCents) {
      return { outcome: 'unknown', reason: 'refunded amount exceeds the captured amount' };
    }

    if (refundFlag) {
      if (Number.isNaN(refundedCents) || refundedCents <= 0) {
        // A refund flag without a usable amount cannot prove how much moved.
        return { outcome: 'unknown', reason: 'refund flag present without a valid refunded amount' };
      }
      // `isFullyRefunded` keeps the historical formula (unused by financial
      // decisions); the OUTCOME is what the recovery logic consumes.
      return { outcome: 'refunded', refundedCents, isFullyRefunded: refundedCents > 0 };
    }

    if (Number.isNaN(refundedCents)) {
      // No refund amount AND no refund flag: absence of evidence is not evidence
      // of absence. Paid/success markers do not rule out a refund.
      return { outcome: 'unknown', reason: 'no refund amount or refund flag in the provider record' };
    }

    if (refundedCents > 0) {
      return {
        outcome: 'refunded',
        refundedCents,
        isFullyRefunded: capturedValid && refundedCents >= capturedCents,
      };
    }
    // Explicit, valid zero refund amount on the matched original transaction.
    return { outcome: 'not_refunded', refundedCents: 0 };
  }

  async verifyWebhook(payload: unknown, signature: string): Promise<boolean> {
    if (!this.config.hmacSecret) {
      console.error('HMAC verification: no hmacSecret configured');
      return false;
    }
    const crypto = await import('node:crypto');
    // Constant-time comparison for equal-length hex digests. Non-hex or
    // wrong-length signatures are rejected before timingSafeEqual (B5).
    const safeEqualHex = (computed: string, received: string): boolean => {
      if (computed.length !== received.length || !/^[0-9a-f]+$/.test(received)) return false;
      try {
        return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(received, 'hex'));
      } catch {
        return false;
      }
    };

    const data = payload as Record<string, unknown>;

    // Intention API webhook (POST callback): HMAC computed on exactly 20
    // field VALUES from obj, concatenated in official Paymob order, no
    // separators, no keys.  HMAC-SHA512 with the HMAC secret.
    //
    // Spec: https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback
    if (data.obj) {
      const obj = data.obj as Record<string, any>;
      const order = (obj.order ?? {}) as Record<string, any>;
      const sourceData = (obj.source_data ?? {}) as Record<string, any>;

      const concatStr = [
        obj.amount_cents,
        obj.created_at,
        obj.currency,
        obj.error_occured,
        obj.has_parent_transaction,
        obj.id,
        obj.integration_id,
        obj.is_3d_secure,
        obj.is_auth,
        obj.is_capture,
        obj.is_refunded,
        obj.is_standalone_payment,
        obj.is_voided,
        order.id,
        obj.owner,
        obj.pending,
        sourceData.pan,
        sourceData.sub_type,
        sourceData.type,
        obj.success,
      ].map(v => v ?? '').join('');

      const computed = crypto
        .createHmac('sha512', this.config.hmacSecret)
        .update(concatStr)
        .digest('hex');
      // Fail closed on a non-string signature (null/undefined/number): never
      // throw from the verifier — the webhook must be rejected, not 500.
      const expected = typeof signature === 'string' ? signature : '';
      const match = safeEqualHex(computed, expected);
      if (!match) {
        // Never log HMAC material (computed or supplied). Length + failure
        // reason are sufficient for diagnostics.
        console.error('Intention API HMAC mismatch', {
          concatStrLength: concatStr.length,
        });
      }
      return match;
    }

    // Accept API webhook: HMAC computed on concatenated field values
    const concatStr = [
      data.amount_cents, data.created_at, data.currency, data.error_occured,
      data.has_parent_transaction, data.id, data.integration_id, data.is_3d_secure,
      data.is_auth, data.is_capture, data.is_refunded, data.is_standalone_payment,
      data.is_voided,
      (data.order as Record<string, unknown>)?.id,
      (data.order as Record<string, unknown>)?.created_at,
      (data.order as Record<string, unknown>)?.merchant_order_id,
      data.owner, data.pending, data.refunded_amount_cents,
      (data.source_data as Record<string, unknown>)?.pan,
      (data.source_data as Record<string, unknown>)?.sub_type,
      (data.source_data as Record<string, unknown>)?.type,
      data.success,
    ].map(v => v ?? '').join('');

    const computed = crypto
      .createHmac('sha512', this.config.hmacSecret)
      .update(concatStr)
      .digest('hex');
    const expected = typeof signature === 'string' ? signature : '';
    const match = safeEqualHex(computed, expected);
    if (!match) {
      // Never log HMAC material (computed or supplied).
      console.error('Accept API HMAC mismatch', {
        concatStrLength: concatStr.length,
      });
    }
    return match;
  }

  async getTransactionStatus(gatewayReference: string, orderId?: number): Promise<PaymentResult> {
    const maxAttempts = 2;
    const FETCH_TIMEOUT_MS = 8000;
    let lastError: unknown;

    // B38-R3-A — a provider lookup needs a real reference. Never call the order
    // API with null/empty/whitespace, and never fall back to an unrelated
    // transaction. Without a reference the outcome is explicitly unresolvable.
    const reference = typeof gatewayReference === 'string' ? gatewayReference.trim() : '';
    if (!reference) {
      return {
        success: false,
        transactionId: '',
        status: 'pending',
        outcome: 'unknown',
        errorMessage: 'Missing gateway reference — provider outcome cannot be resolved',
      };
    }
    const normalizedOrderId = orderId != null && Number.isFinite(Number(orderId)) && Number(orderId) > 0
      ? Number(orderId)
      : null;

    const unknown = (message: string, rawResponse?: unknown): PaymentResult => ({
      success: false,
      transactionId: '',
      gatewayReference: reference,
      status: 'pending',
      outcome: 'unknown',
      errorMessage: message,
      rawResponse,
    });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        // ── Auth token (cached, 8s timeout) ──
        const authToken = await this.getAuthToken();
        if (!authToken) {
          // Authentication/token availability never proves a payment outcome.
          return unknown('Paymob auth unavailable — provider outcome unknown');
        }

        // ── PRIMARY: Order API (8s timeout) ──
        const orderRes = await fetch(
          `${this.baseUrl}/api/ecommerce/orders/${encodeURIComponent(reference)}`,
          { headers: { Authorization: `Bearer ${authToken}` }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
        );
        const orderText = await orderRes.text();
        let orderData: any;
        try { orderData = JSON.parse(orderText); } catch { orderData = {}; }

        if (orderRes.ok && orderData) {
          const orderStatus = (orderData.status || '').toLowerCase();
          const orderPaymentStatus = (orderData.payment_status || '').toLowerCase();
          const isPaid = orderData.paid === true || orderStatus === 'paid' || orderPaymentStatus === 'paid';
          const isFailed = orderStatus === 'failed' || orderStatus === 'cancelled' || orderStatus === 'expired' || orderPaymentStatus === 'failed';

          if (isPaid) {
            return {
              success: true,
              transactionId: String(orderData.id || ''),
              gatewayReference: reference,
              status: 'paid',
              outcome: 'success',
              rawResponse: orderData,
            };
          }
          if (isFailed) {
            return {
              success: false,
              transactionId: String(orderData.id || ''),
              gatewayReference: reference,
              status: 'failed',
              outcome: 'failed',
              rawResponse: orderData,
            };
          }
          // 200 but not final yet: a definitive "pending", not a failure.
          return unknown('Paymob order is not in a final state', orderData);
        }

        // ── FALLBACK: Transaction API, ONLY with a valid order id and only when
        // the order id is the reason the lookup missed (400/404). Provider
        // unavailability (5xx), auth (401/403) or rate limiting (429) is unknown.
        if (normalizedOrderId == null) {
          return unknown(`Paymob order lookup inconclusive (HTTP ${orderRes.status}) — no order id to correlate`);
        }
        if (orderRes.status !== 400 && orderRes.status !== 404) {
          return unknown(`Paymob order lookup inconclusive (HTTP ${orderRes.status})`);
        }

        const txnRes = await fetch(
          `${this.baseUrl}/api/acceptance/transactions`,
          { headers: { Authorization: `Bearer ${authToken}` }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
        );
        if (!txnRes.ok) {
          return unknown(`Paymob transaction lookup inconclusive (HTTP ${txnRes.status})`);
        }
        const txnBody = await txnRes.json() as any;
        const txnList: any[] = txnBody?.results ?? (Array.isArray(txnBody) ? txnBody : []);

        const merchantRef = `${reference.includes('booking') ? 'booking' : 'order'}_${normalizedOrderId}`;
        const correlatedTxns = txnList.filter((txn) => {
          const merchantOrderId = txn?.order?.merchant_order_id;
          return typeof merchantOrderId === 'string'
            && (merchantOrderId === merchantRef || merchantOrderId.startsWith(`${merchantRef}_`));
        });

        if (correlatedTxns.length === 0) {
          // No correlation: never attribute an unrelated transaction.
          return unknown('No correlated Paymob transaction found', orderData);
        }

        // B38-R3-C — never take the first correlated transaction blindly. A retry
        // may leave several attempts under the same merchant reference; a paid
        // attempt wins, then pending, then a definitive failure.
        const paidTxn = correlatedTxns.find((txn) => txn.success === true);
        if (paidTxn) {
          return {
            success: true,
            transactionId: String(paidTxn.id || ''),
            gatewayReference: reference,
            status: 'paid',
            outcome: 'success',
            rawResponse: paidTxn,
          };
        }
        const pendingTxn = correlatedTxns.find((txn) => txn.pending === true);
        if (pendingTxn) {
          return unknown('Paymob transaction is still pending', pendingTxn);
        }
        const failedTxn = correlatedTxns[0];
        return {
          success: false,
          transactionId: String(failedTxn.id || ''),
          gatewayReference: reference,
          status: 'failed',
          outcome: 'failed',
          rawResponse: failedTxn,
        };
      } catch (err: unknown) {
        lastError = err;

        // Fast backoff: 100ms, 300ms
        if (attempt < maxAttempts) {
          const delayMs = 100 * Math.pow(2, attempt - 1);
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }

    const message = lastError instanceof Error ? lastError.message : String(lastError);
    // B38-R3-A — transport/timeout errors are unknown, never definitive failure.
    return unknown(`Paymob status lookup failed — outcome unknown: ${message}`);
  }
}
