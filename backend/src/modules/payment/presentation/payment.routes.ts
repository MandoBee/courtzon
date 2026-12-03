import type { FastifyInstance } from 'fastify';
import { authMiddleware, requirePermission, requireGlobalPermission } from '../../../shared/middleware/auth.middleware.js';
import * as ctrl from './payment.controller.js';

export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  // Payment webhook — NO auth (called by gateway)
  app.post('/payments/webhook', ctrl.webhookHandler);

  // Authenticated payment endpoints
  app.post('/payments/charge', { preHandler: [authMiddleware, requirePermission(['financial.payment.charge'])] }, ctrl.chargeHandler);
  app.post('/payments/confirm', { preHandler: [authMiddleware, requirePermission(['financial.payment.confirm'])] }, ctrl.confirmPaymentHandler);
  app.get('/payments/status/:id', { preHandler: [authMiddleware, requirePermission(['financial.payment.view'])] }, ctrl.getPaymentStatusHandler);
  app.post('/payments/:id/refund', { preHandler: [authMiddleware, requirePermission(['financial.payment.refund'])] }, ctrl.refundHandler);
  app.get('/payments/transactions', { preHandler: [authMiddleware, requirePermission(['financial.wallet.view'])] }, ctrl.getTransactionsHandler);

  // Admin: payment sync, expiry, and manual recovery (scheduled jobs)
  app.post('/payments/sync', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.syncHandler);
  app.post('/payments/expire', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.expireHandler);
  app.post('/payments/recover/:gatewayReference', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.recoverHandler);

  // Admin: payment health monitoring
  app.get('/payments/health', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.healthHandler);
  // Admin: read-only visibility for payments whose provider outcome cannot be proven.
  // F1-03 — platform-only. `payment_transactions` has no organisation column, so
  // `financial.reconcile` (held by organisation accountants) is NOT sufficient.
  // The dedicated key is granted only to the platform finance-manager template,
  // and the global-scope guard rejects any organisation-scoped role assignment
  // even if the key were granted manually.
  app.get(
    '/payments/unresolved',
    { preHandler: [authMiddleware, requirePermission(['financial.platform_reconcile']), requireGlobalPermission('financial.platform_reconcile')] },
    ctrl.unresolvedPaymentsHandler,
  );

  // Admin: reconciliation
  app.post('/payments/reconciliation/run', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.reconciliationRunHandler);
  app.get('/payments/reconciliation/history', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.reconciliationHistoryHandler);

  // Production readiness gate
  app.get('/payments/production-readiness', { preHandler: [authMiddleware, requirePermission(['financial.reconcile'])] }, ctrl.productionReadinessHandler);
}
