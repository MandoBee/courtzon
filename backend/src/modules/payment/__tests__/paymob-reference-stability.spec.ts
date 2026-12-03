import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PaymobGateway } from '../../../shared/services/gateway/paymob-gateway.js';

/**
 * B38 — provider correlation reference stability.
 *
 * The Paymob merchant reference (`special_reference`) must be identical across
 * retries that carry the same idempotency key; otherwise every retry becomes a
 * distinct provider order. Calls without a key keep the legacy timestamped
 * reference. No network request leaves the process (fetch is mocked).
 */
describe('PaymobGateway — stable special_reference for idempotent operations', () => {
  let bodies: any[];

  beforeEach(() => {
    bodies = [];
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes('/api/auth/tokens')) {
        return { ok: true, status: 200, json: async () => ({ token: 'test-token' }) } as unknown as Response;
      }
      if (url.includes('/v1/intention/')) {
        bodies.push(JSON.parse(String(init?.body)));
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 1, client_secret: 'cs_test', intention_order_id: 2 }),
        } as unknown as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function gateway() {
    return new PaymobGateway({
      provider: 'paymob',
      apiKey: 'api-key',
      secretKey: 'secret-key',
      publicKey: 'public-key',
      merchantId: '123',
      sandbox: true,
    });
  }

  const request = {
    amount: 100,
    currency: 'EGP',
    referenceId: 55,
    referenceType: 'academy',
    idempotencyKey: 'key-abc-123',
    customerName: 'Test Player',
    customerEmail: 'test@example.test',
    customerPhone: '01000000000',
  };

  it('uses the same merchant reference for two calls with the same idempotency key', async () => {
    const gw = gateway();
    await gw.charge(request as any);
    await gw.charge(request as any);

    expect(bodies).toHaveLength(2);
    expect(bodies[0].special_reference).toBe('academy_key-abc-123');
    expect(bodies[1].special_reference).toBe('academy_key-abc-123');
  });

  it('keeps the legacy timestamped reference when no idempotency key is supplied', async () => {
    const gw = gateway();
    await gw.charge({ ...request, idempotencyKey: undefined } as any);

    expect(bodies).toHaveLength(1);
    expect(String(bodies[0].special_reference)).toMatch(/^academy_55_\d+$/);
  });

  /**
   * B38-R2R — no numeric `special_reference` limit is documented in Paymob's
   * material available to this repository, so the gateway asserts none. This
   * test pins OUR internal envelope: the longest composed reference produced by
   * the bounded client keys must not exceed the longest reference this
   * integration already transmitted (`booking_prepare_<uuid>_<timestamp>` = 66).
   */
  it('keeps the composed merchant reference within the historically transmitted maximum', async () => {
    const gw = gateway();

    // booking prepare: DTO max 44 → `booking_prepare_` (16) + `bp_` (3) + 44 = 63
    const prepareKey = 'p'.repeat(44);
    await gw.charge({
      ...request,
      referenceType: 'booking_prepare',
      referenceId: undefined,
      idempotencyKey: `bp_${prepareKey}`,
    } as any);
    // wallet top-up: DTO max 48 → `wallet_topup_` (13) + 48 = 61
    const walletKey = 'w'.repeat(48);
    await gw.charge({
      ...request,
      referenceType: 'wallet_topup',
      referenceId: 7,
      idempotencyKey: walletKey,
    } as any);

    expect(bodies[0].special_reference).toBe(`booking_prepare_bp_${prepareKey}`);
    expect(bodies[0].special_reference.length).toBe(63);
    expect(bodies[1].special_reference).toBe(`wallet_topup_${walletKey}`);
    expect(bodies[1].special_reference.length).toBe(61);
    for (const body of bodies) {
      expect(body.special_reference.length).toBeLessThanOrEqual(66);
      // Opaque merchant-order-id shape: ASCII, no whitespace, no `"` (which the
      // webhook JSON correlation escapes).
      expect(body.special_reference).toMatch(/^[A-Za-z0-9_.:-]+$/);
    }
  });
});
