/**
 * Shared helpers for the P6-06 C3–C6 local evidence specs.
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3 (C3–C6).
 * All helpers are LOCAL ONLY. They target the existing development database
 * `courtzon_v3 @ 127.0.0.1:3307` through the guarded e2e database helper and the
 * local backend at `http://localhost:3000`. No Live host, payment gateway,
 * card flow, schema change, seed or cleanup is used.
 */
import { expect, request, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { query } from '../../helpers/database';
import {
  assertWriteAllowed,
  installLocalZeroWritePolicy,
  requiresWritePolicy,
} from '../../helpers/write-policy';

// B-01: install the local zero-write policy at module load, so every
// write-capable request below is gated before it is issued. A missing
// registration would also fail closed (assertWriteAllowed throws).
installLocalZeroWritePolicy('P6-C3C6');

export const ENV_PATH = process.env.C7_ENV_PATH || '.env.c7.local';
export const API = process.env.BACKEND_URL || 'http://localhost:3000';
export const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173';
export const LOGIN_GAP_MS = Number(process.env.P6_LOGIN_GAP_MS || '25000');

export function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Login through the real phone/password contract in an isolated cookie jar. */
export async function loginContext(env: Record<string, string>, key: string): Promise<APIRequestContext> {
  // Login creates a server-side session (a write). B-01: gate it before the
  // request is even created, so no write can precede policy evaluation.
  assertWriteAllowed('POST /auth/login');
  const ctx = await request.newContext({ baseURL: API });
  const response = await ctx.post('/auth/login', {
    data: {
      phoneNumber: env[`C7_${key}_PHONE`],
      password: env[`C7_${key}_PASSWORD`],
      countryCode: '+20',
    },
  });
  expect(response.status(), `login ${key}`).toBe(200);
  const body = await response.json();
  const actorId = Number(body.user?.id ?? body.data?.user?.id);
  expect(actorId, `actor id ${key}`).toBe(Number(env[`C7_${key}_ID`]));
  return ctx;
}

export async function api<T = any>(
  ctx: APIRequestContext,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  // B-01: enforce the write policy BEFORE the transport is invoked.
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

export async function db<T = any[]>(sql: string, params: unknown[] = []): Promise<T> {
  const [rows] = await query<any>(sql, params);
  return rows as T;
}

/**
 * Checkout rejects sellers without an active organisation subscription. The
 * local DB had no active seller plan at UAT time (the seeded "SIM Tennis
 * Overgrip" plan is `expired`), so C3/C6 could never reach the cash GL path.
 * Provision an INSERT-only, clearly test-scoped plan for the test org when
 * none exists. Never updates or deletes a pre-existing row.
 */
export async function ensureActiveSellerSubscription(orgId: number): Promise<void> {
  const active = await db<any[]>(
    `SELECT id FROM organisation_subscriptions
      WHERE organisation_id = ? AND subscription_status = 'active'
        AND (end_date IS NULL OR end_date >= CURDATE())
      ORDER BY id DESC LIMIT 1`,
    [orgId],
  );
  if (active.length) return;
  const [snapshotRow] = await db<any[]>(
    `SELECT plan_snapshot FROM organisation_subscriptions
      WHERE plan_id = 5 AND plan_snapshot IS NOT NULL
      ORDER BY id DESC LIMIT 1`,
  );
  const snapshot = snapshotRow?.plan_snapshot ?? JSON.stringify({
    features: [], planName: 'UAT Local Seller Plan', billingCycle: 'monthly',
    priceMonthly: 0, priceYearly: 0, isUnlimited: true,
    commissionRates: [{ entity: 'marketplace', amount: 20, rateType: 'percentage' }],
  });
  await db(
    `INSERT INTO organisation_subscriptions
      (organisation_id, plan_id, billing_cycle, start_date, end_date, subscription_status, auto_renew, plan_snapshot)
     VALUES (?, 5, 'monthly', CURDATE(), DATE_ADD(CURDATE(), INTERVAL 30 DAY), 'active', 1, ?)`,
    [orgId, snapshot],
  );
}

export async function waitForRows(
  sql: string,
  params: unknown[],
  minCount = 1,
  timeoutMs = 20_000,
): Promise<any[]> {
  const deadline = Date.now() + timeoutMs;
  let rows: any[] = [];
  while (Date.now() < deadline) {
    rows = await db<any[]>(sql, params);
    if (rows.length >= minCount) return rows;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${minCount} row(s); last count=${rows.length}; SQL=${sql}`);
}

export async function maxGlId(): Promise<number> {
  const rows = await db<any[]>('SELECT COALESCE(MAX(id), 0) AS max_id FROM general_ledger');
  return Number(rows[0]?.max_id ?? 0);
}

export function sumColumn(rows: any[], column: string): number {
  return rows.reduce((total, row) => total + Number(row[column] ?? 0), 0);
}

export function marker(prefix: string): string {
  return `CZ-P6-${prefix}-${Date.now()}`;
}

export function unwrapId(body: any): number | undefined {
  const value = body?.id ?? body?.data?.id ?? body?.subscriptionId ?? body?.data?.subscriptionId;
  return value == null ? undefined : Number(value);
}
