import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * P7-03 Wave B — Module 17 (approvals application layer).
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed, Live or
 * financial environment is accessed. These specs pin the business rules,
 * error type, tenant scope, event publication and response shaping that stay
 * in ApprovalService after the data access moved into named repositories.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getConnection: vi.fn(),
  emit: vi.fn(),
  getTemplateRoleBySlug: vi.fn(),
  cloneRoleForOrg: vi.fn(),
  assignRole: vi.fn(),
  setUserRoleScope: vi.fn(),
  activate: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, getConnection: mocks.getConnection }),
}));
vi.mock('../../../shared/event-bus/index.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getTemplateRoleBySlug: mocks.getTemplateRoleBySlug,
    cloneRoleForOrg: mocks.cloneRoleForOrg,
    assignRole: mocks.assignRole,
    setUserRoleScope: mocks.setUserRoleScope,
  },
}));
vi.mock('../../organisations/application/subscription-activation.service.js', () => ({
  tryActivateSubscriptionRequest: mocks.activate,
}));

import { ApprovalService } from '../application/approval.service.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';

const service = new ApprovalService();
const norm = (value: unknown): string => String(value).replace(/\s+/g, ' ').trim();
const sqls = (): string[] => mocks.execute.mock.calls.map((call) => norm(call[0]));

beforeEach(() => {
  mocks.execute.mockReset().mockResolvedValue([[], []]);
  mocks.getConnection.mockReset();
  mocks.emit.mockReset();
  mocks.getTemplateRoleBySlug.mockReset().mockResolvedValue(null);
  mocks.cloneRoleForOrg.mockReset().mockResolvedValue(0);
  mocks.assignRole.mockReset().mockResolvedValue(0);
  mocks.setUserRoleScope.mockReset().mockResolvedValue(undefined);
  mocks.activate.mockReset().mockResolvedValue({ activated: false, deferred: false });
});

describe('W17 — approval application has no direct data access', () => {
  it.each(['../application/approval.service.ts'])('%s contains no pool/connection/SQL primitives', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of [
      'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
    ]) {
      expect(source).not.toContain(token);
    }
  });
});

describe('W17 — listPendingRegistrations keeps filtering, pagination and response shape', () => {
  it('passes status/type binds in order and returns the repository rows with raw page/limit', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: 4 }], []])
      .mockResolvedValueOnce([[{ id: 1, org_name: 'Club' }], []]);

    const result = await service.listPendingRegistrations({ status: 'pending', type: 'seller', page: 2, limit: 5 });

    expect(result).toEqual({ data: [{ id: 1, org_name: 'Club' }], total: 4, page: 2, limit: 5 });
    expect(sqls()).toEqual([
      'SELECT COUNT(*) as total FROM organisation_upgrade_requests r WHERE r.status = ? AND r.registration_type = ?',
      expect.stringContaining('LEFT JOIN subscription_plans sp ON sp.id = r.requested_plan_id') as unknown as string,
    ]);
    expect(mocks.execute.mock.calls[0][1]).toEqual(['pending', 'seller']);
    expect(sqls()[1]).toContain('ORDER BY r.created_at DESC LIMIT 5 OFFSET 5');
    expect(mocks.execute.mock.calls[1][1]).toEqual(['pending', 'seller']);
  });

  it('returns an empty page for empty results and preserves the all/all fallback', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: 0 }], []])
      .mockResolvedValueOnce([[], []]);

    const result = await service.listPendingRegistrations({ status: 'all', type: 'all', page: 9, limit: 1000 });

    expect(result).toEqual({ data: [], total: 0, page: 9, limit: 1000 });
    expect(sqls()[0]).toBe('SELECT COUNT(*) as total FROM organisation_upgrade_requests r WHERE 1 = 1');
    expect(mocks.execute.mock.calls[0][1]).toEqual([]);
    expect(sqls()[1]).toContain('WHERE 1 = 1 ORDER BY r.created_at DESC LIMIT 100 OFFSET 800');
    expect(mocks.execute.mock.calls[1][1]).toEqual([]);
  });

  it('propagates a count-query failure without issuing the list query', async () => {
    const error = new Error('count failed');
    mocks.execute.mockRejectedValueOnce(error);

    await expect(service.listPendingRegistrations({ page: 1, limit: 20 })).rejects.toBe(error);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
  });
});

describe('W17 — approveRegistration keeps lifecycle, routing and org scope', () => {
  it('upgrades a player request, scopes the cloned role to the DB organisation and delegates activation', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 42, organisation_id: 88, registration_type: 'player', requested_plan_id: 3 }], []])
      .mockResolvedValueOnce([[{ id: 5 }], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[{ owner_id: 77 }], []]);
    mocks.getTemplateRoleBySlug.mockResolvedValue({ id: 11 });
    mocks.cloneRoleForOrg.mockResolvedValue(22);
    mocks.assignRole.mockResolvedValue(33);
    mocks.activate.mockResolvedValue({ activated: true, deferred: false });

    const result = await service.approveRegistration(7, 42);

    expect(result).toEqual({
      success: true,
      orgId: 88,
      registrationType: 'player',
      activated: true,
      deferred: false,
    });
    expect(sqls()).toEqual([
      "SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = 'pending'",
      'SELECT id FROM organisation_types WHERE slug = ? LIMIT 1',
      'UPDATE organisations SET org_type_id = ? WHERE id = ?',
      'SELECT owner_id FROM organisations WHERE id = ?',
    ]);
    expect(mocks.execute.mock.calls.map((call) => call[1])).toEqual([
      [42], ['shop'], [5, 88], [88],
    ]);
    expect(mocks.getTemplateRoleBySlug).toHaveBeenCalledWith('shop-admin');
    expect(mocks.cloneRoleForOrg).toHaveBeenCalledWith(11, 88);
    expect(mocks.assignRole).toHaveBeenCalledWith(77, 22, 77);
    expect(mocks.setUserRoleScope).toHaveBeenCalledWith(33, [{ scopeType: 'organisation', scopeId: 88 }]);
    expect(mocks.activate).toHaveBeenCalledWith(42, { adminId: 7, approvalNotes: 'Approved registration' });
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('skips the player-role branch for a non-player request and preserves deferred activation output', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 43, organisation_id: 99, registration_type: 'organization', requested_plan_id: null },
    ], []]);
    mocks.activate.mockResolvedValue({ activated: false, deferred: true });

    const result = await service.approveRegistration(7, 43);

    expect(result).toEqual({
      success: true,
      orgId: 99,
      registrationType: 'organization',
      activated: false,
      deferred: true,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.getTemplateRoleBySlug).not.toHaveBeenCalled();
    expect(mocks.activate).toHaveBeenCalledWith(43, { adminId: 7, approvalNotes: 'Approved registration' });
  });

  it('throws NotFoundError for an empty pending-request result and performs no follow-up work', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.approveRegistration(7, 404)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.getTemplateRoleBySlug).not.toHaveBeenCalled();
    expect(mocks.activate).not.toHaveBeenCalled();
  });
});

describe('W17 — rejectRegistration keeps lifecycle, event payload and tenant scope', () => {
  it('rejects with the exact bind order and notifies the owner resolved from the DB request', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 42, organisation_id: 88, status: 'pending' }], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[{ owner_id: 77 }], []]);

    const result = await service.rejectRegistration(7, 42, 'duplicate');

    expect(result).toEqual({ success: true, orgId: 88 });
    expect(sqls()).toEqual([
      "SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = 'pending'",
      "UPDATE organisation_upgrade_requests SET status = 'rejected', approved_by = ?, approved_at = NOW(), notes = ? WHERE id = ?",
      'SELECT owner_id FROM organisations WHERE id = ?',
    ]);
    expect(mocks.execute.mock.calls.map((call) => call[1])).toEqual([
      [42], [7, 'duplicate', 42], [88],
    ]);
    expect(mocks.emit).toHaveBeenCalledWith('organisation:rejected', {
      organisationId: 88,
      userId: 77,
      reason: 'duplicate',
    });
  });

  it('coerces a missing reason to null and falls back to the admin id when no owner row exists', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 42, organisation_id: 88 }], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[], []]);

    const result = await service.rejectRegistration(7, 42);

    expect(result).toEqual({ success: true, orgId: 88 });
    expect(mocks.execute.mock.calls[1][1]).toEqual([7, null, 42]);
    expect(mocks.execute.mock.calls[2][1]).toEqual([88]);
    expect(mocks.emit).toHaveBeenCalledWith('organisation:rejected', {
      organisationId: 88,
      userId: 7,
      reason: undefined,
    });
  });

  it('throws NotFoundError and does not emit for an empty pending-request result', async () => {
    mocks.execute.mockResolvedValueOnce([[], []]);

    await expect(service.rejectRegistration(7, 404, 'x')).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.emit).not.toHaveBeenCalled();
  });

  it('propagates an update failure without emitting the rejection event', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 42, organisation_id: 88 }], []])
      .mockRejectedValueOnce(new Error('update failed'));

    await expect(service.rejectRegistration(7, 42, 'x')).rejects.toThrow('update failed');
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.emit).not.toHaveBeenCalled();
  });
});
