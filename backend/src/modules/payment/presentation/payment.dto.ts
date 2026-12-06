import { z } from 'zod';

export const ChargeSchema = z.object({
  // R5-B — 'booking_series' added to the canonical reference-type enum. One
  // payment row + one gateway transaction for a whole recurring series.
  // Existing reference types are unchanged.
  referenceType: z.enum(['booking', 'booking_series', 'order', 'subscription', 'wallet_topup', 'academy', 'tournament']),
  referenceId: z.number().int().positive(),
  amount: z.number().positive(),
  currency: z.string().optional().default('EGP'),
  // PHASE 1 (temporary) — wallet is not an active payment method. Card (+ the
  // gateway default) is the active online method; wallet_topup (deposit) and
  // refund flows are separate and remain wallet-capable.
  paymentMethod: z.enum(['card', 'bank_transfer']).optional().default('card'),
  returnUrl: z.string().optional(),
  customerEmail: z.string().optional(),
  customerPhone: z.string().optional(),
  customerName: z.string().optional(),
  customerAddress: z.any().optional(),
  // B38-R2 — stable key for ONE logical payment operation (retries reuse it).
  // B38-F1-04 — optional on the shared type so internal callers keep compiling,
  // but REQUIRED at the API boundary via ChargeRequestSchema below: a gateway
  // call must never be initiated without a durable local reservation.
  idempotencyKey: z.string().max(64).optional(),
  // B38 — optional stable fingerprint of the operation payload (used by
  // booking prepare where amount alone cannot distinguish slot/date).
  requestFingerprint: z.string().max(512).optional(),
});

/**
 * Public POST /payments/charge contract (B38-F1-04).
 *
 * `idempotencyKey` is REQUIRED here. The shared `ChargeSchema`/`ChargeInput`
 * type remains optional so non-gateway internal flows (and their tests) keep
 * compiling; the service itself also fails closed when a gateway path is
 * reached without a key.
 */
export const ChargeRequestSchema = ChargeSchema.extend({
  idempotencyKey: z.string().min(1).max(64),
}).refine((body) => body.paymentMethod !== 'bank_transfer', {
  // B38-R2-F1 — POST /payments/charge is the gateway-backed CARD initiation
  // endpoint. A bank transfer cannot be verified here, so an accepted request
  // must never be recorded as a successful payment. Offline/manual transfers are
  // finalised by their dedicated approval/payout flows, not by this route.
  message: 'Bank transfer is not supported by this payment endpoint. Bank transfers must be recorded through the dedicated approval or payout flow.',
  path: ['paymentMethod'],
});

export const ConfirmPaymentSchema = z.object({
  paymentId: z.number().int().positive(),
});

export const RefundPaymentSchema = z.object({
  transactionId: z.number().int().positive(),
  amount: z.number().positive(),
  reason: z.string().optional(),
});

export type ChargeInput = z.infer<typeof ChargeSchema>;
