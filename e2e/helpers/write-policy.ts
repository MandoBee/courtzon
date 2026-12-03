/**
 * Write gate for local E2E suites that can reach a real backend / database.
 *
 * B-01 root cause: P6/C4 performed write-capable API requests before any
 * safety policy was evaluated (the only gate was `assertE2ETarget`, reached
 * later via `db()`). This module makes the policy the FIRST thing a
 * write-capable request evaluates.
 *
 * Contract:
 *  - A policy MUST be registered before any write-capable request.
 *  - Registration is explicit, typed and token-gated (no environment switch).
 *  - The target is always validated against the integration contract
 *    (`courtzon_v3` on loopback:3307) before it is accepted.
 *  - Two modes:
 *      `deny-writes`          local zero-write suites (P6 today). Every
 *                             write-capable request is rejected.
 *      `approved-test-target` an explicitly approved local test target. The
 *                             target is re-validated on every write.
 *  - Read-only methods (GET/HEAD/OPTIONS) never call this gate.
 *  - Missing, malformed or tampered registration fails closed.
 *
 * This module does not read environment variables, credentials, `.env` files or
 * any secret, and has no network / database access.
 */
import {
  assertApprovedTestTarget,
  type TestDatabaseTarget,
} from './cleanup-guard';

/** Fixed token; not a boolean and not derivable from an accidental default. */
export const WRITE_POLICY_TOKEN = 'COURTZON_E2E_WRITE_POLICY_V1' as const;

/** Modes a caller may register explicitly. */
export type WritePolicyMode = 'deny-writes' | 'approved-test-target';

export interface WritePolicyRegistration {
  readonly mode: WritePolicyMode;
  readonly token: typeof WRITE_POLICY_TOKEN;
  /** Non-empty campaign/run identifier, kept for the evidence trail. */
  readonly campaign: string;
  /** Target the run is allowed to touch (validated before acceptance). */
  readonly target: TestDatabaseTarget;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let registration: Readonly<WritePolicyRegistration> | null = null;

/** True when the HTTP method can mutate server state. */
export function requiresWritePolicy(method: string): boolean {
  return WRITE_METHODS.has(String(method).toUpperCase());
}

function validateRegistration(reg: WritePolicyRegistration): void {
  if (!reg || typeof reg !== 'object') {
    throw new Error('[write-policy] Registration must be an object.');
  }
  if (reg.token !== WRITE_POLICY_TOKEN) {
    throw new Error('[write-policy] Registration refused: invalid policy token.');
  }
  if (typeof reg.campaign !== 'string' || reg.campaign.trim().length === 0) {
    throw new Error('[write-policy] Registration refused: campaign id is required.');
  }
  if (reg.mode !== 'deny-writes' && reg.mode !== 'approved-test-target') {
    throw new Error(`[write-policy] Registration refused: unknown mode "${String(reg.mode)}".`);
  }
  // Throws unless the target is the approved local test database on loopback:3307.
  assertApprovedTestTarget(reg.target);
}

/** Register (or replace) the write policy. Throws on any invalid field. */
export function registerWritePolicy(reg: WritePolicyRegistration): void {
  validateRegistration(reg);
  registration = Object.freeze({
    mode: reg.mode,
    token: reg.token,
    campaign: reg.campaign,
    target: Object.freeze({
      host: reg.target.host,
      port: reg.target.port,
      database: reg.target.database,
    }),
  });
}

/** Remove the registration (test helper / between runs). */
export function resetWritePolicy(): void {
  registration = null;
}

export function isWritePolicyRegistered(): boolean {
  return registration !== null;
}

/** Current registration, read-only copy (never mutated in place). */
export function getWritePolicy(): Readonly<WritePolicyRegistration> | null {
  return registration;
}

/**
 * Fail-closed write gate. Call this BEFORE issuing a write-capable request.
 * Throws when no policy is registered, when the policy is invalid/tampered, or
 * when the registered mode denies writes.
 */
export function assertWriteAllowed(operation: string): void {
  if (!registration) {
    throw new Error(
      `[write-policy] Blocked ${operation}: no write policy registered. ` +
        'Register the policy before any write-capable request.',
    );
  }
  // Re-validate on every write so a mutated/corrupted registration fails closed.
  validateRegistration(registration);
  if (registration.mode === 'deny-writes') {
    throw new Error(
      `[write-policy] Blocked ${operation}: local zero-write mode denies every write-capable request.`,
    );
  }
}

/**
 * Convenience registration for local zero-write suites (P6). The target is the
 * local development database; no write is ever authorised in this mode.
 */
export function installLocalZeroWritePolicy(campaign: string): void {
  registerWritePolicy({
    mode: 'deny-writes',
    token: WRITE_POLICY_TOKEN,
    campaign,
    target: { host: '127.0.0.1', port: 3307, database: 'courtzon_v3' },
  });
}
