/**
 * Write-gated API helper (B-01).
 *
 * Extracted from `e2e/scenarios/p6/p6-helpers.ts` so the guard can be unit
 * tested without loading Playwright or a database driver at runtime. Playwright
 * is imported as a TYPE only, so this module has no runtime dependency beyond
 * `./write-policy` and the caller-supplied request context.
 *
 * The write policy is evaluated BEFORE the transport is invoked, so a denied or
 * unregistered write never reaches the backend.
 */
import type { APIRequestContext } from '@playwright/test';
import { assertWriteAllowed, requiresWritePolicy } from './write-policy';

export async function api<T = any>(
  ctx: Pick<APIRequestContext, 'fetch'>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  if (requiresWritePolicy(method)) {
    assertWriteAllowed(`${String(method).toUpperCase()} ${path}`);
  }
  const response = await ctx.fetch(path, {
    method,
    data: body === undefined ? undefined : body,
    headers: { 'Content-Type': 'application/json' },
  });
  const text = await response.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: response.status(), data: data as T };
}
