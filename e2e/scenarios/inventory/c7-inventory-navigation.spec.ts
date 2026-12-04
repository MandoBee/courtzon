/**
 * C7 — Inventory navigation and sidebar permission gating (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §A3.3a, scenario C7.
 * Sessions are created with the local credentials in the git-ignored
 * `.env.c7.local` file. No credential value is read into evidence output.
 * This suite performs browser navigation + GET requests only: no inventory
 * write, permission, role or account mutation.
 */
import { test, expect, request, type Browser } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { assertSessionWriteAllowed, guardedLogin } from '../../helpers/session-gate';
import { fileURLToPath } from 'node:url';

const ENV_PATH = process.env.C7_ENV_PATH || fileURLToPath(new URL('../../../.env.c7.local', import.meta.url));
const API = 'http://localhost:3000';
const FRONT = 'http://localhost:5173';
const ORG_ID = '1001130';
const INVENTORY_CHILDREN = [
  '/admin/inventory/stock',
  '/admin/inventory/warehouses',
  '/admin/inventory/suppliers',
  '/admin/inventory/purchase-orders',
];

// Each full page load consumes the /auth/refresh + /auth/me per-IP bucket
// (30/min). Seven back-to-back journeys otherwise trip the limiter on the last
// role, so leave a small gap between roles. Harness-only; no product change.
const INTER_TEST_DELAY_MS = 20_000;

function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

const IDENTITIES = [
  { role: 'super_admin', key: 'SUPER_ADMIN', platform: true },
  { role: 'auditor', key: 'AUDITOR', platform: false },
  { role: 'read-only-admin', key: 'READ_ONLY_ADMIN', platform: false },
  { role: 'org-admin', key: 'ORG_ADMIN', platform: false },
  { role: 'marketplace-manager', key: 'MARKETPLACE_MANAGER', platform: false },
  { role: 'accountant', key: 'ACCOUNTANT', platform: false },
  { role: 'receptionist', key: 'RECEPTIONIST', platform: false },
];

async function settleAdminSurface(page: import('@playwright/test').Page) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const retry = page.getByRole('button', { name: 'Try again' });
    if (await retry.count() && await retry.isVisible().catch(() => false)) {
      console.log('C7_AUTH_RETRY used');
      await retry.click();
      await page.waitForTimeout(1200);
      continue;
    }
    try {
      await expect(page.getByRole('button', { name: /Facilities/ }).first()
        .or(page.getByText('Access denied', { exact: true }).first())).toBeVisible({ timeout: 8_000 });
      return;
    } catch {
      // Re-check for the retry surface on the next loop iteration.
    }
  }
  await expect(page.getByRole('button', { name: /Facilities/ }).first()
    .or(page.getByText('Access denied', { exact: true }).first())).toBeVisible({ timeout: 15_000 });
}

async function session(browser: Browser, key: string, role: string) {
  const env = credentials();
  const phone = env[`C7_${key}_PHONE`];
  const password = env[`C7_${key}_PASSWORD`];
  const expectedId = Number(env[`C7_${key}_ID`]);
  expect(phone, `credential config for ${role}`).toBeTruthy();
  expect(password, `credential config for ${role}`).toBeTruthy();

  const apiContext = await request.newContext({ baseURL: API });
  // B-02: gate the session write before the transport is invoked.
  const login = await guardedLogin(apiContext, { phoneNumber: phone, password, countryCode: '+20' });
  expect(login.status(), `login status for ${role}`).toBe(200);
  const body = await login.json();
  const actorId = Number(body.user?.id ?? body.data?.user?.id);
  expect(actorId, `authenticated actor id for ${role}`).toBe(expectedId);

  const state = await apiContext.storageState();
  // B-03: the SPA rotates the session via POST /auth/refresh on boot with
  // cookies. Evaluate the policy before the navigation that triggers it.
  assertSessionWriteAllowed('refresh');
  const context = await browser.newContext({ baseURL: FRONT });
  await context.addCookies(state.cookies);
  // Suppress the post-login splash overlay; it is unrelated to C7 gating.
  await context.addInitScript(() => {
    try { sessionStorage.setItem('cz_show_login_splash', '0'); } catch { /* noop */ }
  });
  console.log(`C7_SESSION ${role} actorId=${actorId} cookies=${state.cookies.length}`);
  return { context, apiContext };
}

for (const identity of IDENTITIES) {
  test(`C7 ${identity.role}: inventory navigation, direct URLs and palette gating`, async ({ browser }) => {
    test.setTimeout(120_000);
    await new Promise((resolve) => setTimeout(resolve, INTER_TEST_DELAY_MS));
    const { context, apiContext } = await session(browser, identity.key, identity.role);
    const page = await context.newPage();

    const adminInventoryXhr: string[] = [];
    const orgInventoryXhr: string[] = [];
    page.on('request', (req) => {
      const type = req.resourceType();
      if (type !== 'xhr' && type !== 'fetch') return;
      if (/\/admin\/inventory/.test(req.url())) adminInventoryXhr.push(req.url());
      if (/\/org\/\d+\/inventory/.test(req.url())) orgInventoryXhr.push(req.url());
    });

    // Step 1/2/3: admin shell, Facilities tree, Inventory children.
    // The app boots through /auth/refresh + /auth/me; wait for the hydrated
    // user and a settled admin surface before sampling the sidebar.
    await page.goto('/admin');
    await settleAdminSurface(page);
    await page.waitForTimeout(400);

    const shellDenied = await page.getByText('Access denied', { exact: true }).count() > 0;
    const facilities = page.getByRole('button', { name: /Facilities/ }).first();
    if (await facilities.count()) {
      await facilities.click();
      const inventoryNode = page.getByRole('button', { name: /Inventory/ }).first();
      if (await inventoryNode.count()) await inventoryNode.click();
      await page.waitForTimeout(250);
    }
    const inventoryLinks = await page.locator('a[href*="inventory"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href') || ''));

    console.log(`C7_NAV ${identity.role} shellDenied=${shellDenied} inventoryLinks=${JSON.stringify(inventoryLinks)}`);

    if (identity.platform) {
      for (const child of INVENTORY_CHILDREN) {
        expect(inventoryLinks.some((href) => href.includes(child)),
          `${identity.role} must expose ${child}`).toBeTruthy();
      }
    } else {
      expect(inventoryLinks.filter((href) => href.includes('/admin/inventory')).length,
        `${identity.role} must not expose admin inventory links`).toBe(0);
    }

    // Step 5: admin search palette must not expose inventory commands without
    // platform.admin. Sampled on the same /admin load to avoid an extra reload.
    await page.keyboard.press('Control+k');
    const paletteInput = page.getByPlaceholder('Search users, bookings, organisations, or type a command...');
    const paletteOpened = await paletteInput.count() > 0;
    if (!paletteOpened) {
      console.log(`C7_PALETTE ${identity.role} BLOCKED: no reachable trigger in local build`);
      test.info().annotations.push({
        type: 'C7_PALETTE_NOT_OBSERVABLE',
        description: 'Ctrl+K handler (useGlobalSearch) is not mounted and GlobalSearchBar is unused in the local build.',
      });
    } else {
      await paletteInput.fill('inventory');
      await page.waitForTimeout(700);
      const paletteText = await page.locator('div.fixed.z-\\[101\\]').innerText().catch(() => '');
      const inventoryCommands = ['Stock Levels', 'Warehouses', 'Suppliers', 'Purchase Orders']
        .filter((label) => new RegExp(`\\b${label}\\b`, 'i').test(paletteText));
      console.log(`C7_PALETTE ${identity.role} commands=${JSON.stringify(inventoryCommands)}`);
      if (!identity.platform) {
        expect(inventoryCommands.length, `${identity.role} must have no inventory palette commands`).toBe(0);
      }
    }

    // Step 4: direct URLs.
    await page.goto('/admin/inventory');
    await expect(page.locator('body')).toBeVisible();
    await page.waitForTimeout(900);
    const finalIndex = page.url();
    const deniedIndex = await page.getByText('Access denied', { exact: true }).count() > 0;
    console.log(`C7_DIRECT ${identity.role} path=/admin/inventory final=${finalIndex} denied=${deniedIndex}`);

    await page.goto('/admin/inventory/stock');
    await expect(page.locator('body')).toBeVisible();
    await page.waitForTimeout(900);
    const finalStock = page.url();
    const deniedStock = await page.getByText('Access denied', { exact: true }).count() > 0;
    console.log(`C7_DIRECT ${identity.role} path=/admin/inventory/stock final=${finalStock} denied=${deniedStock}`);

    await page.goto(`/org/${ORG_ID}/inventory`);
    await expect(page.locator('body')).toBeVisible();
    await page.waitForTimeout(900);
    const finalOrg = page.url();
    console.log(`C7_DIRECT ${identity.role} path=/org/${ORG_ID}/inventory final=${finalOrg}`);

    if (identity.platform) {
      expect(finalIndex, 'super_admin /admin/inventory redirect').toContain('/admin/inventory/stock');
      expect(deniedIndex, 'super_admin must render inventory page').toBe(false);
      expect(deniedStock, 'super_admin must render inventory stock page').toBe(false);
    } else {
      expect(finalIndex, `${identity.role} must not reach stock via index`).not.toContain('/admin/inventory/stock');
      expect(deniedIndex, `${identity.role} Access denied on /admin/inventory`).toBe(true);
      expect(deniedStock, `${identity.role} Access denied on /admin/inventory/stock`).toBe(true);
    }

    console.log(`C7_XHR ${identity.role} admin=${JSON.stringify(adminInventoryXhr)} org=${JSON.stringify(orgInventoryXhr)}`);
    if (!identity.platform) {
      expect(adminInventoryXhr.length, `${identity.role} must issue no /admin/inventory/* XHR`).toBe(0);
    }

    await apiContext.dispose();
    await context.close();
  });
}
