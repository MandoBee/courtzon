/**
 * CZ-035-B — Redis authentication helpers.
 *
 * Kept free of side effects (no env parsing, no process.exit) so the
 * production credential rule can be unit-tested without booting the app.
 */

/**
 * A production Redis password is configured only when it is a non-empty
 * string. Whitespace-only values are treated as missing so a misconfigured
 * deployment fails closed instead of starting Redis/Backend with a password
 * that the operator did not intend to set.
 *
 * The value itself is never trimmed here: leading/trailing spaces are valid
 * password characters and must be forwarded verbatim by the Redis client.
 */
export function isRedisPasswordConfigured(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}
