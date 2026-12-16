import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B — Module 14 (auth) application/repository boundary.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
 * financial environment is accessed. These specs pin the SQL and bind order
 * that moved into auth-registration.repository.ts, plus the business rules,
 * error types, token flow and tenant scope that must stay in AuthService.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getCountryPhoneCode: vi.fn(),
  findByPhone: vi.fn(),
  findByEmail: vi.fn(),
  findByPhoneWithStatus: vi.fn(),
  findByEmailWithStatus: vi.fn(),
  create: vi.fn(),
  createPlayerProfile: vi.fn(),
  createWallet: vi.fn(),
  assignPlayerRole: vi.fn(),
  setSportInterestIds: vi.fn(),
  findById: vi.fn(),
  getSportInterestIds: vi.fn(),
  getEmergencyContacts: vi.fn(),
  updateLastLogin: vi.fn(),
  createResetToken: vi.fn(),
  findResetToken: vi.fn(),
  updatePassword: vi.fn(),
  markResetTokenUsed: vi.fn(),
  sessionCreate: vi.fn(),
  countActiveForUser: vi.fn(),
  revokeOldestForUser: vi.fn(),
  revoke: vi.fn(),
  findByRefreshTokenHash: vi.fn(),
  revokeAllForUser: vi.fn(),
  getTemplateRoleBySlug: vi.fn(),
  cloneRoleForOrg: vi.fn(),
  assignRole: vi.fn(),
  setUserRoleScope: vi.fn(),
  getUserPermissionKeys: vi.fn(),
  getPlanPrice: vi.fn(),
  getUserDefaultCurrency: vi.fn(),
  approveRegistration: vi.fn(),
  findOrCreate: vi.fn(),
  createGatewayIntention: vi.fn(),
  emit: vi.fn(),
  recordAudit: vi.fn(),
  queueAdd: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../../shared/utils/password.js', () => ({
  hashPassword: (plain: string) => `hashed:${plain}`,
  verifyPassword: (plain: string, hash: string) => hash === `hashed:${plain}`,
}));
vi.mock('../../../shared/utils/token.js', () => ({
  generateSessionToken: () => 'session-token',
  generateRefreshToken: () => 'refresh-token',
  generateUUID: () => 'uuid-fixed',
  hashToken: (token: string) => `hash:${token}`,
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: mocks.queueAdd },
}));
vi.mock('../infrastructure/repositories/user.repository.js', () => ({
  userRepository: {
    getCountryPhoneCode: mocks.getCountryPhoneCode,
    findByPhone: mocks.findByPhone,
    findByEmail: mocks.findByEmail,
    findByPhoneWithStatus: mocks.findByPhoneWithStatus,
    findByEmailWithStatus: mocks.findByEmailWithStatus,
    create: mocks.create,
    createPlayerProfile: mocks.createPlayerProfile,
    createWallet: mocks.createWallet,
    assignPlayerRole: mocks.assignPlayerRole,
    setSportInterestIds: mocks.setSportInterestIds,
    findById: mocks.findById,
    getSportInterestIds: mocks.getSportInterestIds,
    getEmergencyContacts: mocks.getEmergencyContacts,
    updateLastLogin: mocks.updateLastLogin,
    createResetToken: mocks.createResetToken,
    findResetToken: mocks.findResetToken,
    updatePassword: mocks.updatePassword,
    markResetTokenUsed: mocks.markResetTokenUsed,
  },
}));
vi.mock('../infrastructure/repositories/session.repository.js', () => ({
  sessionRepository: {
    create: mocks.sessionCreate,
    countActiveForUser: mocks.countActiveForUser,
    revokeOldestForUser: mocks.revokeOldestForUser,
    revoke: mocks.revoke,
    findByRefreshTokenHash: mocks.findByRefreshTokenHash,
    revokeAllForUser: mocks.revokeAllForUser,
  },
}));
vi.mock('../infrastructure/repositories/device.repository.js', () => ({
  DeviceRepository: class {
    findOrCreate = mocks.findOrCreate;
  },
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getTemplateRoleBySlug: mocks.getTemplateRoleBySlug,
    cloneRoleForOrg: mocks.cloneRoleForOrg,
    assignRole: mocks.assignRole,
    setUserRoleScope: mocks.setUserRoleScope,
    getUserPermissionKeys: mocks.getUserPermissionKeys,
  },
}));
vi.mock('../../payment/infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    getPlanPrice: mocks.getPlanPrice,
    getUserDefaultCurrency: mocks.getUserDefaultCurrency,
  },
}));
vi.mock('../../approvals/application/approval.service.js', () => ({
  approvalService: { approveRegistration: mocks.approveRegistration },
}));
vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: { createGatewayIntention: mocks.createGatewayIntention },
}));

import { authService } from '../application/auth.service.js';
import { InvalidCredentialsError, SessionExpiredError } from '../domain/auth.errors.js';
import { ValidationError } from '../../../shared/errors/app-error.js';

interface Reply {
  rows?: unknown[];
  error?: unknown;
}

let executeQueue: Reply[] = [];
let queryQueue: Reply[] = [];

mocks.execute.mockImplementation(async (sql: unknown) => {
  if (!executeQueue.length) throw new Error(`Unexpected SQL on execute: ${String(sql).slice(0, 70)}`);
  const next = executeQueue.shift() as Reply;
  if (next.error) throw next.error;
  return next.rows ?? [[], []];
});
mocks.query.mockImplementation(async () => {
  if (!queryQueue.length) return [[], []];
  const next = queryQueue.shift() as Reply;
  if (next.error) throw next.error;
  return next.rows ?? [[], []];
});

function seedExecute(...replies: Reply[]): void {
  executeQueue = [...replies];
}
function seedQuery(...replies: Reply[]): void {
  queryQueue = [...replies];
}
function sqlCalls() {
  return mocks.execute.mock.calls.map(([sql, params]) => ({
    sql: String(sql).replace(/\s+/g, ' ').trim(),
    params: params as unknown[] | undefined,
  }));
}
function queryCalls() {
  return mocks.query.mock.calls.map(([sql, params]) => ({
    sql: String(sql).replace(/\s+/g, ' ').trim(),
    params: params as unknown[] | undefined,
  }));
}

const userRow = {
  id: 4242,
  public_id: 'pub-1',
  full_name: 'Test User',
  email: 't@t.local',
  phone_number: '0123456789',
  full_phone: '+2490123456789',
  gender: 'male',
  birth_date: null,
  language_id: null,
  timezone: 'UTC',
  dark_mode: 'system',
  is_public: 1,
  main_sport_id: null,
  main_level_id: null,
  account_status: 'active',
  password_hash: 'hashed:secret123',
};

const baseRegisterInput = {
  countryId: 1,
  phoneNumber: '0123456789',
  fullName: 'Test User',
  email: 't@t.local',
  password: 'secret123',
  gender: 'male',
} as any;
const meta = { ip: '127.0.0.1', userAgent: 'vitest' };

beforeEach(() => {
  vi.clearAllMocks();
  executeQueue = [];
  queryQueue = [];
  mocks.getCountryPhoneCode.mockResolvedValue('+249');
  mocks.findByPhone.mockResolvedValue(null);
  mocks.findByEmail.mockResolvedValue(null);
  mocks.findByPhoneWithStatus.mockResolvedValue(null);
  mocks.findByEmailWithStatus.mockResolvedValue(null);
  mocks.create.mockResolvedValue(4242);
  mocks.createPlayerProfile.mockResolvedValue(undefined);
  mocks.createWallet.mockResolvedValue(undefined);
  mocks.assignPlayerRole.mockResolvedValue(undefined);
  mocks.setSportInterestIds.mockResolvedValue(undefined);
  mocks.findById.mockResolvedValue(userRow);
  mocks.getSportInterestIds.mockResolvedValue([]);
  mocks.getEmergencyContacts.mockResolvedValue([]);
  mocks.updateLastLogin.mockResolvedValue(undefined);
  mocks.createResetToken.mockResolvedValue(undefined);
  mocks.findResetToken.mockResolvedValue(null);
  mocks.updatePassword.mockResolvedValue(undefined);
  mocks.markResetTokenUsed.mockResolvedValue(undefined);
  mocks.sessionCreate.mockResolvedValue(undefined);
  mocks.countActiveForUser.mockResolvedValue(0);
  mocks.revokeOldestForUser.mockResolvedValue(undefined);
  mocks.revoke.mockResolvedValue(undefined);
  mocks.findByRefreshTokenHash.mockResolvedValue(null);
  mocks.revokeAllForUser.mockResolvedValue(undefined);
  mocks.getTemplateRoleBySlug.mockResolvedValue({ id: 9 });
  mocks.cloneRoleForOrg.mockResolvedValue(91);
  mocks.assignRole.mockResolvedValue(92);
  mocks.setUserRoleScope.mockResolvedValue(undefined);
  mocks.getUserPermissionKeys.mockResolvedValue([]);
  mocks.getPlanPrice.mockResolvedValue(null);
  mocks.getUserDefaultCurrency.mockResolvedValue('USD');
  mocks.approveRegistration.mockResolvedValue(undefined);
  mocks.findOrCreate.mockResolvedValue(1);
  mocks.createGatewayIntention.mockResolvedValue({ success: true, paymentId: 77, clientSecret: 'secret' });
  mocks.queueAdd.mockResolvedValue(undefined);
  seedQuery({ rows: [[{ role_slug: 'player' }], []] });
});

describe('P7-03 W14 — data access ownership / registration SQL', () => {
  it('base register keeps hashes, profile/wallet/role writes and session shaping with no service SQL', async () => {
    const result = await authService.register(baseRegisterInput, meta);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      publicId: 'uuid-fixed',
      passwordHash: 'hashed:secret123',
      fullPhone: '+2490123456789',
    }));
    expect(mocks.createPlayerProfile).toHaveBeenCalledWith(4242, null, null);
    expect(mocks.createWallet).toHaveBeenCalledWith(4242);
    expect(mocks.assignPlayerRole).toHaveBeenCalledWith(4242);
    expect(result.session.sessionToken).toBe('session-token');
    expect(result.user.roles).toEqual(['player']);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(queryCalls()[0]).toMatchObject({
      sql: expect.stringContaining('SELECT DISTINCT r.slug as role_slug FROM user_roles ur'),
      params: [4242],
    });
  });

  it('registerPlayer emits user:registered once and seeds interests', async () => {
    const result = await authService.registerPlayer({ ...baseRegisterInput, interestedSportIds: [21] }, meta);
    expect(mocks.setSportInterestIds).toHaveBeenCalledWith(4242, [21]);
    expect(mocks.emit.mock.calls.filter(([name]) => name === 'user:registered')).toEqual([
      ['user:registered', { userId: 4242, name: 'Test User', userType: 'player' }],
    ]);
    expect((result as any).isApproved).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('registerSeller pins shop/branch/subscription/upgrade SQL and tenant-scoped binds', async () => {
    seedExecute(
      { rows: [[{ id: 7 }], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [[{ id: 3, is_internal: 0 }], []] },
      { rows: [undefined, []] },
      { rows: [{ insertId: 202 }, []] },
    );

    const result = await authService.registerSeller({
      ...baseRegisterInput,
      shopName: 'Test Shop',
      planId: 3,
      paymentMethod: 'card',
    } as any, meta);

    const calls = sqlCalls();
    expect(calls).toHaveLength(6);
    expect(calls[0]).toEqual({
      sql: "SELECT id FROM organisation_types WHERE slug = 'shop' LIMIT 1",
      params: undefined,
    });
    expect(calls[1]).toEqual({
      sql: 'INSERT INTO organisations (public_id, org_type_id, owner_id, name, slug, country_id, is_verified, is_active) VALUES (?, ?, ?, ?, ?, ?, FALSE, FALSE)',
      params: ['uuid-fixed', 7, 4242, 'Test Shop', 'test-shop-4242', 1],
    });
    expect(calls[2]).toEqual({
      sql: "INSERT INTO branches (public_id, organisation_id, name, slug, country_id, access_type, is_active) VALUES (?, ?, 'Main Branch', ?, ?, 'open', TRUE)",
      params: ['uuid-fixed', 101, 'main-branch-101', 1],
    });
    expect(calls[3]).toEqual({
      sql: 'SELECT id, is_internal FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      params: [3],
    });
    expect(calls[4]).toEqual({
      sql: "INSERT INTO organisation_subscriptions (organisation_id, plan_id, billing_cycle, subscription_status, start_date, end_date, auto_renew) VALUES (?, ?, ?, 'pending', NULL, NULL, TRUE)",
      params: [101, 3, 'monthly'],
    });
    expect(calls[5]).toEqual({
      sql: "INSERT INTO organisation_upgrade_requests (organisation_id, registration_type, requested_by, requested_plan_id, requested_plan_name, requested_price, requested_billing_cycle, chosen_payment_method, status, metadata) VALUES (?, 'seller', ?, ?, ?, ?, ?, ?, 'pending', ?)",
      params: [101, 4242, 3, null, null, 'monthly', 'card', '{"shopName":"Test Shop"}'],
    });
    expect(mocks.setUserRoleScope).toHaveBeenCalledWith(92, [{ scopeType: 'organisation', scopeId: 101 }]);
    expect(mocks.emit).toHaveBeenCalledWith('subscription:request-submitted', {
      organisationId: 101, userId: 4242, requestId: 202, requestType: 'seller',
    });
    expect(mocks.approveRegistration).toHaveBeenCalledWith(4242, 202);
    expect((result as any).isApproved).toBe(true);
  });

  it('registerSeller card flow preserves gateway amount/currency and session', async () => {
    mocks.getPlanPrice.mockResolvedValue({ planName: 'Shop Pro', priceMonthly: 50, priceYearly: 500, isUnlimited: false });
    seedExecute(
      { rows: [[{ id: 7 }], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [[{ id: 3, is_internal: 0 }], []] },
      { rows: [undefined, []] },
      { rows: [{ insertId: 202 }, []] },
    );
    const result = await authService.registerSeller({
      ...baseRegisterInput, shopName: 'Paid Shop', planId: 3,
      billingCycle: 'yearly', paymentMethod: ' card ',
    } as any, meta);
    expect(sqlCalls()[4].params).toEqual([101, 3, 'yearly']);
    expect(sqlCalls()[5].params).toEqual([
      101, 4242, 3, 'Shop Pro', 500, 'yearly', 'card', '{"shopName":"Paid Shop"}',
    ]);
    expect(mocks.createGatewayIntention).toHaveBeenCalledWith(4242, expect.objectContaining({
      referenceType: 'subscription', referenceId: 202, amount: 500, currency: 'USD', paymentMethod: 'card',
    }));
    expect(mocks.approveRegistration).not.toHaveBeenCalled();
    expect((result as any).payment).toEqual({ paymentId: 77, clientSecret: 'secret' });
    expect((result as any).session.sessionToken).toBe('session-token');
  });

  it('registerSeller empty shop-type result keeps the id=1 fallback', async () => {
    seedExecute(
      { rows: [[], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [{ insertId: 202 }, []] },
    );
    await authService.registerSeller({ ...baseRegisterInput, shopName: 'Fallback' } as any, meta);
    expect(sqlCalls()[1].params).toEqual([
      'uuid-fixed', 1, 4242, 'Fallback', 'fallback-4242', 1,
    ]);
  });

  it('registerSeller rejects an unavailable plan before subscription/upgrade writes', async () => {
    seedExecute(
      { rows: [[{ id: 7 }], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [[], []] },
    );
    await expect(authService.registerSeller({
      ...baseRegisterInput, shopName: 'No Plan', planId: 99,
    } as any, meta)).rejects.toThrow(ValidationError);
    expect(sqlCalls()).toHaveLength(4);
    expect(mocks.emit).not.toHaveBeenCalledWith('user:registered', expect.anything());
  });

  it('registerSeller rejects an internal plan', async () => {
    seedExecute(
      { rows: [[{ id: 7 }], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [[{ id: 3, is_internal: 1 }], []] },
    );
    await expect(authService.registerSeller({
      ...baseRegisterInput, shopName: 'Internal', planId: 3,
    } as any, meta)).rejects.toThrow('This subscription plan is not available for registration');
  });

  it('registerOrganization pins org-type/plan/org/subscription/upgrade SQL and tenant scope', async () => {
    seedExecute(
      { rows: [[{ id: 5, slug: 'club' }], []] },
      { rows: [[{ id: 3, plan_name: 'Club Plan', applicable_org_types: '[5]', is_internal: 0 }], []] },
      { rows: [[{ id: 5, slug: 'club' }, { id: 9, slug: 'shop' }], []] },
      { rows: [{ insertId: 101 }, []] },
      { rows: [undefined, []] },
      { rows: [{ insertId: 303 }, []] },
    );
    const result = await authService.registerOrganization({
      ...baseRegisterInput,
      orgName: 'Test Club',
      orgTypeId: 5,
      planId: 3,
      paymentMethod: 'cash',
    } as any, meta);

    const calls = sqlCalls();
    expect(calls).toHaveLength(6);
    expect(calls[0]).toEqual({
      sql: 'SELECT id, slug FROM organisation_types WHERE id = ? AND is_active = TRUE AND deleted_at IS NULL',
      params: [5],
    });
    expect(calls[1]).toEqual({
      sql: 'SELECT id, plan_name, applicable_org_types, is_internal FROM subscription_plans WHERE id = ? AND is_active = TRUE',
      params: [3],
    });
    expect(calls[2]).toEqual({
      sql: 'SELECT id, slug FROM organisation_types WHERE is_active = TRUE AND deleted_at IS NULL',
      params: undefined,
    });
    expect(calls[3]).toEqual({
      sql: 'INSERT INTO organisations (public_id, org_type_id, owner_id, name, slug, country_id, website, email, is_verified, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, FALSE, FALSE)',
      params: ['uuid-fixed', 5, 4242, 'Test Club', 'test-club-4242', 1, null, null],
    });
    expect(calls[4].params).toEqual([101, 3, 'monthly']);
    expect(calls[5]).toEqual({
      sql: "INSERT INTO organisation_upgrade_requests (organisation_id, registration_type, requested_by, requested_plan_id, requested_org_type_id, requested_plan_name, requested_price, requested_billing_cycle, chosen_payment_method, status, metadata) VALUES (?, 'organization', ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
      params: [101, 4242, 3, 5, null, null, 'monthly', 'cash', '{"orgName":"Test Club","documents":[]}'],
    });
    expect(mocks.setUserRoleScope).toHaveBeenCalledWith(92, [{ scopeType: 'organisation', scopeId: 101 }]);
    expect(mocks.emit).toHaveBeenCalledWith('organisation:created', {
      organisationId: 101, name: 'Test Club', userId: 4242,
    });
    expect(mocks.emit).toHaveBeenCalledWith('subscription:request-submitted', {
      organisationId: 101, userId: 4242, requestId: 303, requestType: 'organization',
    });
    expect(mocks.approveRegistration).toHaveBeenCalledWith(4242, 303);
    expect((result as any).isApproved).toBe(true);
  });

  it('registerOrganization rejects an excluded org type before any write', async () => {
    seedExecute({ rows: [[{ id: 9, slug: 'shop' }], []] });
    await expect(authService.registerOrganization({
      ...baseRegisterInput, orgName: 'Shop Org', orgTypeId: 9, planId: 3,
    } as any, meta)).rejects.toThrow('This organization type is not available for organization registration');
    expect(sqlCalls()).toHaveLength(1);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('registerOrganization rejects an empty plan result and leaves no upgrade row', async () => {
    seedExecute(
      { rows: [[{ id: 5, slug: 'club' }], []] },
      { rows: [[], []] },
      { rows: [[{ id: 5, slug: 'club' }], []] },
    );
    await expect(authService.registerOrganization({
      ...baseRegisterInput, orgName: 'No Plan', orgTypeId: 5, planId: 99,
    } as any, meta)).rejects.toThrow('This subscription plan is not available for organization registration');
    expect(sqlCalls()).toHaveLength(3);
  });

  it('propagates a repository SQL failure without swallowing it', async () => {
    const boom = new Error('insert failed');
    seedExecute(
      { rows: [[{ id: 7 }], []] },
      { error: boom },
    );
    await expect(authService.registerSeller({
      ...baseRegisterInput, shopName: 'Broken',
    } as any, meta)).rejects.toBe(boom);
    expect(sqlCalls()).toHaveLength(2);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});

describe('P7-03 W14 — login/token, verification and deny-safe roles', () => {
  it('login verifies password, updates last login and returns rotated tokens from the session store', async () => {
    mocks.findByPhone.mockResolvedValue(userRow);
    const result = await authService.login({
      countryCode: '+249', phoneNumber: '0123456789', password: 'secret123',
    } as any, { ...meta, rememberMe: true });
    expect(mocks.updateLastLogin).toHaveBeenCalledWith(4242, '127.0.0.1');
    expect(mocks.sessionCreate).toHaveBeenCalledWith(expect.objectContaining({
      userId: 4242,
      sessionTokenHash: 'hash:session-token',
      refreshTokenHash: 'hash:refresh-token',
    }));
    expect(result.session).toMatchObject({
      sessionToken: 'session-token', refreshToken: 'refresh-token', rememberMe: true,
    });
    expect(result.user.roles).toEqual(['player']);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(queryCalls()).toHaveLength(1);
  });

  it('login rejects a wrong password with INVALID_CREDENTIALS and creates no session', async () => {
    mocks.findByPhone.mockResolvedValue(userRow);
    await expect(authService.login({
      countryCode: '+249', phoneNumber: '0123456789', password: 'wrong',
    } as any, meta)).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it('login surfaces the account status of a deleted user', async () => {
    mocks.findByPhoneWithStatus.mockResolvedValue({ id: 4242, account_status: 'deleted', deleted_at: '2026-01-01' });
    await expect(authService.login({
      countryCode: '+249', phoneNumber: '0123456789', password: 'secret123',
    } as any, meta)).rejects.toThrow('Your account is deleted. Please wait for admin approval.');
    expect(mocks.sessionCreate).not.toHaveBeenCalled();
  });

  it('refresh revokes the old session and issues a new one; expired tokens are rejected', async () => {
    mocks.findByRefreshTokenHash.mockResolvedValueOnce({
      id: 11, user_id: 4242, expires_at: new Date(Date.now() + 60_000).toISOString(),
      refresh_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    });
    const rotated = await authService.refresh('refresh-token');
    expect(mocks.findByRefreshTokenHash).toHaveBeenCalledWith('hash:refresh-token');
    expect(mocks.revoke).toHaveBeenCalledWith(11);
    expect(rotated.session.sessionToken).toBe('session-token');

    mocks.findByRefreshTokenHash.mockResolvedValueOnce({
      id: 12, user_id: 4242, expires_at: new Date(Date.now() - 60_000).toISOString(),
      refresh_token_expires_at: new Date(Date.now() - 3_600_000).toISOString(),
    });
    await expect(authService.refresh('refresh-token')).rejects.toBeInstanceOf(SessionExpiredError);
    expect(mocks.revoke).toHaveBeenCalledWith(12);
  });

  it('checkUniqueness and temporaryVerifyEmail keep verification shaping without SQL', async () => {
    mocks.findByPhoneWithStatus.mockResolvedValue({
      id: 9, account_status: 'deleted', deleted_at: '2026-02-02',
    });
    mocks.findByEmailWithStatus.mockResolvedValue({
      id: 10, account_status: 'suspended', deleted_at: null,
    });
    const unique = await authService.checkUniqueness({
      countryId: 1, phoneNumber: '0123456789', email: 'taken@t.local',
    } as any);
    expect(unique).toEqual({
      phoneAvailable: false, emailAvailable: false,
      phoneStatus: 'deleted', phoneDeletedAt: '2026-02-02',
      emailStatus: 'suspended', emailDeletedAt: null,
    });
    mocks.findByEmail.mockResolvedValue({ email: 't@t.local' });
    expect(await authService.temporaryVerifyEmail('t@t.local')).toEqual({
      message: 'If the account exists, you can continue with password reset.',
      email: 't@t.local',
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('PLF-01 forgotPassword emits a reset link whose token is in the URL fragment, not a query string', async () => {
    mocks.findByEmail.mockResolvedValueOnce({ id: 4242, email: 't@t.local' });
    await authService.forgotPassword('t@t.local');

    expect(mocks.createResetToken).toHaveBeenCalledTimes(1);
    const resetCall = mocks.emit.mock.calls.find(([event]) => event === 'auth:password-reset');
    expect(resetCall).toBeTruthy();
    const payload = resetCall?.[1] as { resetLink?: string };
    expect(payload.resetLink).toMatch(/\/reset-password#token=[0-9a-f]{64}$/);
    expect(payload.resetLink).not.toContain('?token=');
  });

  it('resetPassword rejects expired tokens and never rewrites the password', async () => {
    mocks.findResetToken.mockResolvedValue({
      user_id: 4242, expires_at: new Date(Date.now() - 1000).toISOString(), used_at: null,
    });
    await expect(authService.resetPassword('tok', 'new-secret')).rejects.toThrow('Reset token has expired');
    expect(mocks.updatePassword).not.toHaveBeenCalled();
    expect(mocks.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('resetPassword with a valid token hashes, consumes and revokes all sessions', async () => {
    mocks.findResetToken.mockResolvedValue({
      user_id: 4242, expires_at: new Date(Date.now() + 60_000).toISOString(), used_at: null,
    });
    await authService.resetPassword('tok', 'new-secret');
    expect(mocks.updatePassword).toHaveBeenCalledWith(4242, 'hashed:new-secret');
    expect(mocks.markResetTokenUsed).toHaveBeenCalledWith('tok');
    expect(mocks.revokeAllForUser).toHaveBeenCalledWith(4242);
  });

  it('deny-safe role lookup: a role-query failure yields empty roles but does not break login', async () => {
    seedQuery({ error: new Error('roles unavailable') });
    mocks.findByPhone.mockResolvedValue(userRow);
    const result = await authService.login({
      phoneNumber: '+2490123456789', password: 'secret123',
    } as any, meta);
    expect(result.user.roles).toEqual([]);
    expect(result.session.sessionToken).toBe('session-token');
    expect(queryCalls()[0].params).toEqual([4242]);
  });
});
