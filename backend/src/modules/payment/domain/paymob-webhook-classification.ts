/**
 * Paymob transaction callback classification (Round 2.2 — R2-1, R2-2, R2-3).
 *
 * Evidence base: the official Transaction POST HMAC contract confirmed in
 * Round 2.1 (20 signed values, see docs/payment/paymob.md). Only fields that
 * are part of that signed contract may classify a callback:
 *
 *   - `is_refunded`             → Refund
 *   - `is_voided`               → Void
 *   - `is_capture`              → Capture (only meaningful for a child tx)
 *   - `has_parent_transaction`  → child transaction (NOT a refund indicator)
 *
 * `is_refund` and `parent_transaction` are NOT signed values, so they are
 * recorded as hints only. A payload that carries them without a signed
 * indicator is ambiguous, never a charge and never a refund.
 *
 * The classifier is pure: no I/O, no clock, no state.
 */

export type PaymobTransactionKind =
  | 'charge'
  | 'refund'
  | 'void'
  | 'capture'
  | 'ambiguous';

export interface PaymobWebhookClassification {
  kind: PaymobTransactionKind;
  /** Why the payload is ambiguous (null for a definitive kind). */
  reason: string | null;
  /** Signed tri-state flags exactly as observed (null = absent/unparseable). */
  signed: {
    isRefunded: boolean | null;
    isVoided: boolean | null;
    isCapture: boolean | null;
    hasParentTransaction: boolean | null;
  };
  /** Unsigned hints — diagnostics only, never a financial decision input. */
  unsignedHints: {
    isRefund: boolean;
    parentTransaction: boolean;
  };
}

/**
 * Parse a Paymob boolean flag. Paymob serializes booleans as `true`/`false`
 * in the JSON callback and as the strings `"true"`/`"false"` in the HMAC
 * concatenation; tolerate `1`/`0` as well. Anything else is "unknown".
 */
function readFlag(value: unknown): boolean | null {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return null;
}

export function classifyPaymobWebhookTransaction(
  obj: Record<string, any> | null | undefined,
): PaymobWebhookClassification {
  const source = (obj ?? {}) as Record<string, any>;

  const isRefunded = readFlag(source.is_refunded);
  const isVoided = readFlag(source.is_voided);
  const isCapture = readFlag(source.is_capture);
  const hasParentTransaction = readFlag(source.has_parent_transaction);

  const signed = { isRefunded, isVoided, isCapture, hasParentTransaction };
  const unsignedHints = {
    isRefund: readFlag(source.is_refund) === true,
    parentTransaction: source.parent_transaction != null
      && String(source.parent_transaction).trim().length > 0,
  };

  // 1) Contradictory signed indicators — never pick one silently.
  const definitive: PaymobTransactionKind[] = [];
  if (isRefunded === true) definitive.push('refund');
  if (isVoided === true) definitive.push('void');
  if (isCapture === true) definitive.push('capture');

  if (definitive.length > 1) {
    return {
      kind: 'ambiguous',
      reason: `contradictory signed indicators: ${definitive.join(' + ')}`,
      signed,
      unsignedHints,
    };
  }

  // 2) A single signed indicator is definitive. A capture is only meaningful
  //    for a child transaction; without a parent it stays ambiguous instead of
  //    being applied to local state.
  if (definitive.length === 1) {
    if (definitive[0] === 'capture' && hasParentTransaction !== true) {
      return {
        kind: 'ambiguous',
        reason: 'capture indicator without a parent transaction',
        signed,
        unsignedHints,
      };
    }
    return { kind: definitive[0], reason: null, signed, unsignedHints };
  }

  // 3) A child transaction with no signed refund/void/capture indicator cannot
  //    be applied as a charge (it is a capture/void/other child, or a payload
  //    that predates the signed indicators).
  if (hasParentTransaction === true) {
    return {
      kind: 'ambiguous',
      reason: 'child transaction without a signed refund/void/capture indicator',
      signed,
      unsignedHints,
    };
  }

  // 4) Refund-related fields that are NOT part of the signed contract. These
  //    used to fall through into the charge path when `is_refund` was absent —
  //    that fall-through is the R2-1 defect.
  if (unsignedHints.isRefund || unsignedHints.parentTransaction) {
    return {
      kind: 'ambiguous',
      reason: 'refund-related unsigned fields (is_refund / parent_transaction) without a signed indicator',
      signed,
      unsignedHints,
    };
  }

  // 5) No refund/void/capture/child evidence: an ordinary charge callback.
  return { kind: 'charge', reason: null, signed, unsignedHints };
}
