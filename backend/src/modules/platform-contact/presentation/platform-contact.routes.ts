import type { FastifyInstance } from 'fastify';
import {
  authMiddleware,
  requireGlobalPermission,
  requireGlobalSuperAdmin,
} from '../../../shared/middleware/auth.middleware.js';
import * as ctrl from './platform-contact.controller.js';

/**
 * Dedicated Super Admin-only Platform Contact & Location settings API.
 * The global Super Admin role AND dedicated global permission are both required.
 */
export async function platformContactRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authMiddleware);

  app.get(
    '/admin/platform-contact',
    {
      preHandler: [
        requireGlobalSuperAdmin(),
        requireGlobalPermission('platform-contact.view'),
      ],
    },
    ctrl.getAdminPlatformContactHandler,
  );

  app.put(
    '/admin/platform-contact',
    {
      preHandler: [
        requireGlobalSuperAdmin(),
        requireGlobalPermission('platform-contact.edit'),
      ],
    },
    ctrl.updateAdminPlatformContactHandler,
  );
}

/** Public allowlist-only endpoint for public website display. */
export async function publicPlatformContactRoutes(app: FastifyInstance): Promise<void> {
  app.get('/public/platform-contact', ctrl.getPublicPlatformContactHandler);
}
