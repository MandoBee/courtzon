/**
 * Guarded write transport (B-03).
 *
 * Inventory C12 issues write-capable APIRequestContext requests outside the
 * session helpers (inventory permission probes). Those must be evaluated by the
 * shared write policy BEFORE the transport is invoked, exactly like C7-C10 logins.
 *
 * This wrapper is intentionally thin: it delegates to `assertWriteAllowed` from
 * `./write-policy` (no competing policy system) and never calls the transport
 * when the policy denies, is missing, or is invalid.
 */
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { assertWriteAllowed, requiresWritePolicy } from './write-policy';

export type WriteMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface GuardedWriteOptions {
  /** Request body. Defaults to an empty object, matching the C12 probes. */
  data?: unknown;
}

/**
 * Fail-closed write request. The policy is evaluated first; the transport is
 * only invoked when the policy allows the operation.
 */
export async function guardedWrite(
  ctx: Pick<APIRequestContext, 'fetch'>,
  method: WriteMethod,
  path: string,
  options: GuardedWriteOptions = {},
): Promise<APIResponse> {
  assertWriteAllowed(`${method} ${path}`);
  return ctx.fetch(path, {
    method,
    data: options.data === undefined ? {} : options.data,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Guarded Node.js global `fetch` (B-05).
 *
 * Several suites call the backend directly with global `fetch` instead of the
 * shared `api` helper. This wrapper evaluates the write policy before the
 * transport for every write-capable method; GET/HEAD/OPTIONS are unchanged.
 */
export async function guardedNodeFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Awaited<ReturnType<typeof fetch>>> {
  const method = String(init.method || 'GET').toUpperCase();
  if (requiresWritePolicy(method)) {
    let label = '<url>';
    try {
      const parsed = new URL(url);
      label = `${parsed.origin}${parsed.pathname}`;
    } catch {
      /* keep the generic label; never echo the raw URL */
    }
    assertWriteAllowed(`${method} ${label}`);
  }
  return fetch(url, init);
}
