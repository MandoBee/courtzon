import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import Fastify from 'fastify';

/**
 * P5-03 / F1-03 — payment route authorization.
 *
 * Expected access is derived exclusively from `payment.routes.ts`:
 *   POST /payments/webhook                            → public (gateway call)
 *   POST /payments/charge                             → financial.payment.charge
 *   POST /payments/confirm                            → financial.payment.confirm
 *   GET  /payments/status/:id                         → financial.payment.view
 *   POST /payments/:id/refund                         → financial.payment.refund
 *   GET  /payments/transactions                       → financial.wallet.view
 *   POST /payments/sync|expire|recover/:ref           → financial.reconcile
 *   GET  /payments/health, /payments/production-readiness → financial.reconcile
 *   POST /payments/reconciliation/run, GET .../history → financial.reconcile
 *   GET  /payments/unresolved                         → financial.platform_reconcile
 *                                                       + GLOBAL role scope (F1-03)
 *
 * The real `authMiddleware` / `requirePermission` / `requireGlobalPermission`
 * run against deterministic test dependencies; only the controllers and the
 * `hasGlobalPermission` DB helper are stubbed. No DB/provider call.
 */

const stub = vi.hoisted(() => {
  const ok = vi.fn(async () => ({ ok: true }));
  const unresolved = vi.fn(async () => ({
    generatedAt: '2026-12-02T00:00:00.000Z',
    limits: { perCategory: 100, legacySinceDays: 30 },
    openWithoutReference: [],
    legacyFailedCandidates: [],
    limitations: ['read-only'],
  }));
  return {
    ok,
    unresolved,
    handlers: {
      chargeHandler: ok,
      confirmPaymentHandler: ok,
      getPaymentStatusHandler: ok,
      refundHandler: ok,
      getTransactionsHandler: ok,
      syncHandler: ok,
      expireHandler: ok,
      recoverHandler: ok,
      healthHandler: ok,
      unresolvedPaymentsHandler: unresolved,
      reconciliationRunHandler: ok,
      reconciliationHistoryHandler: ok,
      productionReadinessHandler: ok,
      webhookHandler: ok,
    },
  };
});

// F1-03 — the global-scope guard resolves this from `org-access.js`.
const globalScope = vi.hoisted(() => ({ allowed: true }));

vi.mock('../presentation/payment.controller.js', () => stub.handlers);
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: vi.fn(async () => false),
  hasGlobalPermission: vi.fn(async (_userId: number, _permissionKey: string) => globalScope.allowed),
}));

import { paymentRoutes } from '../presentation/payment.routes.js';
import { initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';

const app = Fastify({ logger: false });

const ROUTES = [
  { method: 'POST' as const, url: '/payments/charge', permission: 'financial.payment.charge' },
  { method: 'POST' as const, url: '/payments/confirm', permission: 'financial.payment.confirm' },
  { method: 'GET' as const, url: '/payments/status/9', permission: 'financial.payment.view' },
  { method: 'POST' as const, url: '/payments/9/refund', permission: 'financial.payment.refund' },
  { method: 'GET' as const, url: '/payments/transactions', permission: 'financial.wallet.view' },
  { method: 'POST' as const, url: '/payments/sync', permission: 'financial.reconcile' },
  { method: 'POST' as const, url: '/payments/expire', permission: 'financial.reconcile' },
  { method: 'POST' as const, url: '/payments/recover/gref-1', permission: 'financial.reconcile' },
  { method: 'GET' as const, url: '/payments/health', permission: 'financial.reconcile' },
  { method: 'GET' as const, url: '/payments/unresolved', permission: 'financial.platform_reconcile' },
  { method: 'POST' as const, url: '/payments/reconciliation/run', permission: 'financial.reconcile' },
  { method: 'GET' as const, url: '/payments/reconciliation/history', permission: 'financial.reconcile' },
  { method: 'GET' as const, url: '/payments/production-readiness', permission: 'financial.reconcile' },
];

beforeAll(async () => {
  initAuthMiddleware({
    resolveUser: async (request: any) =>
      request.headers['x-test-user'] ? Number(request.headers['x-test-user']) : null,
    checkPermission: async (_userId: number, permissions: string[]) => {
      const granted = String((globalThis as any).__perms ?? '').split(',');
      return permissions.every((p) => granted.includes(p));
    },
    checkRole: async () => false,
    checkOrgApproved: async () => true,
  });
  await app.register(paymentRoutes);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  globalScope.allowed = true;
  stub.unresolved.mockClear();
});

function headers(user?: number, perms = ''): Record<string, string> {
  (globalThis as any).__perms = perms;
  return {
    ...(user ? { 'x-test-user': String(user) } : {}),
    ...(perms ? { 'x-test-perms': perms } : {}),
  };
}

describe('P5-03 payment route authorization', () => {
  it('keeps the gateway webhook public', async () => {
    const res = await app.inject({ method: 'POST', url: '/payments/webhook', payload: {} });
    expect(res.statusCode).toBe(200);
  });

  // Test E — authentication remains enforced on every protected route.
  it.each(ROUTES)('$method $url requires authentication', async (route) => {
    const res = await app.inject({ method: route.method, url: route.url, headers: headers() });
    expect(res.statusCode).toBe(401);
  });

  it.each(ROUTES)('$method $url denies a user without $permission', async (route) => {
    const res = await app.inject({
      method: route.method,
      url: route.url,
      headers: headers(1, 'some.other.permission'),
    });
    expect(res.statusCode).toBe(403);
  });

  it.each(ROUTES)('$method $url allows a user with $permission', async (route) => {
    const res = await app.inject({
      method: route.method,
      url: route.url,
      headers: headers(1, route.permission),
    });
    expect(res.statusCode).toBe(200);
    if (route.url !== '/payments/unresolved') {
      expect(res.json()).toEqual({ ok: true });
    }
  });

  // R3 — the generic refund is an irreversible money movement and has its OWN
  // permission; reconciliation authority alone must never authorise a refund.
  it('denies POST /payments/:id/refund for a user holding only financial.reconcile', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/payments/9/refund',
      headers: headers(1, 'financial.reconcile'),
    });
    expect(res.statusCode).toBe(403);
  });

  it('allows POST /payments/:id/refund for a user holding financial.payment.refund', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/payments/9/refund',
      headers: headers(1, 'financial.payment.refund'),
    });
    expect(res.statusCode).toBe(200);
  });

  // Test F — existing reconciliation capabilities are preserved.
  it('keeps financial.reconcile for the reconciliation operations', async () => {
    for (const url of ['/payments/sync', '/payments/expire', '/payments/health']) {
      const res = await app.inject({
        method: url === '/payments/health' ? 'GET' : 'POST',
        url,
        headers: headers(1, 'financial.reconcile'),
      });
      expect(res.statusCode, url).toBe(200);
    }
  });
});

describe('F1-03 — GET /payments/unresolved is platform-only', () => {
  // Test A — an organisation accountant (financial.reconcile) is denied and the
  // unresolved-payment query never runs.
  it('denies a user holding only financial.reconcile and never calls the report', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/payments/unresolved',
      headers: headers(1, 'financial.reconcile'),
    });

    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'FORBIDDEN', message: 'Insufficient permissions' });
    expect(stub.unresolved).not.toHaveBeenCalled();
  });

  // F1-03 defence-in-depth — even holding the dedicated key is not enough when
  // it was granted through an organisation-scoped role.
  it('denies the dedicated key when the role scope is not global', async () => {
    globalScope.allowed = false;

    const res = await app.inject({
      method: 'GET',
      url: '/payments/unresolved',
      headers: headers(1, 'financial.platform_reconcile,financial.reconcile'),
    });

    expect(res.statusCode).toBe(403);
    expect(stub.unresolved).not.toHaveBeenCalled();
  });

  // Test C — an explicitly authorized platform finance administrator is allowed
  // and the response contract is unchanged.
  it('allows a global platform finance user and preserves the response contract', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/payments/unresolved',
      headers: headers(7, 'financial.platform_reconcile,financial.reconcile'),
    });

    expect(res.statusCode).toBe(200);
    expect(stub.unresolved).toHaveBeenCalledTimes(1);
    expect(res.json()).toEqual({
      generatedAt: '2026-12-02T00:00:00.000Z',
      limits: { perCategory: 100, legacySinceDays: 30 },
      openWithoutReference: [],
      legacyFailedCandidates: [],
      limitations: ['read-only'],
    });
  });

  // Test D — representative organisation role permission bundles stay denied.
  it.each([
    ['org manager', 'bookings.view,bookings.create,financial.view,marketplace.admin.orders.view'],
    ['receptionist', 'bookings.view,bookings.create,financial.payment.view'],
    ['organisation accountant', 'financial.reconcile,financial.view,reports.view'],
  ])('denies representative organisation role: %s', async (_role, perms) => {
    const res = await app.inject({
      method: 'GET',
      url: '/payments/unresolved',
      headers: headers(1, perms),
    });

    expect(res.statusCode).toBe(403);
    expect(stub.unresolved).not.toHaveBeenCalled();
  });

  // The global-scope guard must fail closed when its backend throws.
  it('fails closed (500, no report) when the global-scope check throws', async () => {
    const { hasGlobalPermission } = await import('../../../shared/middleware/org-access.js');
    (hasGlobalPermission as any).mockRejectedValueOnce(new Error('db down'));

    const res = await app.inject({
      method: 'GET',
      url: '/payments/unresolved',
      headers: headers(1, 'financial.platform_reconcile'),
    });

    expect(res.statusCode).toBe(500);
    expect(stub.unresolved).not.toHaveBeenCalled();
  });
});
