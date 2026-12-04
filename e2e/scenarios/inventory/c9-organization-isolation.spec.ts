/**
 * C9 — Organisation isolation (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3a, scenario C9.
 * Uses the same local-only credential file override as C7/C8. API checks are
 * GET-only; browser checks open a denied organisation URL and assert that no
 * organisation data is rendered or requested.
 */
import { test, expect, request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { assertSessionWriteAllowed, guardedLogin } from '../../helpers/session-gate';

const ENV_PATH = process.env.C7_ENV_PATH || '.env.c7.local';
const API = process.env.BACKEND_URL || 'http://localhost:3000';
const FRONT = process.env.FRONTEND_URL || 'http://localhost:5173';
const ORG_A = '1001130';
const ORG_B = '1001131';
const MISSING_ORG = '999999999';
const ROLE_GAP_MS = 25_000;

const ORG_ENDPOINTS = [
  'access', 'stock', 'variants/search', 'stock/logs',
  'stock-transfers', 'warehouses', 'suppliers', 'purchase-orders',
];

const IDENTITIES = [
  { role: 'org-admin', key: 'ORG_ADMIN', own: ORG_A, other: ORG_B },
  { role: 'marketplace-manager', key: 'MARKETPLACE_MANAGER', own: ORG_A, other: ORG_B },
  { role: 'accountant', key: 'ACCOUNTANT', own: ORG_A, other: ORG_B },
  { role: 'receptionist', key: 'RECEPTIONIST', own: ORG_A, other: ORG_B },
  { role: 'auditor', key: 'AUDITOR', own: null, other: ORG_B },
  { role: 'read-only-admin', key: 'READ_ONLY_ADMIN', own: null, other: ORG_B },
  { role: 'shop2-org-admin', key: 'SHOP2', own: ORG_B, other: ORG_A },
] as const;

function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

test('C9 — cross-organisation API and UI isolation', async ({ browser }) => {
  test.setTimeout(900_000);
  const env = credentials();
  const summary: Record<string, unknown> = {};

  for (let i = 0; i < IDENTITIES.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, ROLE_GAP_MS));
    const identity = IDENTITIES[i];
    const phone = env[`C7_${identity.key}_PHONE`];
    const password = env[`C7_${identity.key}_PASSWORD`];
    const expectedId = Number(env[`C7_${identity.key}_ID`]);
    expect(phone, `credential config for ${identity.role}`).toBeTruthy();
    expect(password, `credential config for ${identity.role}`).toBeTruthy();

    const ctx = await request.newContext({ baseURL: API });
    try {
      // B-02: gate the session write before the transport is invoked.
      const login = await guardedLogin(ctx, { phoneNumber: phone, password, countryCode: '+20' });
      expect(login.status(), `login for ${identity.role}`).toBe(200);
      const body = await login.json();
      expect(Number(body.user?.id ?? body.data?.user?.id), `actor id for ${identity.role}`).toBe(expectedId);

      const statuses: Record<string, number> = {};
      for (const suffix of ORG_ENDPOINTS) {
        const res = await ctx.get(`/org/${identity.other}/inventory/${suffix}`);
        statuses[suffix] = res.status();
        expect(res.status(), `${identity.role} cross-org ${suffix}`).toBe(403);
        const payload = await res.json().catch(() => ({}));
        expect(payload.message, `${identity.role} cross-org ${suffix} message`).toBe('You do not have access to this organisation');
        expect(payload.data, `${identity.role} cross-org ${suffix} must not disclose rows`).toBeUndefined();
        expect(payload.total, `${identity.role} cross-org ${suffix} must not disclose total`).toBeUndefined();
        expect(payload.permissions, `${identity.role} cross-org ${suffix} must not disclose permissions`).toBeUndefined();
      }

      if (identity.own) {
        const own = await ctx.get(`/org/${identity.own}/inventory/access`);
        expect(own.status(), `${identity.role} own organisation access`).toBe(200);
      }
      summary[identity.role] = { otherStatuses: statuses, ownAccess: identity.own ? 200 : 'n/a' };
      console.log(`C9_ROLE ${identity.role} actorId=${expectedId} crossOrgStatuses=${JSON.stringify(statuses)} ownOrg=${identity.own || 'none'}`);
    } finally {
      await ctx.dispose();
    }
  }

  // Controls: authenticated request to a non-existent organisation, and
  // unauthenticated request to an existing organisation.
  const probe = await request.newContext({ baseURL: API });
  // B-02: gate the session write before the transport is invoked.
  const saLogin = await guardedLogin(probe, {
    phoneNumber: env.C7_SUPER_ADMIN_PHONE,
    password: env.C7_SUPER_ADMIN_PASSWORD,
    countryCode: '+20',
  });
  expect(saLogin.status(), 'super_admin login for missing-org control').toBe(200);
  const missing = await probe.get(`/org/${MISSING_ORG}/inventory/access`);
  expect(missing.status(), 'non-existent organisation control').toBe(403);
  expect((await missing.json()).message).toBe('Organisation not found');
  const anon = await request.newContext({ baseURL: API });
  const unauth = await anon.get(`/org/${ORG_A}/inventory/access`);
  expect(unauth.status(), 'unauthenticated control').toBe(401);
  expect((await unauth.json()).message).toBe('Missing or invalid token');
  await anon.dispose();
  await probe.dispose();
  console.log(`C9_CONTROLS missing=${missing.status()} unauthenticated=${unauth.status()}`);

  // Browser denial surface for two org roles, with no cross-org data request.
  for (const key of ['ORG_ADMIN', 'RECEPTIONIST']) {
    const ctx = await request.newContext({ baseURL: API });
    // B-02: gate the session write before the transport is invoked.
    const login = await guardedLogin(ctx, {
      phoneNumber: env[`C7_${key}_PHONE`],
      password: env[`C7_${key}_PASSWORD`],
      countryCode: '+20',
    });
    expect(login.status(), `browser login ${key}`).toBe(200);
    const state = await ctx.storageState();
    // B-03: policy is evaluated before the SPA boot refresh can write.
    assertSessionWriteAllowed('refresh');
    const browserContext = await browser.newContext({ baseURL: FRONT });
    await browserContext.addCookies(state.cookies);
    const page = await browserContext.newPage();
    const dataEndpoints = ['stock', 'variants/search', 'stock/logs', 'stock-transfers', 'warehouses', 'suppliers', 'purchase-orders'];
    const crossOrgDataXhr: string[] = [];
    const accessChecks: number[] = [];
    page.on('response', (res) => {
      const url = res.url();
      if (!url.includes(`/org/${ORG_B}/inventory/`)) return;
      if (url.includes('/inventory/access')) {
        accessChecks.push(res.status());
        return;
      }
      if (dataEndpoints.some((suffix) => url.includes(`/inventory/${suffix}`))) crossOrgDataXhr.push(url);
    });
    await page.goto(`/org/${ORG_B}/inventory`);
    await page.waitForTimeout(1500);
    const finalUrl = page.url();
    const bodyText = await page.locator('body').innerText();
    const denied = /Access denied|do not have access|Organisation not found|You do not have access/i.test(bodyText);
    expect(denied || !finalUrl.includes(`/org/${ORG_B}/inventory`), `${key} must show denial or redirect`).toBe(true);
    expect(bodyText, `${key} must not render other organisation name`).not.toContain('Shop 2');
    expect(crossOrgDataXhr, `${key} must not request other-organisation inventory data`).toEqual([]);
    expect(accessChecks.length, `${key} should perform an organisation access check`).toBeGreaterThan(0);
    expect(accessChecks.every((status) => status === 403), `${key} access checks must be denied`).toBe(true);
    console.log(`C9_BROWSER ${key} final=${finalUrl} deniedSurface=${denied} accessChecks=${JSON.stringify(accessChecks)} dataXhr=${crossOrgDataXhr.length}`);
    await browserContext.close();
    await ctx.dispose();
  }

  console.log('C9_SUMMARY ' + JSON.stringify(summary));
});
