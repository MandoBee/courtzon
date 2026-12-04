/**
 * C12 — Inventory write-operation denial and safety controls (LOCAL ONLY).
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3a / C12 and the Wave 2
 * owner authorization. Target is EXPLICITLY the approved local test database
 * `courtzon_v3 @ 127.0.0.1:3307` (never Live). Inspected tables:
 * `product_variants`, `inventory_logs`, `stock_transfers`, `suppliers`,
 * `warehouses`, `purchase_orders`, `purchase_order_items`, `audit_logs`.
 *
 * Only DENIED writes are submitted, plus validation-only positive controls
 * that fail before any INSERT/UPDATE. A precise before/after snapshot proves
 * no business or audit row changed.
 */
import { test, expect, request } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { guardedLogin } from '../../helpers/session-gate';
import { guardedWrite } from '../../helpers/write-transport';
import { fileURLToPath } from 'node:url';
import { query, close } from '../../helpers/database';

const ENV_PATH = process.env.C7_ENV_PATH || fileURLToPath(new URL('../../../.env.c7.local', import.meta.url));
const API = process.env.BACKEND_URL || 'http://localhost:3000';
const ORG_ID = 1001130;
const TRANSFER_ID = 999999999; // non-existent: a broken guard must not touch the real pending transfer
const ROLE_GAP_MS = 30_000;

const ORG_WRITES: Array<{ label: string; path: string; body: unknown }> = [
  { label: 'stock.adjust', path: `/org/${ORG_ID}/inventory/stock/adjust`, body: {} },
  { label: 'stock.transfer', path: `/org/${ORG_ID}/inventory/stock/transfer`, body: {} },
  { label: 'transfer.complete', path: `/org/${ORG_ID}/inventory/stock-transfers/${TRANSFER_ID}/complete`, body: {} },
  { label: 'transfer.cancel', path: `/org/${ORG_ID}/inventory/stock-transfers/${TRANSFER_ID}/cancel`, body: {} },
  { label: 'warehouse.create', path: `/org/${ORG_ID}/inventory/warehouses`, body: {} },
  { label: 'supplier.create', path: `/org/${ORG_ID}/inventory/suppliers`, body: {} },
  { label: 'purchase-order.create', path: `/org/${ORG_ID}/inventory/purchase-orders`, body: {} },
];

const ADMIN_WRITES: Array<{ label: string; path: string }> = [
  { label: 'admin.stock.adjust', path: `/admin/inventory/stock/adjust?orgId=${ORG_ID}` },
  { label: 'admin.stock.transfer', path: `/admin/inventory/stock/transfer?orgId=${ORG_ID}` },
  { label: 'admin.warehouse.create', path: `/admin/inventory/warehouses?orgId=${ORG_ID}` },
  { label: 'admin.supplier.create', path: `/admin/inventory/suppliers?orgId=${ORG_ID}` },
  { label: 'admin.purchase-order.create', path: `/admin/inventory/purchase-orders?orgId=${ORG_ID}` },
];

const INVENTORY_AUDIT_ACTIONS = [
  'STOCK.ADJUST', 'STOCK_TRANSFER.CREATE', 'STOCK_TRANSFER.COMPLETE',
  'STOCK_TRANSFER.CANCEL', 'WAREHOUSE.CREATE', 'SUPPLIER.CREATE',
  'PURCHASE_ORDER.CREATE',
];

const ROLES = [
  { role: 'super_admin', key: 'SUPER_ADMIN', kind: 'control' },
  { role: 'accountant', key: 'ACCOUNTANT', kind: 'member-no-capability' },
  { role: 'receptionist', key: 'RECEPTIONIST', kind: 'member-no-capability' },
  { role: 'marketplace-manager', key: 'MARKETPLACE_MANAGER', kind: 'partial' },
  { role: 'auditor', key: 'AUDITOR', kind: 'non-member' },
  { role: 'read-only-admin', key: 'READ_ONLY_ADMIN', kind: 'non-member' },
] as const;

function credentials(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

async function snapshot(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const grab = async (label: string, sql: string, params: unknown[] = []) => {
    const [rows] = await query<any[]>(sql, params);
    out[label] = JSON.stringify(rows);
  };
  await grab('variants', `SELECT pv.id, pv.quantity, pv.updated_at
    FROM product_variants pv JOIN products p ON p.id = pv.product_id
    WHERE p.seller_id = ? ORDER BY pv.id`, [ORG_ID]);
  await grab('inventory_logs', 'SELECT COUNT(*) AS n, COALESCE(MAX(id),0) AS max_id FROM inventory_logs');
  await grab('stock_transfers', 'SELECT id, variant_id, from_warehouse_id, to_warehouse_id, quantity, status, completed_at FROM stock_transfers ORDER BY id');
  await grab('warehouses', 'SELECT id, organisation_id, name, status FROM warehouses WHERE organisation_id = ? ORDER BY id', [ORG_ID]);
  await grab('suppliers', 'SELECT id, organisation_id, name, status FROM suppliers WHERE organisation_id = ? ORDER BY id', [ORG_ID]);
  await grab('purchase_orders', 'SELECT id, organisation_id, status, total_cost FROM purchase_orders WHERE organisation_id = ? ORDER BY id', [ORG_ID]);
  await grab('purchase_order_items', `SELECT i.id, i.purchase_order_id, i.variant_id, i.quantity, i.unit_cost, i.received_qty
    FROM purchase_order_items i JOIN purchase_orders po ON po.id = i.purchase_order_id
    WHERE po.organisation_id = ? ORDER BY i.id`, [ORG_ID]);
  await grab('audit_logs', `SELECT COUNT(*) AS n, COALESCE(MAX(id),0) AS max_id FROM audit_logs
    WHERE action IN (${INVENTORY_AUDIT_ACTIONS.map(() => '?').join(',')})`, INVENTORY_AUDIT_ACTIONS);
  return out;
}

function assertNoDisclosure(status: number, body: any, context: string) {
  if (status !== 403) return;
  expect(body?.data, `${context}: 403 must carry no inventory rows`).toBeUndefined();
  expect(body?.total, `${context}: 403 must carry no row count`).toBeUndefined();
  expect(body?.permissions, `${context}: 403 must carry no capabilities`).toBeUndefined();
}

test('C12 — denied inventory writes leave the database and audit trail unchanged', async () => {
  test.setTimeout(900_000);
  const env = credentials();
  const before = await snapshot();
  const evidence: Record<string, string[]> = {};

  try {
    for (let i = 0; i < ROLES.length; i++) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, ROLE_GAP_MS));
      const { role, key, kind } = ROLES[i];
      const ctx = await request.newContext({ baseURL: API });
      try {
        // B-03: session write is gated before the transport is invoked.
        const login = await guardedLogin(ctx, {
          phoneNumber: env[`C7_${key}_PHONE`],
          password: env[`C7_${key}_PASSWORD`],
          countryCode: '+20',
        });
        expect(login.status(), `login ${role}`).toBe(200);
        const loginBody = await login.json();
        expect(Number(loginBody.user?.id ?? loginBody.data?.user?.id), `actor id ${role}`).toBe(Number(env[`C7_${key}_ID`]));

        const lines: string[] = [];
        if (kind === 'control') {
          // Positive control: routes are alive and capability checks pass; the
          // handlers reject the empty body BEFORE any SQL (400 VALIDATION_ERROR).
          for (const path of [
            '/admin/inventory/stock/adjust',
            '/admin/inventory/stock/transfer',
            '/admin/inventory/purchase-orders',
          ]) {
            // B-03: gate before the write transport.
            const res = await guardedWrite(ctx, 'POST', `${path}?orgId=${ORG_ID}`, { data: {} });
            expect(res.status(), `${role} validation control ${path}`).toBe(400);
            lines.push(`${path}=400(VALIDATION)`);
          }
          const access = await ctx.get(`/org/${ORG_ID}/inventory/access`);
          expect(access.status(), `${role} org access control`).toBe(200);
          const accessBody = await access.json();
          const accessData = accessBody?.data ?? accessBody;
          expect(Array.isArray(accessData.permissions) && accessData.permissions.length === 15, '15 capabilities').toBe(true);
          lines.push('org.access=200(15)');
        } else {
          const orgMessage = kind === 'non-member'
            ? 'You do not have access to this organisation'
            : 'Insufficient Inventory permissions for this organisation';
          const denyOrg = kind === 'partial'
            ? ORG_WRITES.filter((w) => w.label === 'supplier.create' || w.label === 'purchase-order.create')
            : ORG_WRITES;
          for (const w of denyOrg) {
            // B-03: gate before the write transport.
            const res = await guardedWrite(ctx, 'POST', w.path, { data: w.body });
            const body = await res.json().catch(() => ({}));
            expect(res.status(), `${role} ${w.label}`).toBe(403);
            expect(body.message, `${role} ${w.label} message`).toBe(orgMessage);
            assertNoDisclosure(res.status(), body, `${role} ${w.label}`);
            lines.push(`org.${w.label}=403`);
          }
          for (const w of ADMIN_WRITES) {
            // B-03: gate before the write transport.
            const res = await guardedWrite(ctx, 'POST', w.path, { data: {} });
            const body = await res.json().catch(() => ({}));
            expect(res.status(), `${role} ${w.label}`).toBe(403);
            expect(body.message, `${role} ${w.label} message`).toBe('Platform administrator access required');
            assertNoDisclosure(res.status(), body, `${role} ${w.label}`);
            lines.push(`${w.label}=403`);
          }
        }
        evidence[role] = lines;
        console.log(`C12_ROLE ${role} kind=${kind} ${lines.join(' ')}`);
      } finally {
        await ctx.dispose();
      }
    }

    const after = await snapshot();
    for (const table of Object.keys(before)) {
      expect(after[table], `${table} must be byte-identical after denied writes`).toBe(before[table]);
    }
    console.log(`C12_DB_UNCHANGED tables=${Object.keys(before).length}`);
    console.log('C12_EVIDENCE ' + JSON.stringify(evidence));
  } finally {
    await close();
  }
});
