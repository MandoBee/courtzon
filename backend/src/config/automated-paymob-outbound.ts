/**
 * Round 2.10I/J — targeted automated Paymob outbound isolation.
 *
 * The literal value `'1'` disables automated outbound gateway calls made by
 * the scheduled background paths only:
 *   - `sync_pending_payments`
 *   - `expire_stale_payments`
 *   - the card/gateway refund branch of `saga_repair` compensation
 *
 * Every other value (missing, `'0'`, `'true'`, `'01'`, …) preserves the normal
 * behaviour. This flag is intentionally NOT read by the payment gateway or by
 * the manual endpoints, so manual charge/refund/recovery/sync semantics are
 * unchanged. Inbound webhooks are also unaffected.
 *
 * The runtime default is "enabled" (normal behaviour); the variable must be
 * set explicitly in the deployment environment to suppress automated outbound
 * operations during a credential-verification window.
 */
export const AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR =
  'COURTZON_DISABLE_AUTOMATED_PAYMOB_OUTBOUND';

export function isAutomatedPaymobOutboundDisabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env[AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR] === '1';
}
