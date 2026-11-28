import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

/**
 * P4-02 / B5 — refresh endpoint cookie regression.
 *
 * The real controller, real cookie helpers and real route errorHandler run.
 * AuthService is mocked, so no repository, database, Redis or token material is
 * involved. Only HTTP cookie headers are asserted.
 */

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'not-a-real-user';
  process.env.DB_PASSWORD = 'not-a-real-password';
  process.env.DB_NAME = 'refresh_cookie_never_connected';
});

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  recordAudit: vi.fn(),
  resolveSessionUserId: vi.fn(async () => null),
}));

vi.mock('../application/auth.service.js', () => ({
  authService: { refresh: h.refresh, getProfile: vi.fn() },
}));
vi.mock('../../brute-force/index.js', () => ({
  bruteForceService: { recordFailedAttempt: vi.fn(), getRemainingAttempts: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: h.recordAudit }));
vi.mock('../infrastructure/repositories/session.repository.js', () => ({
  sessionRepository: { findActiveSessionByRefreshTokenHash: vi.fn(async () => []) },
}));
vi.mock('../../../shared/middleware/auth.middleware.js', () => ({
  resolveSessionUserId: h.resolveSessionUserId,
  authMiddleware: async () => undefined,
  requirePermission: () => async () => undefined,
  requireRole: () => async () => undefined,
  requireApprovedOrg: () => async () => undefined,
}));

const { AccountNotActiveError, InvalidRefreshTokenError, SessionExpiredError } = await import('../domain/auth.errors.js');
const { refreshHandler, errorHandler } = await import('../presentation/auth.controller.js');

let app: Fastify.FastifyInstance;

function cookieValue(response: any, name: string): string | undefined {
  return response.cookies.find((c: { name: string }) => c.name === name)?.value;
}

function hasNewCookie(response: any, name: string): boolean {
  const raw = String(response.headers['set-cookie'] ?? '');
  return raw.split(',').some((part) => part.trim().startsWith(`${name}=`) && !part.includes('Max-Age=0'));
}

beforeAll(async () => {
  app = Fastify();
  await app.register(cookie);
  app.post('/auth/refresh', { errorHandler }, refreshHandler);
  await app.ready();
});

beforeEach(() => {
  vi.clearAllMocks();
  h.resolveSessionUserId.mockResolvedValue(null);
});

afterAll(async () => {
  if (app) await app.close();
});

describe('B5 — successful refresh still issues the expected cookies', () => {
  it('sets exactly the two auth cookies and strips tokens from the JSON body', async () => {
    h.refresh.mockResolvedValue({
      user: { id: 4242 },
      session: {
        sessionToken: 'FRESH_SESSION_VALUE',
        refreshToken: 'FRESH_REFRESH_VALUE',
        expiresAt: '2030-01-01T00:00:00.000Z',
        refreshTokenExpiresAt: '2030-01-30T00:00:00.000Z',
        rememberMe: false,
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: 'client-refresh-value' },
    });

    expect(res.statusCode).toBe(200);
    expect(cookieValue(res, 'session_token')).toBe('FRESH_SESSION_VALUE');
    expect(cookieValue(res, 'refresh_token')).toBe('FRESH_REFRESH_VALUE');
    expect(res.json().session).not.toHaveProperty('sessionToken');
    expect(res.json().session).not.toHaveProperty('refreshToken');
    expect(h.refresh).toHaveBeenCalledWith('client-refresh-value');
  });
});

describe('B5 — rejected refresh must not issue new tokens', () => {
  const cases: Array<[string, () => Error]> = [
    ['suspended', () => new AccountNotActiveError('suspended')],
    ['deleted/missing', () => new AccountNotActiveError('not active')],
    ['invalid session', () => new InvalidRefreshTokenError()],
    ['expired session', () => new SessionExpiredError()],
  ];

  for (const [label, buildError] of cases) {
    it(`${label}: no new access/refresh cookie and cookies are cleared`, async () => {
      h.refresh.mockRejectedValue(buildError());

      const res = await app.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: 'client-refresh-value' },
      });

      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(hasNewCookie(res, 'session_token')).toBe(false);
      expect(hasNewCookie(res, 'refresh_token')).toBe(false);
      expect(cookieValue(res, 'session_token')).toBe('');
      expect(cookieValue(res, 'refresh_token')).toBe('');
      const body = res.body;
      expect(body).not.toContain('FRESH_SESSION_VALUE');
      expect(body).not.toContain('FRESH_REFRESH_VALUE');
      expect(body).not.toContain('client-refresh-value');
    });
  }
});
