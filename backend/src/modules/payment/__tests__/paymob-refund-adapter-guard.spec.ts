import { describe, it, expect, vi, afterEach } from 'vitest';
import { PaymobGateway } from '../../../shared/services/gateway/paymob-gateway.js';
import type { GatewayConfig } from '../../../shared/services/gateway/payment-gateway.types.js';

/**
 * PY-01-A — Paymob refund transaction-id validation (adapter, mock-only).
 *
 * The adapter must reject an invalid transaction id BEFORE requesting an auth
 * token, must never transmit `transaction_id: null`, and must keep the existing
 * `RefundResult` failure shape (no throw) so the refund service's explicit-
 * refusal path (arm clear + retryable conflict) is unchanged.
 *
 * No network leaves the process: `fetch` is stubbed.
 */

const BASE = 'https://accept.paymob.com';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function buildGateway(): PaymobGateway {
  const config: GatewayConfig = {
    provider: 'paymob',
    apiKey: 'test-api-key',
    secretKey: 'test-secret-key',
    publicKey: 'test-public-key',
    merchantId: '5663993',
    hmacSecret: 'test-hmac',
    sandbox: true,
  };
  return new PaymobGateway(config);
}

type Captured = { url: string; body?: any };

function stubPaymob(overrides: { refundStatus?: number; refundBody?: unknown; throwOnRefund?: boolean } = {}) {
  const calls: Captured[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? '');
    let body: any;
    try { body = init?.body ? JSON.parse(String(init.body)) : undefined; } catch { body = undefined; }
    calls.push({ url, body });

    if (url === `${BASE}/api/auth/tokens`) return jsonResponse({ token: 'TEST_TOKEN' });
    if (url === `${BASE}/api/acceptance/void_refund/refund`) {
      if (overrides.throwOnRefund) throw new Error('ECONNRESET');
      const status = overrides.refundStatus ?? 200;
      return jsonResponse(overrides.refundBody ?? { id: 770011, success: true }, status);
    }
    return jsonResponse({}, 404);
  }));
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const INVALID_IDS: Array<[string, unknown]> = [
  ['empty', ''],
  ['whitespace only', '   '],
  ['alphabetic', 'abc'],
  ['mixed alphanumeric', '123abc'],
  ['decimal', '12.5'],
  ['leading plus', '+123'],
  ['negative', '-123'],
  ['exponent', '1e3'],
  ['hexadecimal', '0x1F'],
  ['zero', '0'],
  ['leading zeros', '00123'],
  ['unsafe integer', '9007199254740993'],
  ['non-string number', 123456],
];

describe('PY-01-A — invalid transaction ids are rejected before any network call', () => {
  it.each(INVALID_IDS)('rejects %s', async (_label, value) => {
    const calls = stubPaymob();
    const gw = buildGateway();

    const result = await gw.refund({ transactionId: value as any, amount: 100, reason: 'unit' });

    expect(result.success).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.refundId).toBe('');
    expect(result.errorMessage).toMatch(/Invalid refund request/);
    // Critical: no auth token request, no refund request at all.
    expect(calls).toHaveLength(0);
  });

  it('never produces a `transaction_id: null` payload', async () => {
    const calls = stubPaymob();
    const gw = buildGateway();

    for (const [, value] of INVALID_IDS) {
      await gw.refund({ transactionId: value as any, amount: 10 });
    }

    expect(calls).toHaveLength(0);
  });
});

describe('PY-01-A — valid ids are accepted and transmitted exactly', () => {
  it('sends the trimmed numeric transaction id and the amount in cents', async () => {
    const calls = stubPaymob();
    const gw = buildGateway();

    const result = await gw.refund({ transactionId: '777001', amount: 123.45, reason: 'unit' });

    expect(result).toMatchObject({ success: true, status: 'processed', refundId: '770011' });
    const refund = calls.find((c) => c.url.endsWith('/api/acceptance/void_refund/refund'))!;
    expect(refund).toBeTruthy();
    expect(refund.body.transaction_id).toBe(777001);
    expect(refund.body.amount_cents).toBe(12345);
    expect(refund.body.transaction_id).not.toBeNull();
  });

  it('trims surrounding whitespace before sending', async () => {
    const calls = stubPaymob();
    const gw = buildGateway();

    await gw.refund({ transactionId: '  910001  ', amount: 10 });

    const refund = calls.find((c) => c.url.endsWith('/api/acceptance/void_refund/refund'))!;
    expect(refund.body.transaction_id).toBe(910001);
  });

  it('transmits exactly the id it is given (the adapter never substitutes an order id)', async () => {
    const calls = stubPaymob();
    const gw = buildGateway();

    // An order-like id is transmitted verbatim — selection is the service's job,
    // proven separately in paymob-transaction-id.spec.ts.
    await gw.refund({ transactionId: '555001', amount: 10 });

    const refund = calls.find((c) => c.url.endsWith('/api/acceptance/void_refund/refund'))!;
    expect(refund.body.transaction_id).toBe(555001);
  });
});

describe('A-1 — provider/transport failures are classified conservatively', () => {
  it('classifies HTTP 400 as an authoritative rejection (failed)', async () => {
    stubPaymob({ refundStatus: 400 });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'failed', outcome: 'failed' });
    expect(result.errorMessage).toMatch(/HTTP 400/);
  });

  it('classifies HTTP 500 as UNKNOWN and never as a definitive failure', async () => {
    stubPaymob({ refundStatus: 500 });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
  });

  it('classifies HTTP 429 as UNKNOWN', async () => {
    stubPaymob({ refundStatus: 429 });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
  });

  it('classifies a malformed 2xx body as UNKNOWN', async () => {
    stubPaymob({ refundBody: { message: 'no id' } });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
    expect(result.refundId).toBe('');
  });

  it('classifies an id WITHOUT an affirmative status as UNKNOWN (ID alone is not proof)', async () => {
    stubPaymob({ refundBody: { id: 770011 } });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
    expect(result.refundId).toBe('770011');
  });

  it('classifies a pending provider response as UNKNOWN', async () => {
    stubPaymob({ refundBody: { id: 770011, pending: true } });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
  });

  it('classifies a contradictory (failure marker + id) body as UNKNOWN', async () => {
    stubPaymob({ refundBody: { id: 770011, success: false } });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
  });

  it('classifies an affirmative failure without an id as failed', async () => {
    stubPaymob({ refundBody: { success: false, message: 'declined' } });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'failed', outcome: 'failed' });
  });

  it('never throws on a transport exception and reports UNKNOWN', async () => {
    stubPaymob({ throwOnRefund: true });
    const result = await buildGateway().refund({ transactionId: '777001', amount: 10 });
    expect(result).toMatchObject({ success: false, status: 'pending', outcome: 'unknown' });
    expect(result.errorMessage).toMatch(/ECONNRESET/);
  });

  it('rejects a non-positive amount before any network request', async () => {
    const calls = stubPaymob();
    const result = await buildGateway().refund({ transactionId: '777001', amount: 0 });
    expect(result).toMatchObject({ success: false, status: 'failed', outcome: 'failed' });
    expect(calls).toHaveLength(0);
  });
});
