import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * CZ-LIVE-06 regression: the reward catalog schema/domain/service/repository
 * already existed, but no HTTP route was exposed and the admin page called the
 * consumer URL. SAFETY: getPool, env and audit logging are mocked; no database
 * or Live access.
 */
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  execute: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ query: mocks.query, execute: mocks.execute }),
}));
vi.mock('../../../config/env.js', () => ({
  env: {
    NODE_ENV: 'test', DB_HOST: 'localhost', DB_PORT: 3306, DB_USER: 'test',
    DB_PASSWORD: 'test', DB_NAME: 'test', REDIS_HOST: 'localhost', REDIS_PORT: 6379,
  },
}));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: vi.fn() },
}));
vi.mock('../application/membership-plan.service.js', () => ({
  membershipPlanService: { list: vi.fn(), find: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), options: vi.fn() },
}));
vi.mock('../application/user-membership.service.js', () => ({
  userMembershipService: { assign: vi.fn(), renew: vi.fn(), cancel: vi.fn(), getByUser: vi.fn(), getActive: vi.fn(), getHistory: vi.fn() },
}));
vi.mock('../../audit-log/index.js', () => ({
  recordAudit: (...args: unknown[]) => mocks.recordAudit(...args),
}));

import { listRewardsHandler, createRewardHandler } from '../presentation/membership.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 1, ip: '127.0.0.1', headers: {}, ...overrides };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    header() { return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.execute.mockResolvedValue([[]]);
});

describe('CZ-LIVE-06 admin reward catalog routes', () => {
  it('registers GET and POST with the existing membership.rewards permission', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/membership.routes.ts', import.meta.url)),
      'utf8',
    );
    expect(source).toContain("app.get('/admin/membership/rewards', { preHandler: [requirePermission(['membership.rewards'])] }");
    expect(source).toContain("app.post('/admin/membership/rewards', { preHandler: [requirePermission(['membership.rewards'])] }");
  });

  it('lists rewards in the { data: [...] } contract expected by the frontend', async () => {
    const rows = [{
      id: 3,
      name: 'Free booking',
      reward_type: 'free_booking',
      points_cost: 500,
      reward_value: '0.00',
      quantity: 4,
      is_active: 1,
    }];
    mocks.execute.mockResolvedValueOnce([rows]);
    const reply = res();

    await listRewardsHandler(req(), reply);

    const sql = String(mocks.execute.mock.calls[0][0]);
    expect(sql).toContain('FROM reward_catalog');
    expect(sql).toContain('is_active = ?');
    expect(reply.out.sent).toEqual({ data: rows });
  });

  it('returns a legitimate empty list without inventing data', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    const reply = res();

    await listRewardsHandler(req(), reply);
    expect(reply.out.sent).toEqual({ data: [] });
  });

  it('creates a reward from the frontend payload and audits the mutation', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 9 }]);
    const reply = res();
    const body = {
      name: 'Free booking',
      pointsCost: 500,
      rewardType: 'free_booking',
      rewardValue: 0,
      quantity: 4,
    };

    await createRewardHandler(req({ body }), reply);

    const sql = String(mocks.execute.mock.calls[0][0]);
    expect(sql).toContain('INSERT INTO reward_catalog');
    expect(mocks.execute.mock.calls[0][1]).toEqual([
      'Free booking', null, 500, 'free_booking', 0, 4, 1,
    ]);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ data: { id: 9 } });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 1,
      action: 'REWARD_CATALOG.CREATE',
      entityType: 'reward_catalog',
      entityId: 9,
    }));
  });

  it('rejects invalid or out-of-enum input before reaching the database', async () => {
    const reply = res();
    await expect(createRewardHandler(req({
      body: { name: '', pointsCost: -1, rewardType: 'unsupported', rewardValue: -5, quantity: 0 },
    }), reply)).rejects.toThrow();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
