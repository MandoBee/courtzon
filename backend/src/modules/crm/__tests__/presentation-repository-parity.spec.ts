import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * CRM P7-03 Wave A batch 3 — presentation/repository parity.
 *
 * SAFETY: `getPool` is mocked; no database, Docker or Live access.
 * The controller must own only request parsing, business rules, audit and
 * response shaping. All SQL and connection lifecycle belong to the repository.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getConnection: vi.fn(),
  recordAudit: vi.fn(),
}));
const conn = vi.hoisted(() => ({
  beginTransaction: vi.fn(),
  execute: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query, getConnection: mocks.getConnection }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));

import {
  listCustomersHandler,
  getCustomerHandler,
  createLeadHandler,
  updateSegmentHandler,
  launchCampaignHandler,
  refreshSegmentHandler,
} from '../presentation/crm.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 9, ip: '127.0.0.1', headers: {}, ...overrides };
}

function res(): any {
  const out: any = { sent: undefined, statusCode: 200 };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  conn.beginTransaction.mockResolvedValue(undefined);
  conn.execute.mockResolvedValue([[], []]);
  conn.commit.mockResolvedValue(undefined);
  conn.rollback.mockResolvedValue(undefined);
  conn.release.mockReturnValue(undefined);
  mocks.getConnection.mockResolvedValue(conn);
});

describe('CRM presentation has zero direct database access', () => {
  it('crm.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/crm.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('crmPresentationRepository');
  });

  it('the owning repository keeps the canonical academy_enrollments.player_id predicate', () => {
    const repository = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/crm-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    expect(repository).toContain('academy_enrollments ae WHERE ae.player_id = u.id');
    expect(repository).toContain('FROM academy_enrollments WHERE player_id = ?');
    expect(repository).not.toMatch(/academy_enrollments (?:ae )?WHERE ae?\.?user_id/);
    expect(repository).not.toContain('FROM academy_enrollments WHERE user_id');
  });
});

describe('CRM list filters, pagination and empty results', () => {
  it('listCustomers binds search + LIMIT/OFFSET exactly and preserves the pagination shape', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 3 }]]);
    mocks.query.mockResolvedValueOnce([[]]);
    const reply = res();

    await listCustomersHandler(req({ query: { search: 'nad', page: '2', limit: '5' } }), reply);

    expect(String(mocks.execute.mock.calls[0][0])).toContain('WHERE u.deleted_at IS NULL');
    expect(mocks.execute.mock.calls[0][1]).toEqual(['%nad%', '%nad%', '%nad%']);
    const [mainSql, mainParams] = mocks.query.mock.calls[0];
    expect(String(mainSql)).toContain('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)');
    expect(String(mainSql)).toContain('LIMIT ? OFFSET ?');
    expect(mainParams).toEqual(['%nad%', '%nad%', '%nad%', 5, 5]);
    expect(reply.out.sent).toEqual({ data: [], pagination: { page: 2, limit: 5, total: 3, totalPages: 1 } });
  });

  it('getCustomer stops after the user lookup when the customer does not exist', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    await expect(getCustomerHandler(req({ params: { id: '404' } }), res()))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});

describe('CRM create/update result handling and business rules', () => {
  it('createLead uses the repository insertId and returns 201 with the same payload', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 42 }]);
    const reply = res();

    await createLeadHandler(req({ body: { fullName: 'Lead A' } }), reply);

    const [sql, params] = mocks.execute.mock.calls[0];
    expect(String(sql)).toContain('INSERT INTO leads');
    expect(params).toEqual(['manual', 'Lead A', null, null, null, null, 9]);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ data: { id: 42 } });
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'CRM.LEAD.CREATE', entityId: 42,
    }));
  });

  it('updateSegment propagates not-found without issuing the follow-up write', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);
    await expect(updateSegmentHandler(req({ params: { id: '7' }, body: { name: 'X' } }), res()))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('launchCampaign rejects an active campaign before issuing the status update', async () => {
    mocks.execute.mockResolvedValueOnce([[{ id: 3, status: 'active' }]]);
    await expect(launchCampaignHandler(req({ params: { id: '3' } }), res()))
      .rejects.toMatchObject({ statusCode: 400, message: 'Campaign can only be launched from draft or paused status' });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});

describe('CRM transactional concurrency path — segment refresh', () => {
  it('refreshes members inside one transaction and returns the unchanged response shape', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 5, name: 'Has Orders', rules_json: JSON.stringify({
        operator: 'and',
        conditions: [{ field: 'has_order' }, { field: 'is_active', value: true }],
      }) }]])
      .mockResolvedValueOnce([[{ id: 11 }]]);
    const reply = res();

    await refreshSegmentHandler(req({ params: { id: '5' } }), reply);

    const memberSql = String(mocks.execute.mock.calls[1][0]);
    expect(memberSql).toContain('EXISTS (SELECT 1 FROM orders WHERE buyer_id = u.id)');
    expect(memberSql).toContain("u.account_status = 'active'");
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
    expect(reply.out.sent).toEqual({ data: { id: 5, memberCount: 1 } });
  });

  it('rolls back and releases when a member write fails', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 5, rules_json: null }]])
      .mockResolvedValueOnce([[{ id: 11 }]]);
    conn.execute.mockRejectedValueOnce(new Error('write failed'));

    await expect(refreshSegmentHandler(req({ params: { id: '5' } }), res()))
      .rejects.toThrow('write failed');

    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalledTimes(1);
  });
});
