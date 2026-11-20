// ============================================================================
// CZ-023D — Mobile Push Tokens — real Fastify HTTP regression tests.
//
// The REAL `mobileRoutes` plugin is registered on a fresh Fastify app. Real
// paths, real authMiddleware, real controllers, real request schemas.
//
// NOTE: the actual delete route is DELETE /mobile/push/unregister (body token),
// NOT a fictional /mobile/push/tokens/:tokenId path.
//
// Isolation: database/mysql.js, device.service.js and recordAudit are mocked.
// Identity comes from a controlled `x-user` header via the resolveUser DI seam;
// the real authMiddleware 401 logic executes for real.
// ============================================================================
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const mocks = vi.hoisted(() => ({
  savePushToken: vi.fn(),
  removePushToken: vi.fn(),
  listPushTokens: vi.fn(),
  findPushToken: vi.fn(),
  recordAudit: vi.fn(),
  getPool: vi.fn(() => ({ query: vi.fn(), execute: vi.fn() })),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../notifications/application/device.service.js', () => ({
  savePushToken: mocks.savePushToken,
  removePushToken: mocks.removePushToken,
  listPushTokens: mocks.listPushTokens,
  findPushToken: mocks.findPushToken,
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import { mobileRoutes } from '../presentation/mobile.routes.js';
import { initAuthMiddleware } from '../../../shared/middleware/auth.middleware.js';
import { AppError } from '../../../shared/errors/app-error.js';

let app: FastifyInstance;

function setErrorHandler(instance: FastifyInstance) {
  instance.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({ error: error.errorCode, message: error.message, code: error.code });
    }
    if (error?.name === 'ZodError' || Array.isArray(error?.issues)) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
    }
    const status = Number(error?.statusCode);
    if (status >= 400 && status < 500) {
      return reply.status(status).send({ error: error?.code || 'VALIDATION_ERROR', message: error?.message || 'Bad request' });
    }
    return reply.status(500).send({ error: 'INTERNAL_ERROR', message: 'Internal Server Error' });
  });
}

beforeAll(async () => {
  initAuthMiddleware({
    resolveUser: async (request) => {
      const raw = (request.headers as any)['x-user'];
      if (!raw) return null;
      const id = Number(raw);
      return Number.isInteger(id) && id > 0 ? id : null;
    },
    checkRole: async () => false,
    checkPermission: async () => false,
    checkOrgApproved: async () => true,
  });

  app = Fastify({ logger: false });
  setErrorHandler(app);
  await app.register(mobileRoutes);
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

const TOKEN = 'device-token-abc';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.savePushToken.mockResolvedValue(42);
  mocks.removePushToken.mockResolvedValue(undefined);
  mocks.listPushTokens.mockResolvedValue([]);
  mocks.findPushToken.mockResolvedValue({ id: 42, platform: 'android', device_name: 'Pixel' });
});

function inject(opts: {
  method: 'POST' | 'GET' | 'DELETE';
  url: string;
  user?: number | null;
  payload?: unknown;
}) {
  const headers: Record<string, string> = {};
  if (opts.user !== null && opts.user !== undefined) headers['x-user'] = String(opts.user);
  return app.inject({ method: opts.method, url: opts.url, headers, payload: opts.payload as any });
}

// ---------------------------------------------------------------------------
// POST /mobile/push/register
// ---------------------------------------------------------------------------
describe('POST /mobile/push/register', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'POST', url: '/mobile/push/register', user: null, payload: { token: TOKEN, platform: 'android' } });
    expect(res.statusCode).toBe(401);
    expect(mocks.savePushToken).not.toHaveBeenCalled();
  });

  it('400 for an invalid body', async () => {
    const res = await inject({ method: 'POST', url: '/mobile/push/register', user: 7, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.savePushToken).not.toHaveBeenCalled();
  });

  it('200 and uses the authenticated user id as token owner', async () => {
    const res = await inject({
      method: 'POST',
      url: '/mobile/push/register',
      user: 7,
      payload: { token: '  ' + TOKEN + '  ', platform: 'android', deviceName: 'Pixel' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { registered: true } });
    expect(mocks.savePushToken).toHaveBeenCalledWith(7, TOKEN, 'android', { deviceName: 'Pixel' });
  });

  it('409 for a duplicate token', async () => {
    mocks.savePushToken.mockRejectedValueOnce({ code: 'ER_DUP_ENTRY' });
    const res = await inject({ method: 'POST', url: '/mobile/push/register', user: 7, payload: { token: TOKEN, platform: 'android' } });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'CONFLICT' });
  });

  it('audit metadata contains a numeric entity id only, never the token', async () => {
    await inject({ method: 'POST', url: '/mobile/push/register', user: 7, payload: { token: TOKEN, platform: 'android' } });
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('MOBILE.PUSH.REGISTER');
    expect(audit.entityId).toBe(42);
    expect(typeof audit.entityId).toBe('number');
    expect(JSON.stringify(audit)).not.toContain(TOKEN);
  });
});

// ---------------------------------------------------------------------------
// GET /mobile/push/tokens
// ---------------------------------------------------------------------------
describe('GET /mobile/push/tokens', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'GET', url: '/mobile/push/tokens', user: null });
    expect(res.statusCode).toBe(401);
    expect(mocks.listPushTokens).not.toHaveBeenCalled();
  });

  it('200 with { data } for an authorised request', async () => {
    mocks.listPushTokens.mockResolvedValue([
      { id: 42, token: TOKEN, platform: 'android', device_name: 'Pixel', is_active: 1, created_at: 'x', updated_at: 'x' },
    ]);
    const res = await inject({ method: 'GET', url: '/mobile/push/tokens', user: 7 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('data');
    expect(res.json().data[0]).toMatchObject({ id: 42, device_id: null });
  });

  it('only returns the authenticated user tokens (service scoped by user id)', async () => {
    await inject({ method: 'GET', url: '/mobile/push/tokens', user: 7 });
    expect(mocks.listPushTokens).toHaveBeenCalledWith(7);
    expect(mocks.listPushTokens).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// DELETE /mobile/push/unregister
// ---------------------------------------------------------------------------
describe('DELETE /mobile/push/unregister', () => {
  it('401 for an unauthenticated request', async () => {
    const res = await inject({ method: 'DELETE', url: '/mobile/push/unregister', user: null, payload: { token: TOKEN } });
    expect(res.statusCode).toBe(401);
    expect(mocks.findPushToken).not.toHaveBeenCalled();
  });

  it('400 for an invalid/missing token', async () => {
    const res = await inject({ method: 'DELETE', url: '/mobile/push/unregister', user: 7, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(mocks.findPushToken).not.toHaveBeenCalled();
  });

  it('404 for a token owned by another user (findPushToken scoped by user)', async () => {
    mocks.findPushToken.mockResolvedValue(null);
    const res = await inject({ method: 'DELETE', url: '/mobile/push/unregister', user: 7, payload: { token: TOKEN } });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'NOT_FOUND' });
    expect(mocks.removePushToken).not.toHaveBeenCalled();
  });

  it('200 for a valid owner request and audit metadata without the token', async () => {
    const res = await inject({ method: 'DELETE', url: '/mobile/push/unregister', user: 7, payload: { token: TOKEN } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: { unregistered: true } });
    expect(mocks.findPushToken).toHaveBeenCalledWith(7, TOKEN);
    expect(mocks.removePushToken).toHaveBeenCalledWith(7, TOKEN);

    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    const audit = mocks.recordAudit.mock.calls[0][0];
    expect(audit.action).toBe('MOBILE.PUSH.UNREGISTER');
    expect(audit.entityId).toBe(42);
    expect(JSON.stringify(audit)).not.toContain(TOKEN);
  });

  it('does not expose the fictional /mobile/push/tokens/:tokenId route', async () => {
    const res = await inject({ method: 'DELETE', url: '/mobile/push/tokens/42', user: 7, payload: { token: TOKEN } });
    expect(res.statusCode).toBe(404);
    expect(mocks.removePushToken).not.toHaveBeenCalled();
  });
});
