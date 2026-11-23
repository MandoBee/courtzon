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

import { getIdentityVerificationHandler } from '../presentation/rbac.controller.js';

const FORBIDDEN_TOKENS = [
  'email',
  'phone',
  'birth',
  'last_login',
  'emergency',
  'bio',
  'password',
  'credential',
  'token',
  'cookie',
  'session',
  'otp',
  'permission',
  'scopes',
  'user_role',
  'avatar',
  'booking',
  'order',
  'financial',
];

function makeReply(): any {
  const reply: any = {
    payload: undefined,
    statusCode: 200,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(payload: unknown) {
      this.payload = payload;
      return this;
    },
  };
  return reply;
}

describe('C8-R2 identity verification response PII exclusion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getIdentityVerificationUser.mockResolvedValue([
      {
        userId: 176,
        identityLabel: 'Opaque Identity Label',
        accountStatus: 'active',
        email: 'secret@example.invalid',
        phone_number: '+10000000000',
        birth_date: '2000-01-01',
        last_login_ip: '127.0.0.1',
        emergency_contact_name: 'Forbidden Contact',
        bio: 'forbidden biography',
        password_hash: 'forbidden-hash',
        session_token: 'forbidden-token',
        permissions: ['platform.admin'],
        user_role_scopes: [{ scopeType: 'organisation', scopeId: 35 }],
      },
    ]);
    repo.getIdentityVerificationRoles.mockResolvedValue([
      {
        roleName: 'Org Admin',
        roleSlug: 'org-admin',
        organisationId: 25,
        organisationName: 'Shop 1',
        expiresAt: null,
        permissionKeys: ['users.view'],
        user_role_scopes: [{ scopeType: 'organisation', scopeId: 35 }],
      },
    ]);
    platform.isPlatformAdmin.mockResolvedValue(false);
    platform.hasGlobalPermission.mockResolvedValue(false);
  });

  it('returns only the approved response-key allowlist', async () => {
    const reply = makeReply();
    const request = { params: { userId: '176' }, id: 'request-176' } as any;

    await getIdentityVerificationHandler(request, reply);

    expect(reply.statusCode).toBe(200);
    expect(Object.keys(reply.payload).sort()).toEqual(['data', 'meta']);
    expect(Object.keys(reply.payload.meta).sort()).toEqual(['requestId', 'timestamp']);
    expect(Object.keys(reply.payload.data).sort()).toEqual([
      'accountStatus',
      'identityLabel',
      'isPlatformAdmin',
      'roles',
      'userId',
    ]);
    expect(reply.payload.data.roles).toHaveLength(1);
    expect(Object.keys(reply.payload.data.roles[0]).sort()).toEqual([
      'expiresAt',
      'organisationId',
      'organisationName',
      'roleName',
      'roleSlug',
    ]);
  });

  it('never serialises prohibited PII, credentials, sessions, scopes, or audit writes', async () => {
    const reply = makeReply();
    const request = { params: { userId: '176' }, id: 'request-176' } as any;

    await getIdentityVerificationHandler(request, reply);

    const serialized = JSON.stringify(reply.payload).toLowerCase();
    for (const token of FORBIDDEN_TOKENS) {
      expect(serialized).not.toContain(token.toLowerCase());
    }
    expect(serialized).not.toContain('secret@example.invalid');
    expect(serialized).not.toContain('forbidden-hash');
    expect(serialized).not.toContain('forbidden-token');

    expect(audit.recordAudit).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
    expect(db.query).not.toHaveBeenCalled();
    expect(db.getConnection).not.toHaveBeenCalled();
  });
});
