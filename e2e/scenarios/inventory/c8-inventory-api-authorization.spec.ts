/**
 * C8 — Inventory API authorization matrix across the seven roles (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §A3.3a, scenario C8 (GET only).
 * Reuses the seven C7 identities from the git-ignored `.env.c7.local` file.
 * No credential value is written to logs or annotations.
 *
 * This suite is deliberately a single test that loops the roles sequentially:
 * the backend applies a shared 100 req/min authenticated bucket per client IP,
 * so parallel tests would trip 429 and invalidate the matrix.
 */
import { test, expect, request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { guardedLogin } from '../../helpers/session-gate';

const ENV_PATH = process.env.C7_ENV_PATH || fileURLToPath(new URL('../../../.env.c7.local', import.meta.url));
const API = process.env.BACKEND_URL || 'http://localhost:3000';
const ORG_ID = '1001130'; // "Shop 1" — 11 variant rows (read-only DB baseline)
const OTHER_ORG_ID = '6'; // "Padel Edge" — existing org used for the isolation control
const ROLE_GAP_MS = 30_000; // hold well below the shared 100/min authenticated bucket

const ORG_ENDPOINTS = [
  ['access', 'access'],
  ['stock', 'stock'],
  ['variants/search', 'variants/search'],
  ['stock/logs', 'stock/logs'],
  ['stock-transfers', 'stock-transfers'],
  ['warehouses', 'warehouses'],
  ['suppliers', 'suppliers'],
  ['purchase-orders', 'purchase-orders'],
] as const;

const ADMIN_ENDPOINTS = [
  ['stock', 'stock'],
  ['warehouses', 'warehouses'],
  ['suppliers', 'suppliers'],
  ['purchase-orders', 'purchase-orders'],
  ['organisations', 'organisations'],
] as const;

const IDENTITIES = [
  { role: 'super_admin', key: 'SUPER_ADMIN' },
  { role: 'org-admin', key: 'ORG_ADMIN' },
  { role: 'marketplace-manager', key: 'MARKETPLACE_MANAGER' },
  { role: 'accountant', key: 'ACCOUNTANT' },
  { role: 'receptionist', key: 'RECEPTIONIST' },
  { role: 'auditor', key: 'AUDITOR' },
  { role: 'read-only-admin', key: 'READ_ONLY_ADMIN' },
] as const;

type OrgEndpointKey = (typeof ORG_ENDPOINTS)[number][0];
type AdminEndpointKey = (typeof ADMIN_ENDPOINTS)[number][0];

function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

interface Probe {
  status: number;
  message?: string;
  total?: number;
  rowCount?: number;
  sampleSkus?: string[];
  capabilityCount?: number;
  capabilities?: string[];
  isPlatformAdmin?: boolean;
  bodyKeys?: string[];
}

/** Summarise a response into compact, non-sensitive evidence. */
function summarise(status: number, body: any): Probe {
  const out: Probe = { status, bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [] };
  const payload = body?.data ?? body;
  if (body?.message) out.message = String(body.message);
  if (payload && typeof payload === 'object') {
    if (Array.isArray(payload.permissions)) {
      out.capabilities = payload.permissions.map(String);
      out.capabilityCount = payload.permissions.length;
    }
    if (payload.isPlatformAdmin !== undefined) out.isPlatformAdmin = Boolean(payload.isPlatformAdmin);
  }
  // Paged list handlers return `{ data: rows, total, page, limit }`.
  const rows = Array.isArray(body?.data) ? body.data : Array.isArray(payload?.data) ? payload.data : undefined;
  if (rows) {
    out.rowCount = rows.length;
    out.sampleSkus = rows.slice(0, 3).map((r: any) => String(r?.sku ?? r?.id ?? ''));
  }
  if (body?.total !== undefined) out.total = Number(body.total);
  else if (payload?.total !== undefined) out.total = Number(payload.total);
  return out;
}

/** A denial must not leak organisation or inventory data. */
function assertNoDisclosure(probe: Probe, context: string) {
  if (probe.status !== 403) return;
  expect(probe.sampleSkus, `${context}: 403 body must carry no inventory rows`).toBeUndefined();
  expect(probe.total, `${context}: 403 body must carry no row count`).toBeUndefined();
  expect(probe.capabilities, `${context}: 403 body must carry no capabilities`).toBeUndefined();
}

test('C8 — Inventory API authorization matrix (7 roles x 13 GET endpoints)', async () => {
  test.setTimeout(600_000);
  const env = credentials();
  const matrix: Record<string, Record<string, Probe>> = {};
  const crossOrg: Record<string, Probe> = {};

  for (let i = 0; i < IDENTITIES.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, ROLE_GAP_MS));
    const { role, key } = IDENTITIES[i];
    const phone = env[`C7_${key}_PHONE`];
    const password = env[`C7_${key}_PASSWORD`];
    const expectedId = Number(env[`C7_${key}_ID`]);
    expect(phone, `credential config for ${role}`).toBeTruthy();
    expect(password, `credential config for ${role}`).toBeTruthy();

    const ctx = await request.newContext({ baseURL: API });
    try {
      // B-02: gate the session write before the transport is invoked.
      const login = await guardedLogin(ctx, { phoneNumber: phone, password, countryCode: '+20' });
      expect(login.status(), `login status for ${role}`).toBe(200);
      const loginBody = await login.json();
      const actorId = Number(loginBody.user?.id ?? loginBody.data?.user?.id);
      expect(actorId, `authenticated actor id for ${role}`).toBe(expectedId);

      const roleMatrix: Record<string, Probe> = {};
      for (const [label, suffix] of ORG_ENDPOINTS) {
        const res = await ctx.get(`/org/${ORG_ID}/inventory/${suffix}`);
        const probe = summarise(res.status(), await res.json().catch(() => ({})));
        roleMatrix[`org.${label}`] = probe;
        assertNoDisclosure(probe, `${role} org.${label}`);
      }
      // Platform surface is legacy `?orgId=` scoped; super_admin needs the selector.
      for (const [label, suffix] of ADMIN_ENDPOINTS) {
        const res = await ctx.get(`/admin/inventory/${suffix}?orgId=${ORG_ID}`);
        const probe = summarise(res.status(), await res.json().catch(() => ({})));
        roleMatrix[`admin.${label}`] = probe;
        assertNoDisclosure(probe, `${role} admin.${label}`);
      }
      matrix[role] = roleMatrix;

      // Supplementary, read-only isolation control (user-requested): an existing
      // organisation the test identities do not belong to.
      const cross = await ctx.get(`/org/${OTHER_ORG_ID}/inventory/access`);
      crossOrg[role] = summarise(cross.status(), await cross.json().catch(() => ({})));
      assertNoDisclosure(crossOrg[role], `${role} cross-org access`);
      console.log(
        `C8_ROLE ${role} actorId=${actorId} ` +
          `orgStatuses=${JSON.stringify(Object.fromEntries(Object.entries(roleMatrix).filter(([k]) => k.startsWith('org.')).map(([k, v]) => [k, v.status])))} ` +
          `adminStatuses=${JSON.stringify(Object.fromEntries(Object.entries(roleMatrix).filter(([k]) => k.startsWith('admin.')).map(([k, v]) => [k, v.status])))} ` +
          `capabilities=${roleMatrix['org.access'].capabilityCount ?? 'n/a'} ` +
          `isPlatformAdmin=${roleMatrix['org.access'].isPlatformAdmin ?? 'n/a'} ` +
          `stockTotal=${roleMatrix['org.stock'].total ?? 'n/a'} ` +
          `crossOrgStatus=${crossOrg[role].status}`,
      );
    } finally {
      await ctx.dispose();
    }
  }

  // Unauthenticated control.
  const anon = await request.newContext({ baseURL: API });
  const anonRes = await anon.get(`/org/${ORG_ID}/inventory/access`);
  crossOrg.unauthenticated = summarise(anonRes.status(), await anonRes.json().catch(() => ({})));
  await anon.dispose();

  console.log('C8_MATRIX ' + JSON.stringify({
    capabilities: Object.fromEntries(Object.entries(matrix).map(([r, m]) => [r, m['org.access'].capabilityCount ?? (m['org.access'].status === 403 ? '403' : 'unknown')])),
    stockTotals: Object.fromEntries(Object.entries(matrix).map(([r, m]) => [r, m['org.stock'].total ?? m['org.stock'].status])),
    crossOrg: Object.fromEntries(Object.entries(crossOrg).map(([r, p]) => [r, p.status])),
  }));

  // ── Assertions against E2E_SCENARIO_MATRIX.md §C8 expected result ─────────
  const ALLOW = 200;
  const DENY = 403;
  const expected: Record<string, {
    caps: number | null;
    platform: boolean | null;
    org: Record<OrgEndpointKey, number>;
    admin: Record<AdminEndpointKey, number>;
  }> = {
    super_admin: {
      caps: 15, platform: true,
      org: { access: ALLOW, stock: ALLOW, 'variants/search': ALLOW, 'stock/logs': ALLOW, 'stock-transfers': ALLOW, warehouses: ALLOW, suppliers: ALLOW, 'purchase-orders': ALLOW },
      admin: { stock: ALLOW, warehouses: ALLOW, suppliers: ALLOW, 'purchase-orders': ALLOW, organisations: ALLOW },
    },
    'org-admin': {
      caps: 15, platform: false,
      org: { access: ALLOW, stock: ALLOW, 'variants/search': ALLOW, 'stock/logs': ALLOW, 'stock-transfers': ALLOW, warehouses: ALLOW, suppliers: ALLOW, 'purchase-orders': ALLOW },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
    'marketplace-manager': {
      caps: 9, platform: false,
      org: { access: ALLOW, stock: ALLOW, 'variants/search': ALLOW, 'stock/logs': ALLOW, 'stock-transfers': ALLOW, warehouses: ALLOW, suppliers: DENY, 'purchase-orders': DENY },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
    accountant: {
      caps: 6, platform: false,
      org: { access: ALLOW, stock: ALLOW, 'variants/search': ALLOW, 'stock/logs': ALLOW, 'stock-transfers': ALLOW, warehouses: ALLOW, suppliers: DENY, 'purchase-orders': DENY },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
    receptionist: {
      caps: 3, platform: false,
      org: { access: ALLOW, stock: ALLOW, 'variants/search': ALLOW, 'stock/logs': DENY, 'stock-transfers': ALLOW, warehouses: ALLOW, suppliers: DENY, 'purchase-orders': DENY },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
    auditor: {
      caps: null, platform: null,
      org: { access: DENY, stock: DENY, 'variants/search': DENY, 'stock/logs': DENY, 'stock-transfers': DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
    'read-only-admin': {
      caps: null, platform: null,
      org: { access: DENY, stock: DENY, 'variants/search': DENY, 'stock/logs': DENY, 'stock-transfers': DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY },
      admin: { stock: DENY, warehouses: DENY, suppliers: DENY, 'purchase-orders': DENY, organisations: DENY },
    },
  };

  for (const identity of IDENTITIES) {
    const exp = expected[identity.role];
    const actual = matrix[identity.role];
    expect(actual, `matrix captured for ${identity.role}`).toBeTruthy();
    for (const [label, suffix] of ORG_ENDPOINTS) {
      expect(actual[`org.${label}`].status, `${identity.role} GET /org/.../${suffix}`).toBe(exp.org[label]);
    }
    for (const [label, suffix] of ADMIN_ENDPOINTS) {
      expect(actual[`admin.${label}`].status, `${identity.role} GET /admin/inventory/${suffix}`).toBe(exp.admin[label]);
    }
    if (exp.caps !== null) {
      expect(actual['org.access'].capabilityCount, `${identity.role} capability count`).toBe(exp.caps);
      expect(actual['org.access'].isPlatformAdmin, `${identity.role} isPlatformAdmin`).toBe(exp.platform);
    }
  }

  // Only super_admin may see the platform surface, and cross-org must be denied
  // for every non-platform role.
  for (const identity of IDENTITIES) {
    if (identity.role === 'super_admin') continue;
    expect(crossOrg[identity.role].status, `${identity.role} cross-organisation access`).toBe(DENY);
  }
  expect(crossOrg.unauthenticated.status, 'unauthenticated access').toBe(401);

  // Organisation scoping: all authorised roles see the same non-zero stock total.
  const authorised = ['super_admin', 'org-admin', 'marketplace-manager', 'accountant', 'receptionist'];
  const totals = authorised.map((r) => matrix[r]['org.stock'].total);
  expect(totals.every((t) => typeof t === 'number' && t > 0), `stock totals for authorised roles: ${JSON.stringify(totals)}`).toBe(true);
  expect(new Set(totals).size, `all authorised roles must see the same organisation-scoped total: ${JSON.stringify(totals)}`).toBe(1);
});
