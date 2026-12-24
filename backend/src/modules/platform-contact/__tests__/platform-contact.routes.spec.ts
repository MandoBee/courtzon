import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

const orgAccess = vi.hoisted(() => ({
  isPlatformAdmin: vi.fn(),
  hasGlobalPermission: vi.fn(),
}));
vi.mock('../../../shared/middleware/org-access.js', () => orgAccess);

const serviceMock = vi.hoisted(() => ({
  getAdminContact: vi.fn(),
  getPublicContact: vi.fn(),
  updateContact: vi.fn(),
}));
vi.mock('../application/platform-contact.service.js', () => ({
  platformContactService: serviceMock,
}));

import Fastify from 'fastify';
import { initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';
import { platformContactRoutes, publicPlatformContactRoutes } from '../presentation/platform-contact.routes.js';

const contact = {
  supportEmail: 'support@example.com',
  supportPhone: '+20 100 000 0000',
  address: '123 Example Street',
  latitude: '30.0444',
  longitude: '31.2357',
  mapUrl: 'https://maps.example.test/place',
};

function buildApp() {
  const app = Fastify();
  app.setErrorHandler((error: any, _request, reply) => {
    if (Array.isArray(error?.issues)) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
    }
    const statusCode = Number(error?.statusCode);
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        error: error.code || 'ERROR',
        message: error.message || 'Bad request',
      });
    }
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Internal error' });
  });
  return app;
}

function initAuth() {
  initAuthMiddleware({
    resolveUser: async (request: any) => {
      const raw = request.headers['x-user-id'];
      const value = Number(Array.isArray(raw) ? raw[0] : raw);
      return Number.isSafeInteger(value) && value > 0 ? value : null;
    },
    checkRole: vi.fn(async () => true),
    checkPermission: vi.fn(async () => true),
    checkOrgApproved: vi.fn(async () => true),
  });
}

async function createApp() {
  const app = buildApp();
  await app.register(platformContactRoutes);
  await app.register(publicPlatformContactRoutes);
  await app.ready();
  return app;
}

initAuth();

beforeEach(() => {
  vi.clearAllMocks();
  orgAccess.isPlatformAdmin.mockResolvedValue(false);
  orgAccess.hasGlobalPermission.mockResolvedValue(false);
  serviceMock.getAdminContact.mockResolvedValue(contact);
  serviceMock.getPublicContact.mockResolvedValue(contact);
  serviceMock.updateContact.mockImplementation(async (input: any) => ({
    before: { ...contact, supportEmail: 'support@example.com', supportPhone: '' },
    after: input,
    changedKeys: ['app.support_phone'],
  }));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('Platform Contact & Location route authorization', () => {
  it('allows a global Super Admin holding the dedicated view/edit permissions', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(true);
    orgAccess.hasGlobalPermission.mockImplementation(async (_id: number, key: string) =>
      key === 'platform-contact.view' || key === 'platform-contact.edit',
    );
    const app = await createApp();
    try {
      const getResponse = await app.inject({
        method: 'GET',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
      });
      expect(getResponse.statusCode).toBe(200);
      expect(getResponse.json().data).toEqual(contact);
      expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(1, 'platform-contact.view');

      const putResponse = await app.inject({
        method: 'PUT',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
        payload: {
          supportEmail: '  support@example.com  ',
          supportPhone: ' +20 100 000 0000 ',
          address: '',
          latitude: '',
          longitude: '',
          mapUrl: '',
        },
      });
      expect(putResponse.statusCode).toBe(200);
      expect(serviceMock.updateContact).toHaveBeenCalledWith(
        {
          supportEmail: 'support@example.com',
          supportPhone: '+20 100 000 0000',
          address: '',
          latitude: '',
          longitude: '',
          mapUrl: '',
        },
        1,
        expect.objectContaining({ ipAddress: expect.any(String) }),
      );
      expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(1, 'platform-contact.edit');
    } finally {
      await app.close();
    }
  });

  it('rejects non-Super-Admin users even when they carry the dedicated permission', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(false);
    orgAccess.hasGlobalPermission.mockResolvedValue(true);
    const app = await createApp();
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '9' },
      });
      expect(response.statusCode).toBe(403);
      expect(serviceMock.getAdminContact).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects master-admin (not global super_admin) even if permission checks pass', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(false);
    orgAccess.hasGlobalPermission.mockResolvedValue(true);
    const app = await createApp();
    try {
      const response = await app.inject({
        method: 'PUT',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '5' },
        payload: {
          supportEmail: 'support@example.com',
          supportPhone: '',
          address: '',
          latitude: '',
          longitude: '',
          mapUrl: '',
        },
      });
      expect(response.statusCode).toBe(403);
      expect(serviceMock.updateContact).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects a global Super Admin missing the dedicated permission', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(true);
    orgAccess.hasGlobalPermission.mockResolvedValue(false);
    const app = await createApp();
    try {
      const getResponse = await app.inject({
        method: 'GET',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
      });
      expect(getResponse.statusCode).toBe(403);
      expect(serviceMock.getAdminContact).not.toHaveBeenCalled();

      const putResponse = await app.inject({
        method: 'PUT',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
        payload: {
          supportEmail: 'support@example.com',
          supportPhone: '',
          address: '',
          latitude: '',
          longitude: '',
          mapUrl: '',
        },
      });
      expect(putResponse.statusCode).toBe(403);
      expect(serviceMock.updateContact).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('requires authentication for admin endpoints', async () => {
    const app = await createApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/admin/platform-contact' });
      expect(response.statusCode).toBe(401);
      expect(serviceMock.getAdminContact).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects invalid payloads with 400 and never calls the service or audit', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(true);
    orgAccess.hasGlobalPermission.mockResolvedValue(true);
    const app = await createApp();
    try {
      const response = await app.inject({
        method: 'PUT',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
        payload: {
          supportEmail: 'bad-email',
          supportPhone: '',
          address: '',
          latitude: '91',
          longitude: '',
          mapUrl: 'javascript:alert(1)',
        },
      });
      expect(response.statusCode).toBe(400);
      expect(serviceMock.updateContact).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('returns 403 when the service rejects an unauthorized field change', async () => {
    orgAccess.isPlatformAdmin.mockResolvedValue(true);
    orgAccess.hasGlobalPermission.mockResolvedValue(true);
    serviceMock.updateContact.mockRejectedValueOnce(
      Object.assign(
        new Error('Missing permission "platform-contact.edit.address" to update platform contact field "address"'),
        {
          statusCode: 403,
          errorCode: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
          code: 'PLATFORM_CONTACT_FIELD_FORBIDDEN',
        },
      ),
    );
    const app = await createApp();
    try {
      const response = await app.inject({
        method: 'PUT',
        url: '/admin/platform-contact',
        headers: { 'x-user-id': '1' },
        payload: {
          supportEmail: 'support@example.com',
          supportPhone: '',
          address: 'Unauthorized Address',
          latitude: '',
          longitude: '',
          mapUrl: '',
        },
      });
      expect(response.statusCode).toBe(403);
      expect(response.json().error).toBe('PLATFORM_CONTACT_FIELD_FORBIDDEN');
      expect(orgAccess.hasGlobalPermission).toHaveBeenCalledWith(1, 'platform-contact.edit');
      expect(serviceMock.updateContact).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it('exposes public contact endpoint without authentication', async () => {
    const app = await createApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/public/platform-contact' });
      expect(response.statusCode).toBe(200);
      expect(response.json().data).toEqual(contact);
      expect(serviceMock.getPublicContact).toHaveBeenCalledTimes(1);
      expect(orgAccess.isPlatformAdmin).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});

describe('Platform Contact & Location application bootstrap registration', () => {
  it('registers both route groups before admin routes without changing existing prefixes', () => {
    const appSource = readFileSync(resolve(__dirname, '../../../app.ts'), 'utf8');
    expect(appSource).toContain(
      'import { platformContactRoutes, publicPlatformContactRoutes } from "./modules/platform-contact/presentation/platform-contact.routes.js";',
    );
    expect(appSource).toContain('app.register(platformContactRoutes);');
    expect(appSource).toContain('app.register(publicPlatformContactRoutes);');
    expect(appSource.indexOf('app.register(platformContactRoutes)')).toBeLessThan(
      appSource.indexOf('app.register(adminRoutes)'),
    );

    const routeSource = readFileSync(resolve(__dirname, '../presentation/platform-contact.routes.ts'), 'utf8');
    expect(routeSource).toContain("app.addHook('preHandler', authMiddleware)");
    expect(routeSource).toContain('requireGlobalSuperAdmin()');
    expect(routeSource).toContain("requireGlobalPermission('platform-contact.view')");
    expect(routeSource).toContain("requireGlobalPermission('platform-contact.edit')");
    expect(routeSource).toContain("app.get('/public/platform-contact', ctrl.getPublicPlatformContactHandler)");
  });
});
