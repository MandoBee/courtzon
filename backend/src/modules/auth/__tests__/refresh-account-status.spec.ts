import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P4-02 / B5 — refresh-after-suspension regression (application layer).
 *
 * SAFETY: getPool is mocked. No database, Redis, Docker, Live or Paymob access.
 * The real AuthService.refresh() runs against mocked repositories so the exact
 * rotation ordering and account-status gate are observable without writes.
 */

const m = vi.hoisted(() => ({
  findById: vi.fn(),
  findByRefreshTokenHash: vi.fn(),
  revoke: vi.fn(),
  sessionCreate: vi.fn(),
  countActiveForUser: vi.fn(),
  revokeOldestForUser: vi.fn(),
  getUserPermissionKeys: vi.fn(),
  findOrCreate: vi.fn(),
  getSportInterestIds: vi.fn(),
  getEmergencyContacts: vi.fn(),
  findActiveUserRoleSlugs: vi.fn(),
  emit: vi.fn(),
  recordAudit: vi.fn(),
  queueAdd: vi.fn(),
}));

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'not-a-real-user';
  process.env.DB_PASSWORD = 'not-a-real-password';
  process.env.DB_NAME = 'refresh_security_never_connected';
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(), query: vi.fn() }),
}));
vi.mock('../../../shared/utils/password.js', () => ({
  hashPassword: (plain: string) => `hashed:${plain}`,
  verifyPassword: (plain: string, hash: string) => hash === `hashed:${plain}`,
}));
vi.mock('../../../shared/utils/token.js', () => ({
  generateSessionToken: () => 'NEW_SESSION_TOKEN_VALUE',
  generateRefreshToken: () => 'NEW_REFRESH_TOKEN_VALUE',
  generateUUID: () => 'uuid-fixed',
  hashToken: (token: string) => `hash:${token}`,
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: m.emit, on: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: m.recordAudit }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: m.queueAdd },
}));
vi.mock('../infrastructure/repositories/user.repository.js', () => ({
  userRepository: {
    findById: m.findById,
    getSportInterestIds: m.getSportInterestIds,
    getEmergencyContacts: m.getEmergencyContacts,
    findByPhone: vi.fn(),
    findByEmail: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/session.repository.js', () => ({
  sessionRepository: {
    findByRefreshTokenHash: m.findByRefreshTokenHash,
    revoke: m.revoke,
    create: m.sessionCreate,
    countActiveForUser: m.countActiveForUser,
    revokeOldestForUser: m.revokeOldestForUser,
  },
}));
vi.mock('../infrastructure/repositories/device.repository.js', () => ({
  DeviceRepository: class { findOrCreate = m.findOrCreate; },
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: { getUserPermissionKeys: m.getUserPermissionKeys },
}));
vi.mock('../../payment/infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {},
}));
vi.mock('../infrastructure/repositories/auth-registration.repository.js', () => ({
  authRegistrationRepository: { findActiveUserRoleSlugs: m.findActiveUserRoleSlugs },
}));

import { AuthService } from '../application/auth.service.js';
import {
  AccountNotActiveError,
  InvalidRefreshTokenError,
  SessionExpiredError,
} from '../domain/auth.errors.js';

const service = new AuthService();
const USER_ID = 4242;
const SESSION_ID = 11;
const future = (ms: number) => new Date(Date.now() + ms).toISOString();

const userRow = (overrides: Record<string, unknown> = {}) => ({
  id: USER_ID,
  account_status: 'active',
  deleted_at: null,
  full_name: 'Test User',
  email: 't@t.local',
  phone_number: '0123456789',
  ...overrides,
});

const sessionRow = (overrides: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  user_id: USER_ID,
  expires_at: future(60_000),
  refresh_token_expires_at: future(3_600_000),
  is_revoked: false,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.findByRefreshTokenHash.mockResolvedValue(sessionRow());
  m.findById.mockResolvedValue(userRow());
  // The repository now returns true only when the atomic active-user insert
  // actually created a row; older mocks returned undefined and are compatible.
  m.sessionCreate.mockResolvedValue(true);
  m.countActiveForUser.mockResolvedValue(0);
  m.revoke.mockResolvedValue(undefined);
  m.revokeOldestForUser.mockResolvedValue(undefined);
  m.getUserPermissionKeys.mockResolvedValue([]);
  m.findActiveUserRoleSlugs.mockResolvedValue([]);
  m.getSportInterestIds.mockResolvedValue([]);
  m.getEmergencyContacts.mockResolvedValue([]);
  m.findOrCreate.mockResolvedValue(null);
});

describe('B5 — active account refresh keeps existing behaviour', () => {
  it('rotates exactly once and returns the replacement session', async () => {
    const result = await service.refresh('a-valid-refresh-token');

    expect(m.findByRefreshTokenHash).toHaveBeenCalledWith('hash:a-valid-refresh-token');
    expect(m.revoke).toHaveBeenCalledTimes(1);
    expect(m.revoke).toHaveBeenCalledWith(SESSION_ID);
    expect(m.sessionCreate).toHaveBeenCalledTimes(1);
    expect(result.session.sessionToken).toBe('NEW_SESSION_TOKEN_VALUE');
    expect(result.session.refreshToken).toBe('NEW_REFRESH_TOKEN_VALUE');
  });

  it('revokes the presented session BEFORE creating the replacement', async () => {
    await service.refresh('a-valid-refresh-token');

    expect(m.revoke.mock.invocationCallOrder[0]).toBeLessThan(m.sessionCreate.mock.invocationCallOrder[0]);
  });

  it('still reads the authoritative user state from the repository', async () => {
    await service.refresh('a-valid-refresh-token');
    expect(m.findById).toHaveBeenCalledWith(USER_ID);
  });
});

describe('B5 — non-active accounts must never receive a replacement session', () => {
  it('rejects a suspended account and creates no session', async () => {
    m.findById.mockResolvedValue(userRow({ account_status: 'suspended' }));

    await expect(service.refresh('refresh-token')).rejects.toBeInstanceOf(AccountNotActiveError);
    expect(m.sessionCreate).not.toHaveBeenCalled();
    expect(m.revoke).toHaveBeenCalledWith(SESSION_ID);
  });

  it('rejects a banned/inactive account and creates no session', async () => {
    m.findById.mockResolvedValue(userRow({ account_status: 'banned' }));

    await expect(service.refresh('refresh-token')).rejects.toBeInstanceOf(AccountNotActiveError);
    expect(m.sessionCreate).not.toHaveBeenCalled();
  });

  it('rejects a deleted account and creates no session', async () => {
    // findById filters deleted_at IS NULL, so a deleted user is absent.
    m.findById.mockResolvedValue(null);

    await expect(service.refresh('refresh-token')).rejects.toBeInstanceOf(AccountNotActiveError);
    expect(m.sessionCreate).not.toHaveBeenCalled();
  });

  it('rejects a missing user safely without leaking account details', async () => {
    m.findById.mockResolvedValue(null);

    let caught: any;
    try { await service.refresh('refresh-token'); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AccountNotActiveError);
    expect(String(caught.message)).not.toContain('deleted_at');
    expect(String(caught.message)).not.toMatch(/hash:|NEW_|token/i);
  });
});

describe('B5 — invalid sessions keep their existing rejection behavior', () => {
  it('unknown / revoked token is rejected without creating a session', async () => {
    m.findByRefreshTokenHash.mockResolvedValue(null);

    await expect(service.refresh('unknown')).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    expect(m.revoke).not.toHaveBeenCalled();
    expect(m.sessionCreate).not.toHaveBeenCalled();
  });

  it('expired refresh token is revoked and rejected', async () => {
    m.findByRefreshTokenHash.mockResolvedValue(sessionRow({
      refresh_token_expires_at: new Date(Date.now() - 1000).toISOString(),
    }));

    await expect(service.refresh('expired')).rejects.toBeInstanceOf(SessionExpiredError);
    expect(m.revoke).toHaveBeenCalledWith(SESSION_ID);
    expect(m.sessionCreate).not.toHaveBeenCalled();
  });
});

describe('B5 — race / ordering protection', () => {
  it('refuses to return a session if the account became non-active before INSERT', async () => {
    // Models the atomic INSERT ... SELECT on users: the DB sees the account as
    // inactive at insert time and creates zero rows.
    m.sessionCreate.mockResolvedValue(false);

    await expect(service.refresh('refresh-token')).rejects.toBeInstanceOf(AccountNotActiveError);
    expect(m.sessionCreate).toHaveBeenCalledTimes(1);
  });

  it('does not create a session when createSession sees an inactive user', async () => {
    // A status change between refresh() check and createSession() is caught by
    // the second authoritative check inside createSession().
    let calls = 0;
    m.findById.mockImplementation(async () => {
      calls += 1;
      return calls === 1 ? userRow() : userRow({ account_status: 'suspended' });
    });

    await expect(service.refresh('refresh-token')).rejects.toBeInstanceOf(AccountNotActiveError);
    expect(m.sessionCreate).not.toHaveBeenCalled();
  });
});
