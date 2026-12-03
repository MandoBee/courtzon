/**
 * B38-R2 — client-side idempotency helpers.
 *
 * A payment operation gets ONE stable key while it is unresolved. The same key
 * is reused by every retry of that operation (network retry, timeout, double
 * submit, component re-render). A genuinely new operation gets a new key.
 *
 * Keys live only in memory (component ref). A full page reload starts a new
 * logical operation — the same behaviour the app had before this change — so no
 * localStorage/sessionStorage is introduced.
 */

/** Unique key for one logical payment operation. Not a security token. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for non-secure contexts (plain HTTP) where randomUUID is absent.
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `idem-${Date.now().toString(36)}-${rand()}-${rand()}`;
}

/** Deterministic description of the payload a key belongs to. */
export function operationFingerprint(parts: Array<string | number | null | undefined>): string {
  return parts.map((part) => (part == null ? '' : String(part))).join('|');
}

export interface OperationKey {
  key: string;
  fingerprint: string;
}

/**
 * Reuse the active key when the payload is unchanged; otherwise start a new
 * operation. Switching amount/slot before submitting therefore creates a new
 * key, while retrying the identical request does not.
 */
export function keyForOperation(current: OperationKey | null, fingerprint: string): OperationKey {
  if (current && current.fingerprint === fingerprint) return current;
  return { key: newIdempotencyKey(), fingerprint };
}
