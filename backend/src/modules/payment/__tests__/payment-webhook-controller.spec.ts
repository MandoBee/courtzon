import { describe, it, expect, vi, beforeEach } from 'vitest';

// The controller module now also pulls the refund guard chain (financial
// entitlement service / org access / config), so provide the unit-test env.
process.env.DB_HOST = 'localhost';
process.env.DB_PORT = '3307';
process.env.DB_USER = 'root';
process.env.DB_PASSWORD = 'x';
process.env.DB_NAME = 'courtzon_v3';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';

/**
 * P5-02 — webhook controller signature handling.
 *
 * Invalid HMAC must map to HTTP 401 and must not record a successful webhook
 * audit; the state/event non-mutation is proven at the service boundary in
 * `webhook-signature-handling.spec.ts`. No provider or database call is made.
 */

const mocks = vi.hoisted(() => ({
  handleWebhook: vi.fn(),
  getUnresolvedPayments: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../application/payment.service.js', () => ({
  paymentService: {
    handleWebhook: mocks.handleWebhook,
    getUnresolvedPayments: mocks.getUnresolvedPayments,
  },
}));

vi.mock('../application/reconciliation.service.js', () => ({
  reconciliationService: { run: vi.fn(), history: vi.fn() },
}));

vi.mock('../../audit-log/index.js', () => ({
  recordAudit: mocks.recordAudit,
}));

const ctrl = await import('../presentation/payment.controller.js');
const { NotFoundError } = await import('../../../shared/errors/app-error.js');

function makeReply() {
  const reply: any = {
    status: vi.fn(() => reply),
    send: vi.fn(() => reply),
  };
  return reply;
}

function makeRequest(overrides: Record<string, any> = {}): any {
  return {
    body: { obj: { id: 123, success: true, pending: false } },
    query: {},
    headers: {},
    ip: '127.0.0.1',
    userId: undefined,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('P5-02 webhook controller — signature rejection', () => {
  it('returns 401 for an invalid signature and does not audit a successful webhook', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('Invalid webhook signature'));
    const request = makeRequest({ query: { hmac: 'bad-signature' } });
    const reply = makeReply();

    await ctrl.webhookHandler(request, reply);

    expect(mocks.handleWebhook).toHaveBeenCalledTimes(1);
    expect(mocks.handleWebhook).toHaveBeenCalledWith(request.body, 'bad-signature');
    expect(reply.status).toHaveBeenCalledWith(401);
    expect(reply.send).toHaveBeenCalledWith({ error: 'Invalid signature' });
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('extracts the signature from the x-paymob-signature header when no query hmac is present', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('Invalid webhook signature'));
    const request = makeRequest({ headers: { 'x-paymob-signature': 'header-sig' } });
    const reply = makeReply();

    await ctrl.webhookHandler(request, reply);

    expect(mocks.handleWebhook).toHaveBeenCalledWith(request.body, 'header-sig');
    expect(reply.status).toHaveBeenCalledWith(401);
  });

  it('prefers the Intention query hmac over the header', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('Invalid webhook signature'));
    const request = makeRequest({
      query: { hmac: 'query-sig' },
      headers: { 'x-paymob-signature': 'header-sig' },
    });
    const reply = makeReply();

    await ctrl.webhookHandler(request, reply);

    expect(mocks.handleWebhook).toHaveBeenCalledWith(request.body, 'query-sig');
  });

  it('passes an empty string when no signature is supplied (service fails closed)', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('Invalid webhook signature'));
    const request = makeRequest();
    const reply = makeReply();

    await ctrl.webhookHandler(request, reply);

    expect(mocks.handleWebhook).toHaveBeenCalledWith(request.body, '');
    expect(reply.status).toHaveBeenCalledWith(401);
  });

  it('maps a missing gateway reference to 400 (not a signature rejection)', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('Missing gateway reference'));
    const reply = makeReply();

    await ctrl.webhookHandler(makeRequest(), reply);

    expect(reply.status).toHaveBeenCalledWith(400);
    expect(reply.send).toHaveBeenCalledWith({ error: 'Missing gateway reference' });
  });

  it('returns 500 for a non-signature processing error', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new Error('database unavailable'));
    const reply = makeReply();

    await ctrl.webhookHandler(makeRequest(), reply);

    expect(reply.status).toHaveBeenCalledWith(500);
    expect(reply.send).toHaveBeenCalledWith({ error: 'Webhook processing failed' });
  });

  it('audits and returns the service result for an accepted webhook', async () => {
    mocks.handleWebhook.mockResolvedValueOnce({ received: true });
    const reply = makeReply();
    const request = makeRequest({ query: { hmac: 'valid-sig' } });

    await ctrl.webhookHandler(request, reply);

    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][0]).toMatchObject({
      action: 'PAYMENT.WEBHOOK',
      entityType: 'payment',
    });
    expect(reply.send).toHaveBeenCalledWith({ received: true });
  });

  it('B38-R3-C: records an auditable failure for an authenticated but unmatched webhook', async () => {
    mocks.handleWebhook.mockRejectedValueOnce(new NotFoundError('Payment transaction'));
    const reply = makeReply();
    const request = makeRequest({
      query: { hmac: 'valid-sig' },
      body: {
        obj: {
          id: 'pi_unmatched',
          intention_order_id: 777001,
          success: true,
          pending: false,
          amount_cents: 25000,
          order: { id: 777001, merchant_order_id: 'wallet_topup_unknown-key' },
        },
      },
    });

    await ctrl.webhookHandler(request, reply);

    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.send).toHaveBeenCalledWith({ received: true, note: 'transaction not found' });
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][0]).toMatchObject({
      action: 'PAYMENT.WEBHOOK.UNMATCHED',
      entityType: 'payment',
      afterState: {
        gatewayRef: 777001,
        merchantOrderId: 'wallet_topup_unknown-key',
        amountCents: 25000,
        success: true,
        pending: false,
        reason: 'no local payment match',
      },
    });
    // No secrets / raw payloads in the audit.
    const auditState = JSON.stringify(mocks.recordAudit.mock.calls[0][0]);
    expect(auditState.toLowerCase()).not.toContain('client_secret');
    expect(auditState.toLowerCase()).not.toContain('token');
  });

  it('B38-R3-C: quarantines an ambiguous webhook with an audit and no state change', async () => {
    mocks.handleWebhook.mockResolvedValueOnce({ received: true, note: 'ambiguous correlation', ambiguous: true });
    const reply = makeReply();
    const request = makeRequest({
      query: { hmac: 'valid-sig' },
      body: {
        obj: {
          id: 'pi_ambiguous',
          success: true,
          pending: false,
          amount_cents: 25000,
          order: { id: 888001, merchant_order_id: 'wallet_topup_shared-ref' },
        },
      },
    });

    await ctrl.webhookHandler(request, reply);

    const actions = mocks.recordAudit.mock.calls.map((call) => call[0].action);
    expect(actions).toContain('PAYMENT.WEBHOOK.AMBIGUOUS');
    const ambiguousAudit = mocks.recordAudit.mock.calls
      .map((call) => call[0])
      .find((entry) => entry.action === 'PAYMENT.WEBHOOK.AMBIGUOUS');
    expect(ambiguousAudit.afterState).toMatchObject({
      merchantOrderId: 'wallet_topup_shared-ref',
      amountCents: 25000,
      success: true,
      reason: 'ambiguous correlation',
    });
    expect(reply.send).toHaveBeenCalledWith({ received: true, note: 'ambiguous correlation', ambiguous: true });
  });

  it('R2-1..R2-6: records the signed classification of a quarantined callback', async () => {
    const quarantine = {
      kind: 'refund',
      reason: null,
      transactionId: '888001',
      parentTransactionId: '777001',
      amountCents: 10000,
      currency: 'EGP',
      pending: false,
      failed: false,
    };
    mocks.handleWebhook.mockResolvedValueOnce({
      received: true,
      note: 'refund callback acknowledged (quarantined; no financial reconciliation is performed)',
      quarantine,
    });
    const reply = makeReply();
    const request = makeRequest({
      query: { hmac: 'valid-sig' },
      body: { obj: { id: 888001, is_refunded: true, order: { id: 888000 }, amount_cents: 10000 } },
    });

    await ctrl.webhookHandler(request, reply);

    const actions = mocks.recordAudit.mock.calls.map((call) => call[0].action);
    expect(actions).toContain('PAYMENT.WEBHOOK.QUARANTINED');
    const quarantinedAudit = mocks.recordAudit.mock.calls
      .map((call) => call[0])
      .find((entry) => entry.action === 'PAYMENT.WEBHOOK.QUARANTINED');
    expect(quarantinedAudit.afterState).toMatchObject({
      kind: 'refund',
      transactionId: '888001',
      parentTransactionId: '777001',
      amountCents: 10000,
      currency: 'EGP',
    });
    expect(reply.send).toHaveBeenCalledWith(expect.objectContaining({ received: true, quarantine }));
  });
});

describe('B38-R3-C — unresolved payments visibility endpoint', () => {
  it('returns the read-only report with a clamped limit', async () => {
    mocks.getUnresolvedPayments.mockResolvedValueOnce({
      openWithoutReference: [],
      legacyFailedCandidates: [],
      limitations: [],
    });
    const reply = makeReply();

    await ctrl.unresolvedPaymentsHandler(makeRequest({ query: { limit: '9999' } }), reply);

    expect(mocks.getUnresolvedPayments).toHaveBeenCalledWith(500);
    expect(reply.send).toHaveBeenCalledWith(expect.objectContaining({
      openWithoutReference: [],
      legacyFailedCandidates: [],
    }));
    // Read-only: no audit is written for a read.
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('defaults the limit to 100', async () => {
    mocks.getUnresolvedPayments.mockResolvedValueOnce({ openWithoutReference: [], legacyFailedCandidates: [], limitations: [] });
    const reply = makeReply();

    await ctrl.unresolvedPaymentsHandler(makeRequest(), reply);

    expect(mocks.getUnresolvedPayments).toHaveBeenCalledWith(100);
  });
});
