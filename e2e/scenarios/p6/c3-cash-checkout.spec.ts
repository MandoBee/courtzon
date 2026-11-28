/**
 * C3 — Marketplace cash checkout, single stock decrement, posting at processing.
 *
 * Authority: docs/release/E2E_SCENARIO_MATRIX.md §3.3, scenario C3.
 * LOCAL ONLY. Card/online checkout is deliberately excluded: no Paymob call is
 * made. The cash path is the authorised offline substitute for the payment leg.
 * Fixtures are INSERT-only; rows are left behind (no cleanup).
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

const ORG_ID = 1001130;
// The old fixture (10000362) belongs to seller 276002730 whose subscription is
// `expired`; checkout correctly rejects it with 409. Use an active test product
// owned by the test org and provision an INSERT-only active plan for it.
const PRODUCT_ID = 349;
const PROVINCE_ID = 3056;

test.describe('C3 — local cash checkout', () => {
  test('creates an unpaid cash order, decrements stock once, and posts a balanced GL on processing', async () => {
    const env = credentials();
    const buyer = await loginContext(env, 'ORG_ADMIN');
    await sleep(LOGIN_GAP_MS);
    const admin = await loginContext(env, 'SUPER_ADMIN');
    await ensureActiveSellerSubscription(ORG_ID);

    const [productBefore] = await db<any[]>('SELECT quantity FROM products WHERE id = ?', [PRODUCT_ID]);
    expect(productBefore, `product ${PRODUCT_ID} fixture`).toBeTruthy();
    const qtyBefore = Number(productBefore.quantity);

    // Checkout requires a seller shipping rate for the delivery province.
    // The test seller has none, so provision an INSERT-only rate when missing.
    const ratesBefore = await api<any>(buyer, 'GET', `/marketplace/seller/shipping-rates?orgId=${ORG_ID}`);
    expect(ratesBefore.status, 'read seller shipping rates').toBe(200);
    const rates = ratesBefore.data?.data ?? ratesBefore.data ?? [];
    const hasRate = (Array.isArray(rates) ? rates : []).some(
      (rate: any) => Number(rate.province_id) === PROVINCE_ID,
    );
    if (!hasRate) {
      const createdRate = await api(buyer, 'POST', '/marketplace/seller/shipping-rates', {
        orgId: ORG_ID,
        provinceId: PROVINCE_ID,
        price: 10,
        estimatedDays: 2,
      });
      expect([200, 201], `create seller shipping rate (status=${createdRate.status})`).toContain(createdRate.status);
    }

    const tag = marker('C3');
    const address = await api<any>(buyer, 'POST', '/marketplace/addresses', {
      label: tag,
      fullName: 'C3 Tester',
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

    // Clear every stale cart line from earlier local runs. Deleting only the
    // target product left a different seller's expired-plan item in the cart,
    // which made checkout fail before this scenario reached the cash path.
    const cartBefore = await api<any>(buyer, 'GET', '/marketplace/cart');
    expect(cartBefore.status, 'read cart').toBe(200);
    for (const item of cartBefore.data?.items ?? []) {
      const removed = await api(buyer, 'DELETE', `/marketplace/cart/${item.product_id}`);
      expect([200, 204], `remove stale cart product ${item.product_id}`).toContain(removed.status);
    }
    const added = await api<any>(buyer, 'POST', '/marketplace/cart', { productId: PRODUCT_ID, quantity: 1 });
    expect([200, 201], 'add to cart').toContain(added.status);

    const placed = await api<any>(buyer, 'POST', '/marketplace/orders', {
      addressId,
      paymentMethod: 'cash',
      notes: tag,
    });
    expect([200, 201], `cash checkout (status=${placed.status}, body=${JSON.stringify(placed.data)})`).toContain(placed.status);
    const orderId = unwrapId(placed.data);
    expect(orderId, 'order id').toBeGreaterThan(0);

    const [orderAtCheckout] = await db<any[]>(
      'SELECT id, status, payment_status, payment_method, total FROM orders WHERE id = ?',
      [orderId],
    );
    expect(orderAtCheckout, 'order row').toBeTruthy();
    // Cash checkout lands directly in `confirmed`; no payment is captured yet.
    expect(orderAtCheckout.status).toBe('confirmed');
    expect(orderAtCheckout.payment_status).toBe('unpaid');
    expect(orderAtCheckout.payment_method).toBe('cash');

    const [productAfter] = await db<any[]>('SELECT quantity FROM products WHERE id = ?', [PRODUCT_ID]);
    expect(Number(productAfter.quantity), 'stock decremented exactly once').toBe(qtyBefore - 1);

    const prePosting = await db<any[]>(
      `SELECT g.id FROM general_ledger g
        WHERE g.reference_id = ? AND g.reference_type LIKE 'marketplace_%'`,
      [orderId],
    );
    expect(prePosting.length, 'no GL posted at cash checkout').toBe(0);

    const transition = await api(admin, 'PUT', `/marketplace/orders/${orderId}/status`, {
      status: 'processing',
      note: tag,
    });
    expect(transition.status, 'transition to processing').toBe(200);

    const posted = await waitForRows(
      `SELECT g.id, g.account_id, a.code, g.debit, g.credit, g.reference_type, g.reference_id
         FROM general_ledger g LEFT JOIN chart_of_accounts a ON a.id = g.account_id
        WHERE g.reference_id = ? AND g.reference_type LIKE 'marketplace_%'`,
      [orderId],
    );
    expect(posted.length).toBeGreaterThan(0);
    expect(sumColumn(posted, 'debit'), 'balanced cash posting').toBeCloseTo(sumColumn(posted, 'credit'), 2);

    const [productFinal] = await db<any[]>('SELECT quantity FROM products WHERE id = ?', [PRODUCT_ID]);
    expect(Number(productFinal.quantity), 'status transition must not decrement stock again').toBe(qtyBefore - 1);
    expect(ORG_ID, 'fixture org').toBeGreaterThan(0);
  });
});
