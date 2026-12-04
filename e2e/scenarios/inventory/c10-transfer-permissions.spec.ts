/**
 * C10 — Transfer permissions and read-only UI controls (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3a, scenario C10.
 * The pending-transfer fixture is created separately by the owner-authorized
 * setup operation. This suite performs navigation, GETs and UI visibility
 * checks only; it submits no transfer write action.
 */
import { test, expect, request, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { assertSessionWriteAllowed, guardedLogin } from '../../helpers/session-gate';

const ENV_PATH = process.env.C7_ENV_PATH || '.env.c7.local';
const API = process.env.BACKEND_URL || 'http://localhost:3000';
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173';
const STOCK_ORG = '1001130';
const EMPTY_ORG = '1001131';
const ROLE_GAP_MS = 25_000;

const CASES = [
  { role: 'receptionist', key: 'RECEPTIONIST', org: STOCK_ORG, write: false },
  { role: 'accountant', key: 'ACCOUNTANT', org: STOCK_ORG, write: false },
  { role: 'org-admin', key: 'ORG_ADMIN', org: STOCK_ORG, write: true },
  { role: 'marketplace-manager', key: 'MARKETPLACE_MANAGER', org: STOCK_ORG, write: true },
  { role: 'shop2-org-admin', key: 'SHOP2', org: EMPTY_ORG, write: true, empty: true },
] as const;

function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

async function sessionPage(browser: Browser, env: Record<string, string>, key: string) {
  const ctx = await request.newContext({ baseURL: API });
  // B-02: gate the session write before the transport is invoked.
  const login = await guardedLogin(ctx, {
    phoneNumber: env[`C7_${key}_PHONE`],
    password: env[`C7_${key}_PASSWORD`],
    countryCode: '+20',
  });
  expect(login.status(), `login ${key}`).toBe(200);
  const body = await login.json();
  expect(Number(body.user?.id ?? body.data?.user?.id), `actor id ${key}`).toBe(Number(env[`C7_${key}_ID`]));
  const state = await ctx.storageState();
  // B-03: policy is evaluated before the SPA boot refresh can write.
  assertSessionWriteAllowed('refresh');
  const browserContext = await browser.newContext({ baseURL: FRONT });
  await browserContext.addCookies(state.cookies);
  await browserContext.addInitScript(() => {
    try { sessionStorage.setItem('cz_show_login_splash', '0'); } catch { /* noop */ }
  });
  const page = await browserContext.newPage();
  const writes: string[] = [];
  page.on('request', (req) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method().toUpperCase()) && /inventory|stock-transfers/i.test(req.url())) {
      writes.push(`${req.method()} ${req.url()}`);
    }
  });
  return { page, browserContext, ctx, writes };
}

async function openTransferTab(page: Page, org: string) {
  await page.goto(`/org/${org}/inventory`);
  await expect(page.getByText('Stock Levels', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  const tab = page.getByRole('button', { name: 'Transfer Stock', exact: true });
  await expect(tab).toBeVisible();
  const responsePromise = page.waitForResponse((res) => res.url().includes('/inventory/stock-transfers') && res.request().method() === 'GET');
  await tab.click();
  const response = await responsePromise;
  return response.status();
}

test('C10 — transfer controls follow capability grants', async ({ browser }) => {
  test.setTimeout(900_000);
  const env = credentials();

  for (let i = 0; i < CASES.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, ROLE_GAP_MS));
    const c = CASES[i];
    const { page, browserContext, ctx, writes } = await sessionPage(browser, env, c.key);
    try {
      const status = await openTransferTab(page, c.org);
      expect(status, `transfer list status for ${c.role}`).toBe(200);
      await page.waitForTimeout(700);
      const rows = await page.locator('table tbody tr').count();
      const formCount = await page.getByRole('heading', { name: 'Transfer Stock Between Warehouses' }).count();
      const confirmCount = await page.getByRole('button', { name: 'Confirm', exact: true }).count();
      const cancelCount = await page.getByRole('button', { name: 'Cancel Transfer', exact: true }).count();
      const empty = (await page.getByText('No pending transfers', { exact: true }).count()) > 0;

      if (c.empty) {
        expect(empty, `${c.role} empty state`).toBe(true);
        expect(rows, `${c.role} must have no transfer rows`).toBe(0);
      } else {
        expect(rows, `${c.role} must read the pending transfer`).toBeGreaterThan(0);
      }
      if (c.write) {
        expect(formCount, `${c.role} creation form`).toBe(1);
        if (!c.empty) {
          expect(confirmCount, `${c.role} complete action`).toBeGreaterThan(0);
          expect(cancelCount, `${c.role} cancel action`).toBeGreaterThan(0);
        }
      } else {
        expect(formCount, `${c.role} must not see creation form`).toBe(0);
        expect(confirmCount, `${c.role} must not see complete action`).toBe(0);
        expect(cancelCount, `${c.role} must not see cancel action`).toBe(0);
      }
      expect(writes, `${c.role} must not submit inventory writes`).toEqual([]);
      console.log(
        `C10_ROLE ${c.role} org=${c.org} rows=${rows} form=${formCount} confirm=${confirmCount} cancel=${cancelCount} empty=${empty} writes=${writes.length}`,
      );
    } finally {
      await browserContext.close();
      await ctx.dispose();
    }
  }
});

test('C10 — transfer list failure shows Retry and recovers', async ({ browser }) => {
  test.setTimeout(300_000);
  const env = credentials();
  const { page, browserContext, ctx, writes } = await sessionPage(browser, env, 'RECEPTIONIST');
  try {
    // Fail every list GET until the error surface appears. React Query may
    // issue more than one observer request on mount; failing only the first
    // lets a later successful response mask the error state.
    let failTransfers = true;
    await page.route('**/inventory/stock-transfers**', async (route) => {
      if (failTransfers && route.request().method() === 'GET') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'INTERNAL_ERROR', message: 'forced test failure' }) });
        return;
      }
      await route.continue();
    });
    await page.goto(`/org/${STOCK_ORG}/inventory`);
    await expect(page.getByText('Stock Levels', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Transfer Stock', exact: true }).click();
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible({ timeout: 15_000 });
    expect((await page.getByText('No pending transfers', { exact: true }).count()) > 0, 'failure must not render false empty state').toBe(false);

    failTransfers = false;
    const recovered = page.waitForResponse((res) => res.url().includes('/inventory/stock-transfers') && res.request().method() === 'GET' && res.status() === 200);
    await retry.click();
    await recovered;
    await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
    expect(writes, 'retry path must not submit writes').toEqual([]);
    console.log('C10_RETRY PASS');
  } finally {
    await browserContext.close();
    await ctx.dispose();
  }
});
