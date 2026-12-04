/**
 * Session-write gate for E2E suites (B-02).
 *
 * C7-C10 and the Simulation suite create server-side sessions through:
 *   - `POST /auth/login`   (APIRequestContext login, UI login)
 *   - `POST /auth/refresh` (the SPA rotates the session on every boot with cookies)
 *   - `POST /auth/logout`  (LoginPage.logout)
 *
 * These are database writes. The write policy (see `./write-policy`) must be
 * evaluated BEFORE the request is created/issued, otherwise a session row can be
 * inserted before the policy gate runs.
 *
 * This module installs the local zero-write policy at import time, so every
 * suite importing it fails closed on session writes unless an approved policy
 * was registered explicitly before the request. Read-only methods are untouched.
 *
 * No environment variables, credentials, `.env` files, database or network
 * access happen here.
 */
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { assertWriteAllowed, installLocalZeroWritePolicy } from './write-policy';

// Explicit registration for the local C7-C10 / Simulation families. An
// approved run may register a different policy later; this default is deny.
installLocalZeroWritePolicy('C7-C10-SIM');

export type SessionOperation = 'login' | 'refresh' | 'logout';

/**
 * Fail-closed gate for a session-writing operation. Call this immediately before
 * the request (never after) so a denied operation cannot touch the transport.
 */
export function assertSessionWriteAllowed(operation: SessionOperation): void {
  assertWriteAllowed(`POST /auth/${operation}`);
}

export interface SessionLoginPayload {
  phoneNumber: string;
  password: string;
  countryCode?: string;
}

/** Guarded login: the transport is invoked only after the policy allows it. */
export async function guardedLogin(
  ctx: Pick<APIRequestContext, 'post'>,
  data: SessionLoginPayload,
): Promise<APIResponse> {
  assertSessionWriteAllowed('login');
  return ctx.post('/auth/login', { data });
}

/** Guarded refresh (session rotation). */
export async function guardedRefresh(
  ctx: Pick<APIRequestContext, 'post'>,
): Promise<APIResponse> {
  assertSessionWriteAllowed('refresh');
  return ctx.post('/auth/refresh', {});
}

/** Guarded logout (revokes sessions). */
export async function guardedLogout(
  ctx: Pick<APIRequestContext, 'post'>,
): Promise<APIResponse> {
  assertSessionWriteAllowed('logout');
  return ctx.post('/auth/logout', {});
}
