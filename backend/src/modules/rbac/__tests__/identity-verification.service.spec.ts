import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'test-not-a-real-password';
  process.env.DB_NAME = 'test_not_a_real_database';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
});

const db = vi.hoisted(() => ({ execute: vi.fn(), query: vi.fn(), getConnection: vi.fn() }));
const repo = vi.hoisted(() => ({
  getIdentityVerificationUser: vi.fn(),
  getIdentityVerificationRoles: vi.fn(),
}));
const platform = vi.hoisted(() => ({ isPlatformAdmin: vi.fn(), hasGlobalPermission: vi.fn() }));
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
const bus = vi.hoisted(() => ({ emit: vi.fn() }));
const rating = vi.hoisted(() => ({ recalculateSelfDeclaredForUser: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));
vi.mock('../infrastructure/repositories/rbac.repository.js', () => ({ rbacRepository: repo }));
vi.mock('../../../shared/middleware/org-access.js', () => platform);
vi.mock('../../audit-log/index.js', () => audit);
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({ eventBusV2: bus }));
vi.mock('../../match-result/application/rating/rating.service.js', () => ({ ratingService: rating }));
vi.mock('../../../shared/command/command-pipeline.js', () => ({ commandPipeline: { execute: vi.fn() } }));
vi.mock('../../booking/commands/cancel-booking.command.js', () => ({
  cancelBookingHandler: { validate: vi.fn(), execute: vi.fn(), events: vi.fn() },
}));

import { rbacService } from '../application/rbac.service.js';

function setAllowedTarget(id: number): void {
  repo.getIdentityVerificationUser.mockResolvedValue([
    {
      userId: id,
      identityLabel: `Identity Label ${id}`,
      accountStatus: 'active',
      // Deliberately polluted with forbidden data that must never be mapped.
      email: `secret${id}@example.invalid`,
      phone_number: '+10000000000',
      password_hash: 'polluted-secret',
    },
  ]);
  repo.getIdentityVerificationRoles.mockResolvedValue([
    {
      roleName: 'Org Admin',
      roleSlug: 'org-admin',
      organisationId: 25,
      organisationName: 'Shop 1',
      expiresAt: null,
    },
  ]);
}

describe('C8-R2 identity verification service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getIdentityVerificationUser.mockReset();
    repo.getIdentityVerificationRoles.mockReset();
    platform.isPlatformAdmin.mockReset().mockResolvedValue(false);
    platform.hasGlobalPermission.mockReset().mockResolvedValue(false);
    setAllowedTarget(176);
  });

  it.each([176, 177, 179])('maps the minimal DTO for target %i', async (id) => {
    setAllowedTarget(id);

    const result = await rbacService.getIdentityVerification(id);

    expect(result).toEqual({
      userId: id,
      identityLabel: `Identity Label ${id}`,
      accountStatus: 'active',
      isPlatformAdmin: false,
      roles: [
        {
          roleName: 'Org Admin',
          roleSlug: 'org-admin',
          organisationId: 25,
          organisationName: 'Shop 1',
          expiresAt: null,
        },
      ],
    });
    expect(Object.keys(result).sort()).toEqual([
      'accountStatus',
      'identityLabel',
      'isPlatformAdmin',
      'roles',
      'userId',
    ]);
  });

  it('uses strict global checks for effective platform-admin status', async () => {
    platform.isPlatformAdmin.mockResolvedValueOnce(true);
    expect((await rbacService.getIdentityVerification(176)).isPlatformAdmin).toBe(true);

    platform.hasGlobalPermission.mockResolvedValueOnce(true);
    expect((await rbacService.getIdentityVerification(177)).isPlatformAdmin).toBe(true);
    expect(platform.hasGlobalPermission).toHaveBeenCalledWith(177, 'platform.admin');

    expect((await rbacService.getIdentityVerification(179)).isPlatformAdmin).toBe(false);
  });

  it('fails closed on missing or ambiguous target rows', async () => {
    repo.getIdentityVerificationUser.mockResolvedValueOnce([]);
    await expect(rbacService.getIdentityVerification(176)).rejects.toMatchObject({
      statusCode: 404,
      errorCode: 'NOT_FOUND',
      message: 'Verification target not available',
    });

    repo.getIdentityVerificationUser.mockResolvedValueOnce([
      { userId: 176, identityLabel: 'A', accountStatus: 'active' },
      { userId: 176, identityLabel: 'B', accountStatus: 'active' },
    ]);
    await expect(rbacService.getIdentityVerification(176)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('performs no writes and no audit call', async () => {
    await rbacService.getIdentityVerification(176);

    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
    expect(db.query).not.toHaveBeenCalled();
    expect(db.getConnection).not.toHaveBeenCalled();
  });
});
