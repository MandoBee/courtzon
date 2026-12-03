import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PaymobGateway } from '../paymob-gateway.js';

/**
 * B38-R3-A — Paymob outcome classification.
 *
 * Central invariant: only an authoritative provider rejection may be classified
 * as a definitive failure. Timeouts, network errors, 5xx, auth/token failures,
 * malformed responses and provider-pending results are UNKNOWN.
 *
 * No network leaves the process: fetch is stubbed.
 */

let calls: string[] = [];
let intention: () => any;
let auth: () => any;
let order: (url: string) => any;
let transactions: () => any;

function jsonResponse(status: number, body: any) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function throwTransport(message = 'The operation was aborted due to timeout') {
  return () => { throw new Error(message); };
}

function gateway() {
  return new PaymobGateway({
    provider: 'paymob',
    apiKey: 'api-key',
    secretKey: 'secret-key',
    publicKey: 'public-key',
    merchantId: '123',
    hmacSecret: 'hmac',
    sandbox: true,
  });
}

const REQUEST = {
  amount: 100,
  currency: 'EGP',
  referenceId: 55,
  referenceType: 'academy' as const,
  idempotencyKey: 'key-abc-123',
  customerName: 'Test Player',
  customerEmail: 'test@example.test',
  customerPhone: '01000000000',
};

beforeEach(() => {
  calls = [];
  intention = () => jsonResponse(200, { id: 'pi_1', client_secret: 'cs_1', intention_order_id: 9001 });
  auth = () => jsonResponse(200, { token: 'token-1' });
  order = () => jsonResponse(200, { id: 9001, paid: false, status: 'pending' });
  transactions = () => jsonResponse(200, { results: [] });

  vi.stubGlobal('fetch', vi.fn(async (input: any) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/auth/tokens')) return auth();
    if (url.includes('/v1/intention/')) return intention();
    if (url.includes('/api/ecommerce/orders/')) return order(url);
    if (url.includes('/api/acceptance/transactions')) return transactions();
    throw new Error(`Unexpected fetch: ${url}`);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PaymobGateway.charge — outcome classification', () => {
  it('definitive success', async () => {
    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({
      success: true,
      outcome: 'success',
      status: 'pending',
      gatewayReference: '9001',
      clientSecret: 'cs_1',
    });
  });

  it('HTTP 400 is an authoritative validation rejection', async () => {
    intention = () => jsonResponse(400, { detail: 'invalid amount' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'failed', status: 'failed' });
    expect(result.errorMessage).toMatch(/HTTP 400/);
  });

  it('HTTP 422 is an authoritative validation rejection', async () => {
    intention = () => jsonResponse(422, { detail: 'unprocessable' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'failed', status: 'failed' });
  });

  it.each([401, 403, 404, 409])('HTTP %i is unknown — not a definitive failure', async (status) => {
    intention = () => jsonResponse(status, { detail: 'no' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('HTTP 429 (rate limiting) is unknown', async () => {
    intention = () => jsonResponse(429, { detail: 'rate limited' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it.each([500, 502, 503])('HTTP %i is unknown', async (status) => {
    intention = () => jsonResponse(status, { detail: 'server error' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('timeout is unknown', async () => {
    intention = throwTransport();

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
    expect(result.errorMessage).toMatch(/timeout/i);
  });

  it('network failure is unknown', async () => {
    intention = throwTransport('fetch failed: ECONNRESET');

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('a malformed 200 response is unknown (an intention may exist)', async () => {
    intention = () => jsonResponse(200, { id: 'pi_1' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('an intention authentication rejection (401) is unknown', async () => {
    intention = () => jsonResponse(401, { detail: 'invalid credentials' });

    const result = await gateway().charge(REQUEST as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });
});

describe('PaymobGateway.getTransactionStatus — reference safety', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['whitespace', '   '],
  ])('never calls the provider for a %s reference', async (_label, ref) => {
    const result = await gateway().getTransactionStatus(ref as any, null as any);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
    expect(result.errorMessage).toMatch(/missing gateway reference/i);
    expect(calls).toEqual([]);
  });

  it('valid reference + provider-paid order is a definitive success', async () => {
    order = () => jsonResponse(200, { id: 9001, paid: true });

    const result = await gateway().getTransactionStatus('9001');

    expect(result).toMatchObject({ success: true, outcome: 'success', status: 'paid' });
    expect(calls.some((url) => url.endsWith('/api/ecommerce/orders/9001'))).toBe(true);
  });

  it('valid reference + provider-failed order is a definitive failure', async () => {
    order = () => jsonResponse(200, { id: 9001, payment_status: 'failed' });

    const result = await gateway().getTransactionStatus('9001');

    expect(result).toMatchObject({ success: false, outcome: 'failed', status: 'failed' });
  });

  it('valid reference + provider-pending order is not a failure', async () => {
    order = () => jsonResponse(200, { id: 9001, paid: false, status: 'pending' });

    const result = await gateway().getTransactionStatus('9001');

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('trims the reference before the provider lookup', async () => {
    order = () => jsonResponse(200, { id: 9001, paid: true });

    await gateway().getTransactionStatus('  9001  ');

    expect(calls.some((url) => url.endsWith('/api/ecommerce/orders/9001'))).toBe(true);
    expect(calls.some((url) => url.includes('%20'))).toBe(false);
  });

  it('order 404 with a valid order id correlates via merchant_order_id (paid)', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [
        { id: 1, success: false, pending: true, order: { merchant_order_id: 'order_999_abc' } },
        { id: 2, success: true, order: { merchant_order_id: 'order_55_abc' } },
      ],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: true, outcome: 'success', status: 'paid' });
  });

  it('order 404 with a valid order id never attributes an unrelated transaction', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [{ id: 1, success: true, order: { merchant_order_id: 'order_999_abc' } }],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('order 404 never matches a different order whose id extends the same prefix', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [
        { id: 1, success: false, pending: false, order: { merchant_order_id: 'order_55_failed' } },
        { id: 2, success: true, order: { merchant_order_id: 'order_555_paid' } },
      ],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: false, outcome: 'failed', status: 'failed' });
    expect(result.transactionId).toBe('1');
  });

  it('B38-R3-C: a paid retry wins over an earlier failed attempt (never the first item)', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [
        { id: 1, success: false, pending: false, order: { merchant_order_id: 'order_55_old' } },
        { id: 2, success: true, order: { merchant_order_id: 'order_55_retry' } },
      ],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: true, outcome: 'success', status: 'paid' });
    expect(result.transactionId).toBe('2');
  });

  it('B38-R3-C: a pending retry is not reported as a definitive failure', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [
        { id: 1, success: false, pending: false, order: { merchant_order_id: 'order_55_old' } },
        { id: 2, success: false, pending: true, order: { merchant_order_id: 'order_55_new' } },
      ],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('B38-R3-C: all correlated attempts failed → definitive failure', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [
        { id: 1, success: false, pending: false, order: { merchant_order_id: 'order_55_a' } },
        { id: 2, success: false, pending: false, order: { merchant_order_id: 'order_55_b' } },
      ],
    });

    const result = await gateway().getTransactionStatus('intention-ref', 55);

    expect(result).toMatchObject({ success: false, outcome: 'failed', status: 'failed' });
  });

  it('order 404 without an order id never falls back to the first transaction', async () => {
    order = () => jsonResponse(404, { detail: 'not found' });
    transactions = () => jsonResponse(200, {
      results: [{ id: 1, success: true, order: { merchant_order_id: 'order_999_abc' } }],
    });

    const result = await gateway().getTransactionStatus('ms_123_1700000000000');

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
    expect(calls.some((url) => url.includes('/api/acceptance/transactions'))).toBe(false);
  });

  it('order 500 is unknown and does not query the transaction list', async () => {
    order = () => jsonResponse(500, { detail: 'server error' });

    const result = await gateway().getTransactionStatus('9001', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
    expect(calls.some((url) => url.includes('/api/acceptance/transactions'))).toBe(false);
  });

  it('order 401 is unknown', async () => {
    order = () => jsonResponse(401, { detail: 'unauthorized' });

    const result = await gateway().getTransactionStatus('9001', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });

  it('a provider timeout during status lookup is unknown', async () => {
    order = throwTransport();

    const result = await gateway().getTransactionStatus('9001', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
    expect(result.errorMessage).toMatch(/unknown/i);
  });

  it('auth failure during status lookup is unknown', async () => {
    auth = () => jsonResponse(503, { detail: 'unavailable' });

    const result = await gateway().getTransactionStatus('9001', 55);

    expect(result).toMatchObject({ success: false, outcome: 'unknown', status: 'pending' });
  });
});
