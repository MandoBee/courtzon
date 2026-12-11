import { describe, it, expect, vi, afterEach } from 'vitest';
import { PaymobGateway } from '../../../shared/services/gateway/paymob-gateway.js';
import type { GatewayConfig } from '../../../shared/services/gateway/payment-gateway.types.js';

/**
 * PY-01-B — conservative refund-state classification (mock-only).
 *
 * Rules under test:
 *  - success/paid markers alone are NOT proof that no refund happened;
 *  - missing refund evidence → `unknown`;
 *  - a refund flag without a valid refunded amount → `unknown`;
 *  - malformed/negative/fractional/oversized refund amounts → `unknown`;
 *  - an explicit valid ZERO refund amount on the matched original → `not_refunded`;
 *  - ambiguous (multiple) original matches → `unknown`.
 *
 * No network leaves the process: `fetch` is stubbed with local fixtures.
 */

const BASE = 'https://accept.paymob.com';
const ORDER_ID = '810001';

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

/** Serve one page of transaction records for every transactions query. */
function stubTransactions(records: any[]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: any) => {
    const url = String(input);
    calls.push(url);
    if (url === `${BASE}/api/auth/tokens`) return jsonResponse({ token: 'TEST_TOKEN' });
    if (url.includes('/api/acceptance/transactions')) {
      return jsonResponse({ results: records, next: null });
    }
    return jsonResponse({}, 404);
  }));
  return calls;
}

/** A matched ORIGINAL transaction for ORDER_ID with overrides. */
function original(overrides: Record<string, unknown> = {}) {
  return {
    id: 910001,
    is_refund: false,
    amount_cents: 27600,
    currency: 'EGP',
    success: true,
    pending: false,
    order: { id: Number(ORDER_ID) },
    ...overrides,
  };
}

async function classify(records: any[]) {
  stubTransactions(records);
  return buildGateway().getRefundState(ORDER_ID);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PY-01-B — refund flags must be backed by a valid amount', () => {
  it('classifies a refund that carries a valid amount', async () => {
    const state = await classify([original({ is_refunded: true, refunded_amount_cents: 5000 })]);
    expect(state).toMatchObject({ outcome: 'refunded', refundedCents: 5000 });
  });

  it('accepts a digit-only string amount', async () => {
    const state = await classify([original({ is_refunded: true, refunded_amount_cents: '5000' })]);
    expect(state).toMatchObject({ outcome: 'refunded', refundedCents: 5000 });
  });

  it('is unknown when a refund flag has NO amount', async () => {
    const state = await classify([original({ is_refunded: true })]);
    expect(state.outcome).toBe('unknown');
  });

  it('is unknown when a refund flag has an explicit zero amount', async () => {
    const state = await classify([original({ is_refunded: true, refunded_amount_cents: 0 })]);
    expect(state.outcome).toBe('unknown');
  });

  it('classifies a positive amount without a flag as refunded', async () => {
    const state = await classify([original({ refunded_amount_cents: 5000 })]);
    expect(state).toMatchObject({ outcome: 'refunded', refundedCents: 5000 });
  });
});

describe('PY-01-B — absence of evidence is not proof of no refund', () => {
  it('is unknown when no refund fields exist, even for a paid original', async () => {
    const state = await classify([original({ success: true, payment_status: 'paid' })]);
    expect(state.outcome).toBe('unknown');
  });

  it('is unknown for paid:true alone', async () => {
    const state = await classify([original({ paid: true, success: undefined })]);
    expect(state.outcome).toBe('unknown');
  });

  it('is unknown for payment_status "paid" alone', async () => {
    const state = await classify([original({ success: undefined, payment_status: 'paid' })]);
    expect(state.outcome).toBe('unknown');
  });

  it('is not_refunded only from an explicit valid ZERO amount', async () => {
    const state = await classify([original({ is_refunded: false, refunded_amount_cents: 0 })]);
    expect(state).toEqual({ outcome: 'not_refunded', refundedCents: 0 });
  });
});

describe('PY-01-B — malformed or contradictory amounts are unknown', () => {
  it.each([
    ['negative', -5],
    ['fractional', 12.5],
    ['non-numeric string', 'abc'],
    ['object', { cents: 5 }],
    ['boolean', true],
  ])('is unknown for a %s refunded amount', async (_label, value) => {
    const state = await classify([original({ is_refunded: true, refunded_amount_cents: value })]);
    expect(state.outcome).toBe('unknown');
  });

  it('is unknown when the refunded amount exceeds the captured amount', async () => {
    const state = await classify([original({ is_refunded: true, refunded_amount_cents: 50000, amount_cents: 27600 })]);
    expect(state.outcome).toBe('unknown');
  });
});

describe('PY-01-B — ambiguous or unmatched records are never guessed', () => {
  it('is unknown when two DIFFERENT originals match the subject', async () => {
    const state = await classify([
      original({ id: 111 }),
      original({ id: 222 }),
    ]);
    expect(state.outcome).toBe('unknown');
    if (state.outcome === 'unknown') expect(state.reason).toMatch(/multiple original transactions/i);
  });

  it('ignores refund children and stays unknown when no original matches', async () => {
    const state = await classify([
      { id: 524225952, is_refund: true, parent_transaction: 910001, refunded_amount_cents: 5000, order: { id: Number(ORDER_ID) } },
    ]);
    expect(state.outcome).toBe('unknown');
  });

  it('returns unknown for a non-numeric reference without any network call', async () => {
    const calls = stubTransactions([original()]);
    const state = await buildGateway().getRefundState('synthetic_prepare_abc');
    expect(state.outcome).toBe('unknown');
    expect(calls).toHaveLength(0);
  });
});
