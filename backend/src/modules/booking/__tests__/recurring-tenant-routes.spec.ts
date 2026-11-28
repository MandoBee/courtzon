import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { AppError, ForbiddenError } from '../../../shared/errors/app-error.js';

/**
 * CZ-048 / P4-02 — Recurring routes: authentication, RBAC and actor wiring.
 *
 * The real route plugin and auth middleware run, but the booking service is
 * mocked, so no database mutation is possible. Recurring routes are injected
 * through Fastify, with a local mirror of the production AppError/Zod mapping.
 */

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1'; process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root'; process.env.DB_PASSWORD = 'not-a-real-password'; process.env.DB_NAME = 'not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1'; process.env.REDIS_PORT = '6379';
});

const { svcMock, recordAudit, checkPermission } = vi.hoisted(() => ({
  svcMock: {
    previewRecurringSeries: vi.fn(),
    createRecurringSeries: vi.fn(),
    describeRecurringSeries: vi.fn(),
    searchRecurringPlayers: vi.fn(),
    listRecurringSeries: vi.fn(),
    cancelRecurringSeries: vi.fn(),
  },
  recordAudit: vi.fn(),
  checkPermission: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(), query: vi.fn(), getConnection: vi.fn() }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit }));
vi.mock('../application/booking.service.js', () => ({ bookingService: svcMock }));
vi.mock('../../../shared/middleware/route-guard.js', () => ({
  requireOrganisationAccess: () => async () => undefined,
}));

const { initAuthMiddleware } = await import('../../../shared/middleware/auth.middleware.js');
const { bookingRoutes } = await import('../presentation/booking.routes.js');
const {
  getRecurringSeriesHandler,
  searchRecurringPlayersHandler,
  cancelRecurringSeriesHandler,
} = await import('../presentation/booking.controller.js');

initAuthMiddleware({
  resolveUser: async (request) => {
    const raw = request.headers['x-user-id'];
    const value = Number(Array.isArray(raw) ? raw[0] : raw);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  },
  checkRole: async () => false,
  checkPermission,
  checkOrgApproved: async () => true,
});

const ACTOR_A = 5;

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify();
  // Mirrors backend/src/app.ts:581-626 for the error classes exercised here.
  // Volatile meta (requestId/timestamp) is deliberately omitted so comparisons
  // focus on the observable branch-existence signal.
  app.setErrorHandler((error: any, _request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: error.errorCode,
        message: error.message,
        code: error.code || undefined,
        details: error.details,
      });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({ error: 'VALIDATION_ERROR', message: 'Invalid request data' });
    }
    const statusCode = Number(error?.statusCode);
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({ error: error.code || 'VALIDATION_ERROR', message: error.message });
    }
    return reply.status(500).send({
      error: 'INTERNAL_ERROR', code: 'SYSTEM_INTERNAL_ERROR', message: 'Internal Server Error',
    });
  });
  await app.register(bookingRoutes);
  await app.ready();
  return app;
}

function makeRequest(overrides: Record<string, unknown> = {}) {
  return {
    userId: ACTOR_A,
    params: { id: '900' },
    query: { search: 'player', limit: 10 },
    body: {},
    ip: '127.0.0.1',
    headers: {},
    ...overrides,
  } as any;
}

function makeReply() {
  return { send: vi.fn(), status: vi.fn() } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  checkPermission.mockResolvedValue(true);
  svcMock.previewRecurringSeries.mockResolvedValue({ timezone: 'Africa/Cairo', count: 1, seriesTotal: 100, occurrences: [] });
  svcMock.createRecurringSeries.mockResolvedValue({ seriesId: 900, occurrenceCount: 1, seriesTotal: 100 });
  svcMock.describeRecurringSeries.mockResolvedValue({ seriesId: 900 });
  svcMock.searchRecurringPlayers.mockResolvedValue({ data: [] });
  svcMock.listRecurringSeries.mockResolvedValue({ data: [] });
  svcMock.cancelRecurringSeries.mockResolvedValue({ seriesId: 900, cancelledIds: [] });
});

describe('CZ-048 — recurring route authentication and RBAC', () => {
  it('rejects unauthenticated recurring creation before the service is called', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring',
      payload: { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00', playerUserId: 501 },
    });
    expect(res.statusCode).toBe(401);
    expect(svcMock.createRecurringSeries).not.toHaveBeenCalled();
  });

  it('passes the authenticated actor into recurring creation (mocked service, no mutation)', async () => {
    const app = await buildApp();
    const body = { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00', playerUserId: 501 };
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring', headers: { 'x-user-id': String(ACTOR_A) }, payload: body,
    });
    expect(res.statusCode).toBe(201);
    expect(svcMock.createRecurringSeries).toHaveBeenCalledWith(expect.objectContaining(body), ACTOR_A);
  });

  it('rejects an unauthenticated recurring preview before the service is called', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring/preview',
      payload: { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00' },
    });
    expect(res.statusCode).toBe(401);
    expect(svcMock.previewRecurringSeries).not.toHaveBeenCalled();
  });

  it('passes the authenticated actor into recurring preview, never a client-supplied identity', async () => {
    const app = await buildApp();
    const body = {
      branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07',
      endDate: '2030-01-28', startTime: '10:00', endTime: '11:00',
      userId: 999, organisationId: 999,
    };
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) }, payload: body,
    });
    expect(res.statusCode).toBe(200);
    expect(svcMock.previewRecurringSeries).toHaveBeenCalledTimes(1);
    const [previewBody, actor] = svcMock.previewRecurringSeries.mock.calls[0];
    expect(actor).toBe(ACTOR_A);
    expect(previewBody).toMatchObject({
      branchId: 11, resourceId: 101, weekdays: [1],
      startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00',
    });
    expect((previewBody as any).userId).toBeUndefined();
    expect((previewBody as any).organisationId).toBeUndefined();
  });

  it('returns externally identical HTTP responses for nonexistent and cross-tenant branches', async () => {
    const app = await buildApp();
    const payload = { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00' };
    const denial = new ForbiddenError('Not authorized to preview a recurring series in this branch');

    svcMock.previewRecurringSeries.mockRejectedValueOnce(denial);
    const missing = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) }, payload,
    });

    svcMock.previewRecurringSeries.mockRejectedValueOnce(new ForbiddenError(denial.message));
    const foreign = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) }, payload,
    });

    expect(missing.statusCode).toBe(403);
    expect(foreign.statusCode).toBe(403);
    expect(missing.json()).toEqual({
      error: 'FORBIDDEN',
      message: 'Not authorized to preview a recurring series in this branch',
    });
    expect(foreign.json()).toEqual(missing.json());
    for (const secret of ['timezone', 'organisation', 'resourceId', 'seriesTotal', 'availability', 'alternative']) {
      expect(JSON.stringify(missing.json())).not.toContain(secret);
    }
  });

  it('keeps invalid preview schema as a 400 validation response', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) },
      payload: { branchId: 11, resourceId: 101, startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'VALIDATION_ERROR' });
    expect(svcMock.previewRecurringSeries).not.toHaveBeenCalled();
  });

  it('keeps unexpected preview service failures as a 500 internal error', async () => {
    const app = await buildApp();
    svcMock.previewRecurringSeries.mockRejectedValueOnce(new Error('unexpected internal failure'));
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) },
      payload: { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00' },
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({
      error: 'INTERNAL_ERROR', code: 'SYSTEM_INTERNAL_ERROR', message: 'Internal Server Error',
    });
  });

  it('rejects an authenticated user without the recurring preview permission', async () => {
    checkPermission.mockResolvedValue(false);
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST', url: '/admin/recurring/preview', headers: { 'x-user-id': String(ACTOR_A) },
      payload: { branchId: 11, resourceId: 101, weekdays: [1], startDate: '2030-01-07', endDate: '2030-01-28', startTime: '10:00', endTime: '11:00' },
    });
    expect(res.statusCode).toBe(403);
    expect(svcMock.previewRecurringSeries).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated series read', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/admin/recurring/900' });
    expect(res.statusCode).toBe(401);
    expect(svcMock.describeRecurringSeries).not.toHaveBeenCalled();
  });

  it('rejects an authenticated user without the recurring permission', async () => {
    checkPermission.mockResolvedValue(false);
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET', url: '/admin/recurring/900', headers: { 'x-user-id': String(ACTOR_A) },
    });
    expect(res.statusCode).toBe(403);
    expect(svcMock.describeRecurringSeries).not.toHaveBeenCalled();
  });

  it('passes the authenticated actor into the detail service', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET', url: '/admin/recurring/900', headers: { 'x-user-id': String(ACTOR_A) },
    });
    expect(res.statusCode).toBe(200);
    expect(svcMock.describeRecurringSeries).toHaveBeenCalledWith(900, ACTOR_A);
  });

  it('passes the authenticated actor into the player picker', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET', url: '/admin/recurring/players?search=player', headers: { 'x-user-id': String(ACTOR_A) },
    });
    expect(res.statusCode).toBe(200);
    expect(svcMock.searchRecurringPlayers).toHaveBeenCalledWith('player', 20, ACTOR_A);
  });

  it('keeps the existing list actor wiring', async () => {
    const app = await buildApp();
    await app.inject({
      method: 'GET', url: '/admin/recurring?organisationId=10', headers: { 'x-user-id': String(ACTOR_A) },
    });
    expect(svcMock.listRecurringSeries).toHaveBeenCalledWith(
      expect.objectContaining({ organisationId: 10 }), ACTOR_A,
    );
  });

  it('passes the authenticated actor into cancellation (mocked service, no mutation)', async () => {
    const reply = makeReply();
    await cancelRecurringSeriesHandler(makeRequest({ body: { reason: 'test' } }), reply);
    expect(svcMock.cancelRecurringSeries).toHaveBeenCalledWith(900, ACTOR_A, 'test');
  });
});
