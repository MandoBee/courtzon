import type { FastifyInstance } from 'fastify';
import { requirePermission } from '../../../shared/middleware/auth.middleware.js';
import { getAdminMetricsHandler } from './admin-metrics.controller.js';

/**
 * Platform-admin JSON metrics route. Authentication is supplied by the global
 * authMiddleware hook (also inherited from securityRoutes); requirePermission
 * independently fails closed with 401 when no authenticated user is present.
 * No new permission key: `platform.admin` is the existing seed/RBAC key.
 */
export async function adminMetricsRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/admin/security/metrics',
    { preHandler: [requirePermission(['platform.admin'])] },
    getAdminMetricsHandler,
  );
}
