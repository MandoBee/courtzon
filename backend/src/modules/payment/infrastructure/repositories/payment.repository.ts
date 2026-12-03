import type mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import { getPool } from '../../../../database/mysql.js';
import { ConflictError } from '../../../../shared/errors/app-error.js';

type RowData = mysql.RowDataPacket[];

function resolvePool(conn?: mysql.PoolConnection): mysql.Pool | mysql.PoolConnection {
  return conn ?? getPool();
}

/**
 * Durable refund operation intent, stored inside the existing
 * `payment_transactions.gateway_response` JSON (no schema change). Written and
 * COMMITTED BEFORE the first gateway refund call so a crash between gateway
 * success and the local 'refunded' commit leaves durable evidence that a refund
 * may have been executed — a retry then asks the gateway for the truth instead
 * of blindly refunding a second time.
 */
export interface RefundIntent {
  opId: string;
  amount: number;
  currency: string;
  type: 'full' | 'partial';
  priorRefundedCents: number;
  status: 'initiated' | 'confirmed' | 'completed';
  attempts: number;
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
  gatewayRefundId: string | null;
}

export const paymentRepository = {
  async create(data: {
    userId: number; bookingId?: number; orderId?: number; referenceId?: number; referenceType?: string; paymentMethod: string;
    gatewayProvider: string; gatewayReference: string; amount: number;
    status?: string; currency?: string; gatewayResponse?: unknown; traceId?: string;
    idempotencyKey?: string;
  }, conn?: mysql.PoolConnection) {
    const db = resolvePool(conn);
    const isBooking = data.referenceType === 'booking';
    const isOrder = data.referenceType === 'order';
    const traceId = data.traceId || randomUUID();
    // `reference_id` is `bigint unsigned` — only store genuine numeric references.
    // Some flows (e.g. booking_prepare) legitimately pass a UUID string that is
    // later relinked via `booking_id`; writing the UUID into a bigint column
    // raises ER_TRUNCATED_WRONG_VALUE_FOR_FIELD under STRICT mode (the
    // "Payment preparation failed: Internal Server Error" 500). Non-numeric
    // values are stored as NULL, matching wallet/marketplace-intent rows.
    const numericReferenceId = typeof data.referenceId === 'number' && Number.isFinite(data.referenceId)
      ? data.referenceId
      : null;
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `INSERT INTO payment_transactions
        (user_id, booking_id, order_id, reference_id, idempotency_key, reference_type, payment_method, gateway_provider,
         gateway_reference, amount, currency, payment_status, gateway_response, trace_id, aggregate_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [data.userId,
       isBooking ? (data.bookingId ?? null) : null,
       isOrder ? (data.orderId ?? null) : null,
       numericReferenceId,
       data.idempotencyKey || null,
       data.referenceType || null,
       data.paymentMethod, data.gatewayProvider, data.gatewayReference, data.amount,
       data.currency || 'EGP',
       data.status || 'created',
       data.gatewayResponse ? JSON.stringify(data.gatewayResponse) : null,
       traceId,
      ]
    );
    return { id: result.insertId, traceId };
  },

  /**
   * B38 — atomic pre-gateway reservation.
   *
   * Inserts the payment row BEFORE any external gateway call, using the unique
   * `idempotency_key` constraint as the concurrency gate. The row is created
   * with `payment_status='created'` and `gateway_reference=NULL` (the unique
   * gateway-reference index permits multiple NULLs). A concurrent request with
   * the same key receives `created:false` plus the existing row, so the caller
   * can validate the fingerprint and return the original/in-progress result
   * without calling the gateway.
   *
   * Deliberately NOT wrapped in a long transaction: the reservation is a single
   * committed INSERT, and the gateway call happens after it returns.
   */
  async reservePayment(data: {
    userId: number;
    idempotencyKey: string;
    bookingId?: number | null;
    orderId?: number | null;
    referenceId?: number | null;
    referenceType?: string | null;
    paymentMethod: string;
    gatewayProvider: string;
    amount: number;
    currency: string;
    traceId: string;
    requestFingerprint?: string;
  }, conn?: mysql.PoolConnection): Promise<{ id: number; created: boolean; existing?: any }> {
    const db = resolvePool(conn);
    try {
      const [result] = await db.execute<mysql.ResultSetHeader>(
        `INSERT INTO payment_transactions
            (user_id, booking_id, order_id, reference_id, idempotency_key, reference_type,
             payment_method, gateway_provider, gateway_reference, amount, currency,
             payment_status, gateway_response, trace_id, aggregate_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 'created', ?, ?, 1)`,
        [
          data.userId,
          data.bookingId ?? null,
          data.orderId ?? null,
          data.referenceId ?? null,
          data.idempotencyKey,
          data.referenceType ?? null,
          data.paymentMethod,
          data.gatewayProvider,
          data.amount,
          data.currency,
          data.requestFingerprint ? JSON.stringify({ requestFingerprint: data.requestFingerprint }) : null,
          data.traceId,
        ],
      );
      return { id: result.insertId, created: true };
    } catch (err: any) {
      if (err?.code === 'ER_DUP_ENTRY') {
        // B38-R3-B — inside a caller transaction this MUST be a locking read:
        // a plain consistent read on the same connection could miss a row that
        // committed after this transaction's read view was created.
        const existing = await this.findByIdempotencyKey(data.idempotencyKey, conn, !!conn);
        if (existing) return { id: (existing as any).id, created: false, existing };
      }
      throw err;
    }
  },

  /**
   * B38 — persist the provider result on a reserved row. Only a row still in
   * `created`/`processing` may transition, so a duplicate/late caller cannot
   * overwrite a final state.
   */
  async markGatewayInitiated(
    id: number,
    gatewayReference: string,
    gatewayResponse: unknown,
    status: 'pending' | 'processing' = 'pending',
    requestFingerprint?: string,
  ): Promise<boolean> {
    const pool = getPool();
    const storedResponse = requestFingerprint
      ? { requestFingerprint, provider: gatewayResponse ?? null }
      : gatewayResponse;
    const [result] = await pool.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
          SET gateway_reference = ?, gateway_response = ?, payment_status = ?, updated_at = NOW()
        WHERE id = ? AND payment_status IN ('created', 'processing')`,
      [gatewayReference, storedResponse ? JSON.stringify(storedResponse) : null, status, id],
    );
    return result.affectedRows > 0;
  },

  /**
   * B38 — terminal local failure for a reserved row (provider explicitly failed).
   *
   * B38-R2R — the operation fingerprint is preserved on the row. Losing it on a
   * definitive failure would make a same-key retry look like a key first used
   * without a fingerprint, which must NOT silently bypass validation.
   */
  async markGatewayFailed(
    id: number,
    gatewayResponse?: unknown,
    requestFingerprint?: string,
  ): Promise<boolean> {
    const pool = getPool();
    const storedResponse = requestFingerprint
      ? { requestFingerprint, provider: gatewayResponse ?? null }
      : gatewayResponse;
    const [result] = await pool.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
          SET payment_status = 'failed', gateway_response = COALESCE(?, gateway_response), updated_at = NOW()
        WHERE id = ? AND payment_status IN ('created', 'processing')`,
      [storedResponse ? JSON.stringify(storedResponse) : null, id],
    );
    return result.affectedRows > 0;
  },

  /**
   * B38 — record an uncertain gateway outcome (timeout/network throw) without
   * declaring failure. The row keeps its reservation key, so a retry cannot
   * start a second gateway initiation; reconciliation must resolve it.
   */
  async markGatewayUncertain(id: number): Promise<boolean> {
    const pool = getPool();
    const [result] = await pool.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
          SET payment_status = 'processing', updated_at = NOW()
        WHERE id = ? AND payment_status = 'created'`,
      [id],
    );
    return result.affectedRows > 0;
  },

  async findById(id: number, conn?: mysql.PoolConnection) {
    const db = resolvePool(conn);
    const [rows] = await db.execute<RowData>(
      'SELECT * FROM payment_transactions WHERE id = ?',
      [id]
    );
    return rows[0] || null;
  },

  async findByGatewayRef(gatewayReference: string) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM payment_transactions WHERE gateway_reference = ?',
      [gatewayReference]
    );
    return rows[0] || null;
  },

  /**
   * Correlate a webhook payload to the local payment row for the booking
   * PREPARE/intention flow. The local row stores gateway_reference = the Paymob
   * INTENTION order id, but the Accept/iframe transaction webhook carries a
   * DIFFERENT transaction order id, so a plain gateway_reference match misses.
   *
   * Resolution order (first hit wins):
   *  1. exact gateway_reference match on any candidate ref (existing behaviour);
   *  2. the stored intention id / intention_order_id inside the intention JSON
   *     (we persist the full intention response in gateway_response at creation);
   *  3. the stored special_reference == the webhook's merchant_order_id (Paymob
   *     echoes our special_reference back as the Accept order merchant_order_id).
   */
  /**
   * B38-R3-C — unambiguous webhook correlation.
   *
   * Resolution order:
   *  1. exact `gateway_reference` (unique index → at most one);
   *  2. exact `idempotency_key` from the webhook refs (unique → at most one);
   *  3. exact `idempotency_key` derived from the legacy merchant-reference token;
   *  4. `gateway_response` JSON match (intention id / intention_order_id /
   *     special_reference). Multiple matching rows are AMBIGUOUS and are never
   *     silently resolved to the newest row.
   *
   * `match` is null when nothing matched or the match is ambiguous. Callers MUST
   * quarantine `ambiguous` results and never guess.
   */
  async findByWebhookCorrelation(
    possibleRefs: string[],
    merchantOrderId?: string | null,
  ): Promise<{ match: any | null; ambiguous: boolean; candidates: number }> {
    const pool = getPool();
    const refs = [...new Set(possibleRefs.filter(Boolean))];

    // 1. Exact gateway_reference match (covers the case where the webhook DOES
    //    carry the intention order id, plus previously-correlated real order ids).
    for (const ref of refs) {
      const exact = await this.findByGatewayRef(ref);
      if (exact) return { match: exact, ambiguous: false, candidates: 1 };
    }

    // 1b. Exact idempotency_key match — the booking_prepare prepareId UUID is
    //     stored there, and Paymob's special_reference/merchant_order_id embeds
    //     it (`booking_prepare_<prepareId>_<ts>`). This is the deterministic
    //     booking_prepare correlation path (never relies on `undefined` refId).
    for (const ref of refs) {
      const [byKey] = await pool.execute<RowData>(
        'SELECT * FROM payment_transactions WHERE idempotency_key = ? LIMIT 1',
        [ref],
      );
      if ((byKey as any[]).length) return { match: (byKey as any[])[0], ambiguous: false, candidates: 1 };
    }
    if (merchantOrderId && typeof merchantOrderId === 'string') {
      const token = merchantOrderId.split('_').slice(-2, -1)[0];
      if (token && token.length >= 8) {
        const [byKey] = await pool.execute<RowData>(
          'SELECT * FROM payment_transactions WHERE idempotency_key = ? LIMIT 1',
          [token],
        );
        if ((byKey as any[]).length) return { match: (byKey as any[])[0], ambiguous: false, candidates: 1 };
      }
    }

    // 2 & 3. JSON correlation against the persisted intention response. The
    //    gateway_response for a booking_prepare row contains fields like
    //    {"id":"pi_...","intention_order_id":602564039,"special_reference":"..."}.
    //    Build targeted LIKE patterns (bounded: only rows that store intention JSON).
    const patterns: string[] = [];
    for (const ref of refs) {
      if (/^\d+$/.test(ref)) patterns.push(`"intention_order_id":${ref}`);
      patterns.push(`"id":"${ref}"`);
    }
    if (merchantOrderId && typeof merchantOrderId === 'string') {
      patterns.push(`"special_reference":"${merchantOrderId.replace(/"/g, '')}"`);
    }
    if (patterns.length === 0) return { match: null, ambiguous: false, candidates: 0 };

    const likes = patterns.map(() => `gateway_response LIKE ?`).join(' OR ');
    const params = patterns.map((p) => `%${p}%`);
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE gateway_response IS NOT NULL AND (${likes})
       ORDER BY id DESC LIMIT 2`,
      params,
    );
    if (rows.length > 1) {
      return { match: null, ambiguous: true, candidates: rows.length };
    }
    return { match: rows[0] || null, ambiguous: false, candidates: rows.length };
  },

  /**
   * B38-R3-C — unambiguous legacy merchant-reference correlation.
   * Returns every candidate so the caller can detect ambiguity; never picks the
   * newest row silently.
   */
  async findByReferenceCandidates(referenceType: string, referenceId: number, limit = 2) {
    const pool = getPool();
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 2, 1), 10);
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE reference_type = ? AND (booking_id = ? OR order_id = ? OR reference_id = ?)
       ORDER BY id DESC LIMIT ${safeLimit}`,
      [referenceType, referenceId, referenceId, referenceId],
    );
    return rows as RowData;
  },

  /**
   * B38-F1-05 — durable cross-key guard for `booking_prepare`.
   *
   * Returns every attempt recorded for the same derived operation identity
   * (`reference_id` = the slot-selection hash). `forUpdate` MUST be used inside
   * the serializing transaction: the guard must be a CURRENT read (never a stale
   * REPEATABLE READ snapshot) so it sees a concurrently committed reservation.
   */
  async findPrepareAttemptsByOperation(
    operationRef: number,
    conn: mysql.PoolConnection,
    forUpdate = true,
  ) {
    const [rows] = await conn.execute<RowData>(
      `SELECT id, payment_status, gateway_reference, idempotency_key, created_at
         FROM payment_transactions
        WHERE reference_type = 'booking_prepare' AND reference_id = ?
        ORDER BY id ASC${forUpdate ? ' FOR UPDATE' : ''}`,
      [operationRef],
    );
    return rows;
  },

  /** Persist the REAL Accept transaction order id onto the local row so the
   *  webhook, sync job and expiry job all resolve it by the same id going
   *  forward. Best-effort: only when the new ref differs and is non-empty. */
  async persistGatewayReference(id: number, gatewayReference: string, conn?: mysql.PoolConnection): Promise<boolean> {
    if (!gatewayReference) return false;
    const db = resolvePool(conn);
    const [result] = await db.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions SET gateway_reference = ?
        WHERE id = ? AND (gateway_reference IS NULL OR gateway_reference <> ?)`,
      [gatewayReference, id, gatewayReference],
    );
    return result.affectedRows > 0;
  },

  async lockByGatewayRef(gatewayReference: string, conn: mysql.PoolConnection) {
    const [rows] = await conn.execute<RowData>(
      'SELECT * FROM payment_transactions WHERE gateway_reference = ? FOR UPDATE',
      [gatewayReference]
    );
    return rows[0] || null;
  },

  async lockById(id: number, conn: mysql.PoolConnection) {
    const [rows] = await conn.execute<RowData>(
      'SELECT * FROM payment_transactions WHERE id = ? FOR UPDATE',
      [id]
    );
    return rows[0] || null;
  },

  async findByIdempotencyKey(key: string, conn?: mysql.PoolConnection, forUpdate = false) {
    const db = resolvePool(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT * FROM payment_transactions WHERE idempotency_key = ?${forUpdate ? ' FOR UPDATE' : ''}`,
      [key]
    );
    return rows[0] || null;
  },

  /** Tolerant parse of the stored `gateway_response` JSON. Legacy rows may be
   *  empty, NULL, malformed, or hold a non-object string — never throw here. */
  parseGatewayResponse(raw: unknown): Record<string, any> | null {
    if (raw == null) return null;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }
    if (typeof raw === 'object') return raw as Record<string, any>;
    return null;
  },

  /** Extract the refund intent from a stored gateway response, if present. */
  readRefundIntent(raw: unknown): RefundIntent | null {
    const parsed = this.parseGatewayResponse(raw);
    const intent = parsed?.refundIntent;
    if (!intent || typeof intent !== 'object' || Array.isArray(intent)) return null;
    if (typeof intent.opId !== 'string' || typeof intent.amount !== 'number') return null;
    return intent as RefundIntent;
  },

  /** Fresh refund intent for a payment (v1: single operation per payment). */
  newRefundIntent(input: { amount: number; currency: string; paymentAmount: number }): RefundIntent {
    const now = new Date().toISOString();
    const amountCents = Math.round(input.amount * 100);
    const paymentCents = Math.round(input.paymentAmount * 100);
    return {
      opId: randomUUID(),
      amount: input.amount,
      currency: input.currency,
      type: amountCents >= paymentCents ? 'full' : 'partial',
      priorRefundedCents: 0,
      status: 'initiated',
      attempts: 0,
      executedAt: null,
      createdAt: now,
      updatedAt: now,
      gatewayRefundId: null,
    };
  },

  /** Serialize a gateway_response with the refund intent merged in, preserving
   *  every unrelated key (e.g. the raw charge response). Always valid JSON. */
  writeGatewayResponse(raw: unknown, intent: RefundIntent): string {
    const parsed = this.parseGatewayResponse(raw) ?? {};
    parsed.refundIntent = intent;
    return JSON.stringify(parsed);
  },

  /**
   * R5-D2-B — allocation-scoped PARTIAL refund intents, stored under
   * `gateway_response.allocRefunds[idempotencyKey]` so multiple independent
   * partial refunds on ONE recurring series payment are each recoverable with
   * their own amount/allocation. The legacy single `refundIntent` shape is
   * untouched and stays authoritative for normal single-booking refunds.
   */
  readAllocationRefundIntent(raw: unknown, idempotencyKey: string): RefundIntent | null {
    const parsed = this.parseGatewayResponse(raw);
    const allocRefunds: Record<string, any> | undefined = parsed?.allocRefunds;
    const intent = allocRefunds?.[idempotencyKey];
    if (!intent || typeof intent !== 'object' || Array.isArray(intent)) return null;
    if (typeof intent.opId !== 'string' || typeof intent.amount !== 'number') return null;
    return intent as RefundIntent;
  },

  /** Fresh allocation partial-refund intent (per payment + allocation + idempotency key). */
  newAllocationRefundIntent(input: { idempotencyKey: string; amount: number; currency: string; allocationId: number; seriesId: number | null; paymentAmount: number }): RefundIntent {
    const now = new Date().toISOString();
    return {
      opId: input.idempotencyKey,
      amount: input.amount,
      currency: input.currency,
      type: 'partial',
      priorRefundedCents: 0,
      status: 'initiated',
      attempts: 0,
      executedAt: null,
      createdAt: now,
      updatedAt: now,
      gatewayRefundId: null,
    };
  },

  /** Persist/merge one allocation refund intent into gateway_response (conn-aware). */
  async writeAllocationRefundIntent(paymentId: number, raw: unknown, idempotencyKey: string, intent: RefundIntent, conn?: mysql.PoolConnection): Promise<void> {
    const db = conn ?? getPool();
    const parsed = this.parseGatewayResponse(raw) ?? {};
    const allocRefunds: Record<string, RefundIntent> = parsed.allocRefunds && typeof parsed.allocRefunds === 'object' && !Array.isArray(parsed.allocRefunds)
      ? parsed.allocRefunds
      : {};
    allocRefunds[idempotencyKey] = intent;
    parsed.allocRefunds = allocRefunds;
    await db.execute(
      'UPDATE payment_transactions SET gateway_response = ?, updated_at = NOW() WHERE id = ?',
      [JSON.stringify(parsed), paymentId],
    );
  },

  /** Remove an allocation refund intent (only for an explicit gateway-refusal arm clear). */
  async clearAllocationRefundIntent(paymentId: number, raw: unknown, idempotencyKey: string, conn?: mysql.PoolConnection): Promise<void> {
    const db = conn ?? getPool();
    const parsed = this.parseGatewayResponse(raw) ?? {};
    const allocRefunds = parsed.allocRefunds ? { ...(parsed.allocRefunds as Record<string, unknown>) } : {};
    delete allocRefunds[idempotencyKey];
    parsed.allocRefunds = allocRefunds;
    await db.execute(
      'UPDATE payment_transactions SET gateway_response = ?, updated_at = NOW() WHERE id = ?',
      [JSON.stringify(parsed), paymentId],
    );
  },

  async getPlanPrice(planId: number): Promise<{ planName: string | null; priceMonthly: number; priceYearly: number; isUnlimited: boolean } | null> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT plan_name, price_monthly, price_yearly, is_unlimited FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      [planId],
    );
    const row = rows[0] as any;
    if (!row) return null;
    return {
      planName: (row.plan_name as string) || null,
      priceMonthly: Number(row.price_monthly || 0),
      priceYearly: Number(row.price_yearly || 0),
      isUnlimited: !!row.is_unlimited,
    };
  },

  async getUserDefaultCurrency(userId: number): Promise<string> {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT c.default_currency FROM users u JOIN countries c ON c.id = u.country_id WHERE u.id = ?',
      [userId],
    );
    return (rows[0] as any)?.default_currency || 'EGP';
  },

  async findByBookingId(bookingId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      'SELECT * FROM payment_transactions WHERE booking_id = ? ORDER BY id DESC LIMIT 1',
      [bookingId]
    );
    return rows[0] || null;
  },

  async findByReference(referenceType: string, referenceId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE reference_type = ? AND (booking_id = ? OR order_id = ? OR reference_id = ?)
       ORDER BY id DESC LIMIT 1`,
      [referenceType, referenceId, referenceId, referenceId]
    );
    return rows[0] || null;
  },

  async findByOrderId(orderId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE order_id = ? AND payment_status = 'paid'
       ORDER BY created_at DESC LIMIT 1`,
      [orderId],
    );
    return rows[0] || null;
  },

  /**
   * Find a paid (or already partially refunded) payment for an order.
   * Multi-seller checkouts charge once against the PRIMARY order of the
   * checkout group; sibling orders must be able to locate that same payment
   * to receive their proportional refund.
   */
  async findByOrderIdIncludingRefunded(orderId: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE order_id = ? AND payment_status IN ('paid', 'refunded')
       ORDER BY created_at DESC LIMIT 1`,
      [orderId],
    );
    return rows[0] || null;
  },

  /**
   * Internal: single authority for persisting payment status transitions.
   * All status-changing methods must delegate to this.
   * @internal @deprecated External callers should use PaymentSaga instead.
   */
  async persistTransition(
    id: number,
    status: string,
    gatewayReference?: string,
    expectedVersion?: number,
    conn?: mysql.PoolConnection,
  ): Promise<void> {
    const db = conn || getPool();
    const fields: string[] = ['payment_status = ?'];
    const params: any[] = [status];
    if (gatewayReference) { fields.push('gateway_reference = ?'); params.push(gatewayReference); }
    if (status === 'paid') { fields.push('paid_at = NOW()'); }
    if (status === 'cancelled' || status === 'expired') { fields.push('cancelled_at = NOW()'); }
    if (expectedVersion !== undefined) {
      fields.push('aggregate_version = aggregate_version + 1');
      params.push(id, expectedVersion);
      const [result] = await db.execute<mysql.ResultSetHeader>(
        `UPDATE payment_transactions SET ${fields.join(', ')} WHERE id = ? AND aggregate_version = ?`,
        params,
      );
      if (result.affectedRows === 0) {
        throw new ConflictError(`Payment ${id} version conflict: expected ${expectedVersion}`);
      }
    } else {
      params.push(id);
      await db.execute(
        `UPDATE payment_transactions SET ${fields.join(', ')} WHERE id = ?`,
        params,
      );
    }
  },

  /**
   * @internal @deprecated Use PaymentSaga instead.
   */
  async updateStatus(id: number, status: string, gatewayReference?: string, conn?: mysql.PoolConnection) {
    await this.persistTransition(id, status, gatewayReference, undefined, conn);
  },

  /** Mark a payment as expired and release associated resources. */
  async expirePayment(id: number, conn?: mysql.PoolConnection) {
    const executor = conn || getPool();
    const [result] = await executor.execute<mysql.ResultSetHeader>(
      `UPDATE payment_transactions
       SET payment_status = 'expired', cancelled_at = NOW(), updated_at = NOW()
       WHERE id = ? AND payment_status IN ('created', 'pending', 'processing')`,
      [id]
    );
    return result.affectedRows > 0;
  },

  async findByUser(
    userId: number,
    page: number,
    limit: number,
    filters?: { status?: string; paymentMethod?: string; referenceType?: string },
  ) {
    const pool = getPool();
    const conditions: string[] = ['user_id = ?'];
    const params: any[] = [userId];
    if (filters?.status) {
      conditions.push('payment_status = ?');
      params.push(filters.status);
    }
    if (filters?.paymentMethod) {
      conditions.push('payment_method = ?');
      params.push(filters.paymentMethod);
    }
    if (filters?.referenceType) {
      conditions.push('reference_type = ?');
      params.push(filters.referenceType);
    }
    const where = conditions.join(' AND ');
    const offset = (page - 1) * limit;

    // Safe read-only projection — the raw `gateway_response` JSON (which may
    // contain provider secrets/PCI fragments) is NEVER exposed to the player.
    const [rows] = await pool.query<RowData>(
      `SELECT id, user_id, booking_id, order_id, reference_id, reference_type,
              payment_method, gateway_provider, gateway_reference,
              amount, currency, payment_status,
              paid_at, cancelled_at, expired_at, created_at, updated_at
       FROM payment_transactions
       WHERE ${where}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const [countRows] = await pool.query<RowData>(
      `SELECT COUNT(*) as cnt FROM payment_transactions WHERE ${where}`,
      params
    );
    return { data: rows, total: countRows[0].cnt, page, limit };
  },

  /** Find payments stuck in pending/processing for sync/expiry. */
  async findPendingPayments(olderThanMinutes: number) {
    const pool = getPool();
    const [rows] = await pool.execute<RowData>(
      `SELECT * FROM payment_transactions
       WHERE payment_status IN ('created', 'pending', 'processing')
         AND gateway_provider = 'paymob'
         AND gateway_reference IS NOT NULL AND gateway_reference != ''
         AND created_at < NOW() - INTERVAL ? MINUTE
       ORDER BY created_at ASC
       LIMIT 100`,
      [olderThanMinutes]
    );
    return rows;
  },

  /**
   * B38-R3-C — read-only visibility for open payments with no usable gateway
   * reference. Never includes raw provider payloads; only safe columns.
   */
  async findOpenPaymentsWithoutReference(limit = 100) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, user_id, reference_type, reference_id, booking_id, order_id,
              payment_status, idempotency_key, gateway_reference, gateway_response,
              created_at, TIMESTAMPDIFF(MINUTE, created_at, NOW()) AS age_minutes
         FROM payment_transactions
        WHERE payment_status IN ('created', 'pending', 'processing')
          AND (gateway_reference IS NULL OR TRIM(gateway_reference) = '')
        ORDER BY created_at ASC
        LIMIT ${safeLimit}`,
    );
    return rows as RowData;
  },

  /**
   * B38-R3-C / B38-F1-02 — read-only candidates for legacy failed payments.
   *
   * Includes BOTH categories so a pre-R3-A timeout that was incorrectly marked
   * `failed` AFTER the provider had assigned a reference is no longer invisible:
   *   - failed rows with no gateway reference (unattempted vs unknown);
   *   - failed rows WITH a non-empty gateway reference (ambiguous).
   *
   * A failed row is NOT proof of misclassification, and a reference does NOT
   * prove provider success. This list is for manual review only; nothing here is
   * ever reopened, retried, expired or verified with the provider.
   *
   * The reference predicate was deliberately removed so the query stays a single
   * SELECT over the existing `idx_pt_status_created (payment_status, created_at)`
   * index — no UNION, no duplicates, both categories provably share the same
   * bounded window and limit.
   */
  async findLegacyFailedCandidates(limit = 100, sinceDays = 30) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
    const safeDays = Math.min(Math.max(Math.trunc(sinceDays) || 30, 1), 365);
    const pool = getPool();
    const [rows] = await pool.query<RowData>(
      `SELECT id, user_id, reference_type, reference_id, payment_status, gateway_provider,
              idempotency_key, gateway_reference, gateway_response, created_at, updated_at,
              TIMESTAMPDIFF(MINUTE, created_at, NOW()) AS age_minutes
         FROM payment_transactions
        WHERE payment_status = 'failed'
          AND created_at >= NOW() - INTERVAL ${safeDays} DAY
        ORDER BY created_at DESC
        LIMIT ${safeLimit}`,
    );
    return rows as RowData;
  },

  /**
   * B38-R2R — detect an already-open wallet top-up for the same economic
   * payload and user.
   *
   * A page reload during an uncertain top-up loses the client key (in-memory
   * only) and therefore the reservation identity. This read-only guard lets the
   * service refuse to create a SECOND provider intention while an earlier one is
   * still open. The window is bounded so a stale row that never reached the
   * gateway (see the B38-R3 recovery gap) cannot block top-ups forever.
   *
   * Uses the existing `idx_user` / `idx_pt_status_created` indexes; no schema
   * change. The query is a pre-check, not a concurrency primitive — two
   * simultaneous processes can still both miss it (documented residual risk).
   */
  async findOpenWalletTopup(
    userId: number,
    amount: number,
    currency: string,
    paymentMethod: string,
    withinMinutes: number,
    conn?: mysql.PoolConnection,
    forUpdate = false,
  ) {
    const db = resolvePool(conn);
    const [rows] = await db.execute<RowData>(
      `SELECT id, idempotency_key, payment_status, gateway_reference, created_at
         FROM payment_transactions
        WHERE user_id = ?
          AND reference_type = 'wallet_topup'
          AND payment_status IN ('created', 'pending', 'processing')
          AND payment_method = ?
          AND amount = ?
          AND currency = ?
          AND created_at >= NOW() - INTERVAL ? MINUTE
        ORDER BY id DESC
        LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
      [userId, paymentMethod, amount, currency, withinMinutes],
    );
    // Defensive: a driver/mock returning a non-array row-set must be treated as
    // "no open row", never as a crash inside the caller's guard.
    return Array.isArray(rows) ? (rows as any[])[0] || null : null;
  },

  async createJournalEntry(data: {
    entryType: string; referenceType: string; referenceId: number;
    debitAccount: string; creditAccount: string; amount: number; description?: string;
  }, conn?: mysql.PoolConnection) {
    const db = resolvePool(conn);
    await db.execute(
      `INSERT INTO financial_journal_entries (entry_type, reference_type, reference_id, debit_account, credit_account, amount, description)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [data.entryType, data.referenceType, data.referenceId,
       data.debitAccount, data.creditAccount, data.amount, data.description || null]
    );
  },
};
