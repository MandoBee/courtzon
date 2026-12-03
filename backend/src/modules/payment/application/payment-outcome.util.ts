/**
 * B38-R3-C — gateway outcome classification helper.
 *
 * Kept in a dependency-free module so legacy callers (booking cancellation,
 * marketplace cart/stock restoration) can use the decision without importing the
 * full payment service (which would complicate their tests and create cycles).
 *
 * An unknown outcome must NEVER trigger destructive compensation.
 */
export function isUnknownPaymentOutcome(result: any): boolean {
  if (!result || typeof result !== 'object') return false;
  return result.unknown === true
    || result.outcome === 'unknown'
    || (result.success === false && result.status === 'processing');
}
