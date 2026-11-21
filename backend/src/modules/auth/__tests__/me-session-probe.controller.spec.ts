import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

/** Env keys overridden at module-load time; restored verbatim after the suite. */
const { savedEnv } = vi.hoisted(() => {
  const keys = [
    'NODE_ENV', 'DB_HOST', 'DB_PORT', 'DB_USER',
    'DB_PASSWORD', 'DB_NAME', 'REDIS_HOST', 'REDIS_PORT',
  ];
  const savedEnv: Record<string, string | undefined> = {};
  for (const key of keys) savedEnv[key] = process.env[key];

  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test-not-a-real-password';
  process.env.DB_NAME = 'test_not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';

  return { savedEnv };
});

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const {
  resolveSessionUserId,
  getProfile,
  findActiveSession,
  getRefreshToken,
  clearAuthCookies,
  hashToken,
} = vi.hoisted(() => ({
  resolveSessionUserId: vi.fn(),
  getProfile: vi.fn(),
  findActiveSession: vi.fn(),
  getRefreshToken: vi.fn(),
  clearAuthCookies: vi.fn(),
  hashToken: vi.fn(),
}));

vi.mock('../../../shared/middleware/auth.middleware.js', () => ({ resolveSessionUserId }));
vi.mock('../application/auth.service.js', () => ({ authService: { getProfile } }));
vi.mock('../infrastructure/repositories/session.repository.js', () => ({
  sessionRepository: { findActiveSessionByRefreshTokenHash: findActiveSession },
}));
vi.mock('../../../shared/utils/auth-cookies.js', () => ({
  setAuthCookies: vi.fn(),
  clearAuthCookies,
  sanitizeAuthPayload: vi.fn(),
  getRefreshToken,
  getSessionToken: vi.fn(),
}));
vi.mock('../../../shared/utils/token.js', () => ({
  generateSessionToken: vi.fn(),
  generateRefreshToken: vi.fn(),
  hashToken,
  generateUUID: vi.fn(),
  generateQRToken: vi.fn(),
}));
vi.mock('../../../database/mysql.js', () => ({
  getPool: vi.fn(),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));
vi.mock('../../brute-force/index.js', () => ({ bruteForceService: {} }));

import { meHandler } from '../presentation/auth.controller.js';

function makeReply() {
  return {
    send: vi.fn(),
    status: vi.fn(),
  };
}

describe('meHandler refresh-token probe — Rule 12 Batch 1D', () => {
  beforeEach(() => {
    for (const spy of [resolveSessionUserId, getProfile, findActiveSession, getRefreshToken, clearAuthCookies, hashToken]) {
      spy.mockReset();
    }
    resolveSessionUserId.mockResolvedValue(null);
  });

  it('valid refresh probe: 200 { user: null } with cookies untouched', async () => {
    getRefreshToken.mockReturnValue('raw-refresh-token');
    hashToken.mockReturnValue('hashed-refresh-token');
    findActiveSession.mockResolvedValue([{ user_id: 7 }]);
    const reply = makeReply();

    await meHandler({} as any, reply as any);

    expect(getRefreshToken).toHaveBeenCalledWith(expect.anything());
    expect(hashToken).toHaveBeenCalledWith('raw-refresh-token');
    expect(findActiveSession).toHaveBeenCalledWith('hashed-refresh-token');
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.send).toHaveBeenCalledWith({ user: null });
    expect(clearAuthCookies).not.toHaveBeenCalled();
  });

  it('invalid / inactive refresh probe: 200 { user: null } with both cookies cleared', async () => {
    getRefreshToken.mockReturnValue('raw-refresh-token');
    hashToken.mockReturnValue('hashed-refresh-token');
    findActiveSession.mockResolvedValue([]);
    const reply = makeReply();

    await meHandler({} as any, reply as any);

    expect(findActiveSession).toHaveBeenCalledWith('hashed-refresh-token');
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.send).toHaveBeenCalledWith({ user: null });
    expect(clearAuthCookies).toHaveBeenCalledTimes(1);
    expect(clearAuthCookies).toHaveBeenCalledWith(reply);
  });

  it('no refresh cookie: repository is not called, cookies are cleared, 200 { user: null }', async () => {
    getRefreshToken.mockReturnValue(null);
    const reply = makeReply();

    await meHandler({} as any, reply as any);

    expect(hashToken).not.toHaveBeenCalled();
    expect(findActiveSession).not.toHaveBeenCalled();
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.send).toHaveBeenCalledWith({ user: null });
    expect(clearAuthCookies).toHaveBeenCalledTimes(1);
    expect(clearAuthCookies).toHaveBeenCalledWith(reply);
  });

  it('database error: the same error is propagated without a fabricated response', async () => {
    const error = new Error('db down');
    getRefreshToken.mockReturnValue('raw-refresh-token');
    hashToken.mockReturnValue('hashed-refresh-token');
    findActiveSession.mockRejectedValue(error);
    const reply = makeReply();

    await expect(meHandler({} as any, reply as any)).rejects.toBe(error);

    expect(reply.send).not.toHaveBeenCalled();
    expect(clearAuthCookies).not.toHaveBeenCalled();
  });

  it('authenticated session: profile is returned and refresh probe is not called', async () => {
    const user = { id: 42, fullName: 'Test User' };
    resolveSessionUserId.mockResolvedValue(42);
    getProfile.mockResolvedValue(user);
    const reply = makeReply();

    await meHandler({} as any, reply as any);

    expect(getProfile).toHaveBeenCalledWith(42);
    expect(getRefreshToken).not.toHaveBeenCalled();
    expect(hashToken).not.toHaveBeenCalled();
    expect(findActiveSession).not.toHaveBeenCalled();
    expect(clearAuthCookies).not.toHaveBeenCalled();
    expect(reply.status).not.toHaveBeenCalled();
    expect(reply.send).toHaveBeenCalledWith({ user });
  });
});
