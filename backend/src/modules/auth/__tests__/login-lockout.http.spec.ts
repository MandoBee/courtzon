import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * CZ-034 Phase B — G5: `/auth/login` must answer HTTP 429 when the brute-force
 * lockout is active, before any authentication is attempted.
 *
 * The real route registration and the real `loginHandler` run in-process. The
 * auth service, brute-force service and audit logger are mocked, so no MySQL,
 * Redis, network, provider, Docker or Live dependency is involved.
 */

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'not-a-real-user';
  process.env.DB_PASSWORD = 'not-a-real-password';
  process.env.DB_NAME = 'login_lockout_never_connected';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
});

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  isLockedOut: vi.fn(),
  getLockoutTTL: vi.fn(),
  clearAttempts: vi.fn(),
  recordFailedAttempt: vi.fn(),
  getRemainingAttempts: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../application/auth.service.js', () => ({
  authService: {
    login: mocks.login,
    refresh: vi.fn(),
    getProfile: vi.fn(),
  },
}));

vi.mock('../../brute-force/index.js', () => ({
  bruteForceService: {
    isLockedOut: mocks.isLockedOut,
    getLockoutTTL: mocks.getLockoutTTL,
    clearAttempts: mocks.clearAttempts,
    recordFailedAttempt: mocks.recordFailedAttempt,
    getRemainingAttempts: mocks.getRemainingAttempts,
  },
}));

vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

let app: FastifyInstance;

beforeAll(async () => {
  const { authRoutes } = await import('../presentation/auth.routes.js');
  app = Fastify();
  await app.register(authRoutes, { requireFeatureFlag: () => async () => undefined });
  await app.ready();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isLockedOut.mockResolvedValue(true);
  mocks.getLockoutTTL.mockResolvedValue(1800);
});

afterAll(async () => {
  if (app) await app.close();
});

describe('CZ-034 G5 - /auth/login lockout', () => {
  it('returns 429 with the lockout contract and never calls the auth service', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { phoneNumber: '01012345678', password: 'irrelevant', countryCode: '+20' },
    });

    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({
      error: 'TOO_MANY_ATTEMPTS',
      message: 'Account temporarily locked. Try again in 30 minutes.',
    });
    expect(mocks.isLockedOut).toHaveBeenCalledWith('127.0.0.1');
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.recordFailedAttempt).not.toHaveBeenCalled();
    expect(mocks.clearAttempts).not.toHaveBeenCalled();
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER.LOGIN_FAILED',
        entityType: 'user',
        afterState: expect.objectContaining({ reason: 'account_locked' }),
      }),
    );
  });
});
