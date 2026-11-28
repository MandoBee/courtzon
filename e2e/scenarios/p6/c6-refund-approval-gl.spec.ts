/**
 * C6 — Refund case approval, status update and balanced approval journal.
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3, scenario C6.
 * LOCAL ONLY. The matrix wording "reversal journal" does not match the
 * implemented institution-funded Refund Engine: approval posts Dr 5220 /
 * Cr 2600 and payout posts Dr 2600 / Cr 1120; the original payment and
 * settlement journals are intentionally preserved. This spec proves the
 * approval posting and deliberately does NOT confirm a payout.
 * No payment gateway is called. Fixtures are INSERT-only; rows are left behind.
 */
import { test, expect } from '@playwright/test';
import {
  api,
  credentials,
  db,
  loginContext,
  marker,
  sleep,
  sumColumn,
  unwrapId,
  waitForRows,
  ensureActiveSellerSubscription,
  LOGIN_GAP_MS,
} from './p6-helpers';

// Seller 276002730's local subscription is expired; checkout correctly 409s.
// Use the test org's active product and an INSERT-only active plan.
const SELLER_ORG = 1001130;
const PRODUCT_ID = 349;
const PROVINCE_ID = 3056;
const REFUND_CENTS = 12000;

test.describe('C6 — local refund approval journal', () => {
  test.setTimeout(240_000);

  test('approves a fresh marketplace refund case and posts Dr 5220 / Cr 2600', async () => {
    const env = credentials();
    const buyer = await loginContext(env, 'ORG_ADMIN');
    await sleep(LOGIN_GAP_MS);
    const admin = await loginContext(env, 'SUPER_ADMIN');
    await sleep(LOGIN_GAP_MS);
    const accountant = await loginContext(env, 'ACCOUNTANT');
    await ensureActiveSellerSubscription(SELLER_ORG);

    const tag = marker('C6');
    const address = await api<any>(buyer, 'POST', '/marketplace/addresses', {
      label: tag,
      fullName: 'C6 Tester',
      phone: '01000000000',
      streetAddress: '1 Test Street',
      city: 'Cairo',
      state: 'Cairo',
      provinceId: PROVINCE_ID,
      addressType: 'both',
      isDefault: false,
    });
    expect([200, 201], 'address create').toContain(address.status);
    const addressId = unwrapId(address.data);
    expect(addressId, 'address id').toBeGreaterThan(0);

    await api(buyer, 'DELETE', `/marketplace/cart/${PRODUCT_ID}`);
    const added = await api(buyer, 'POST', '/marketplace/cart', { productId: PRODUCT_ID, quantity: 1 });
    expect([200, 201], 'add to cart').toContain(added.status);

    const placed = await api<any>(buyer, 'POST', '/marketplace/orders', {
      addressId,
      paymentMethod: 'cash',
      notes: tag,
    });
    expect([200, 201], 'cash order').toContain(placed.status);
    const orderId = unwrapId(placed.data);
    expect(orderId, 'fresh order id').toBeGreaterThan(0);

    const transition = await api(admin, 'PUT', `/marketplace/orders/${orderId}/status`, {
      status: 'processing',
      note: tag,
    });
    expect(transition.status, 'order to processing').toBe(200);

    const created = await api<any>(admin, 'POST', '/refunds', {
      domain: 'marketplace',
      sourceType: 'marketplace_order',
      sourceId: orderId,
      originalPaymentId: null,
      organisationId: SELLER_ORG,
      reason: 'C6 local refund approval evidence',
      currency: 'EGP',
      idempotencyKey: `${tag}-CASE`,
      lines: [
        {
          lineType: 'marketplace_order',
          sourceId: orderId,
          canceledValueCents: REFUND_CENTS,
          approvedCents: REFUND_CENTS,
        },
      ],
    });
    expect([200, 201], 'create refund case').toContain(created.status);
    const caseId = unwrapId(created.data);
    const publicId = String(created.data?.public_id ?? created.data?.publicId ?? created.data?.data?.public_id ?? '');
    expect(caseId, 'refund case id').toBeGreaterThan(0);
    expect(publicId, 'refund public id').toMatch(/[0-9a-f-]{20,}/i);

    const approved = await api<any>(accountant, 'POST', `/refunds/${publicId}/approve`, {});
    expect(approved.status, 'approve by public id').toBe(200);

    const [caseRow] = await db<any[]>(
      `SELECT id, status, operational_status, payout_status, approved_by, approved_refund_cents
         FROM refund_cases WHERE id = ?`,
      [caseId],
    );
    expect(caseRow, 'refund case row').toBeTruthy();
    expect(caseRow.status).toBe('PAYOUT_PENDING');
    expect(caseRow.operational_status).toBe('COMPLETED');
    expect(caseRow.payout_status).toBe('PENDING');
    expect(Number(caseRow.approved_by)).toBe(Number(env.C7_ACCOUNTANT_ID));

    const gl = await waitForRows(
      `SELECT g.id, a.code, g.debit, g.credit, g.reference_type, g.reference_id
         FROM general_ledger g LEFT JOIN chart_of_accounts a ON a.id = g.account_id
        WHERE g.reference_id = ? AND g.reference_type LIKE '%refund%'
        ORDER BY g.id`,
      [caseId],
      2,
    );
    const expense = gl.find((r) => r.code === '5220' && Number(r.debit) > 0);
    const payable = gl.find((r) => r.code === '2600' && Number(r.credit) > 0);
    expect(expense, 'Dr 5220 Refund Expense').toBeTruthy();
    expect(payable, 'Cr 2600 Refund Liability').toBeTruthy();
    expect(sumColumn(gl, 'debit'), 'balanced approval journal').toBeCloseTo(sumColumn(gl, 'credit'), 2);
    expect(sumColumn(gl, 'debit')).toBeCloseTo(REFUND_CENTS / 100, 2);

    const [orderAfter] = await db<any[]>('SELECT status FROM orders WHERE id = ?', [orderId]);
    expect(orderAfter.status, 'source order status updated').toBe('cancelled');
  });
});
