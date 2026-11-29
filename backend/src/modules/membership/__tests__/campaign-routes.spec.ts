import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * CZ-LIVE-05 regression: the admin loyalty-campaign endpoints existed in the
 * service/repository/schema layers but were never exposed over HTTP, so the
 * frontend received Fastify 404 for GET/POST /admin/membership/campaigns.
 * SAFETY: getPool and audit logging are mocked; no database or Live access.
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

import { listCampaignsHandler, createCampaignHandler } from '../presentation/membership.controller.js';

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

describe('CZ-LIVE-05 admin loyalty campaign routes', () => {
  it('registers GET and POST with the existing membership.campaigns permission', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/membership.routes.ts', import.meta.url)),
      'utf8',
    );
    expect(source).toContain("app.get('/admin/membership/campaigns', { preHandler: [requirePermission(['membership.campaigns'])] }");
    expect(source).toContain("app.post('/admin/membership/campaigns', { preHandler: [requirePermission(['membership.campaigns'])] }");
  });

  it('lists campaigns in the { data: [...] } contract expected by the frontend', async () => {
    const rows = [{
      id: 1,
      name: 'Weekend double points',
      points_multiplier: '2.00',
      start_date: '2026-11-28T00:00:00.000Z',
      end_date: '2026-11-30T00:00:00.000Z',
      is_active: 1,
    }];
    mocks.execute.mockResolvedValueOnce([rows]);
    const reply = res();

    await listCampaignsHandler(req(), reply);

    expect(String(mocks.execute.mock.calls[0][0])).toContain('FROM loyalty_campaigns');
    expect(reply.out.sent).toEqual({ data: rows });
  });

  it('returns a legitimate empty list without inventing data', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    const reply = res();

    await listCampaignsHandler(req(), reply);
    expect(reply.out.sent).toEqual({ data: [] });
  });

  it('creates a campaign from the frontend payload and audits the mutation', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 42 }]);
    const reply = res();
    const body = {
      name: 'Weekend double points',
      pointsMultiplier: 2,
      startDate: '2026-11-28',
      endDate: '2026-11-30',
    };

    await createCampaignHandler(req({ body }), reply);

    const sql = String(mocks.execute.mock.calls[0][0]);
    expect(sql).toContain('INSERT INTO loyalty_campaigns');
    expect(mocks.execute.mock.calls[0][1]).toEqual([
      'Weekend double points', null, 2, '2026-11-28', '2026-11-30', 1, null,
    ]);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ data: { id: 42 } });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: 1,
      action: 'LOYALTY_CAMPAIGN.CREATE',
      entityType: 'loyalty_campaign',
      entityId: 42,
    }));
  });

  it('rejects invalid campaign input before reaching the database', async () => {
    const reply = res();
    await expect(createCampaignHandler(req({ body: { name: '', pointsMultiplier: -1, startDate: 'x', endDate: 'y' } }), reply))
      .rejects.toThrow();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
