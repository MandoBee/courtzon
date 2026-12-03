import { z } from 'zod';

export const DepositSchema = z.object({
  amount: z.number().positive(),
  paymentMethod: z.string().min(1).optional().default('card'),
  returnUrl: z.string().optional(),
  // B38-R2 — client-generated stable key for one logical top-up operation.
  // Retries of the same operation MUST reuse it; a new top-up MUST use a new
  // key. B38-F1-04 — optional on the shared type for compatibility, REQUIRED at
  // the API boundary via DepositRequestSchema below (no gateway-first path).
  idempotencyKey: z.string().min(8).max(48).optional(),
});

/**
 * Public POST /wallet/deposit contract (B38-F1-04).
 *
 * `idempotencyKey` is REQUIRED: a wallet top-up has no durable business identity
 * before reservation, so a keyless request must fail validation before any
 * provider contact instead of falling back to the legacy gateway-first flow.
 */
export const DepositRequestSchema = DepositSchema.extend({
  idempotencyKey: z.string().min(8).max(48),
});

export const WithdrawSchema = z.object({
  amount: z.number().positive(),
  branchFinancialDetailsId: z.number().int().positive().optional(),
  notes: z.string().optional(),
  // G11.6 — validated payout channel (defaults to bank_transfer for the legacy
  // endpoint; the canonical POST /withdrawals carries the explicit choice).
  method: z.enum(['bank_transfer', 'cash']).default('bank_transfer'),
});

export const TransferSchema = z.object({
  toUserId: z.number().int().positive(),
  amount: z.number().positive(),
  notes: z.string().optional(),
});

export const WalletQuerySchema = z.object({
  page: z.string().transform(Number).optional().default(1),
  limit: z.string().transform(Number).optional().default(20),
  type: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

export type DepositInput = z.infer<typeof DepositSchema>;
export type WithdrawInput = z.infer<typeof WithdrawSchema>;
export type TransferInput = z.infer<typeof TransferSchema>;
