import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B — Module 17 (approvals data repositories).
 *
 * SAFETY: getPool is mocked and deliberately fails in the transaction cases.
 * No database, Docker, migration, seed, Live or financial environment is
 * accessed. These specs pin SQL ownership, bind order and caller-owned
 * commit/rollback boundaries.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute }),
}));

import { approvalRequestRepository } from '../infrastructure/repositories/approval-request.repository.js';
import { approvalOrganisationRepository } from '../infrastructure/repositories/approval-organisation.repository.js';

const norm = (value: unknown): string => String(value).replace(/\s+/g, ' ').trim();

beforeEach(() => {
  mocks.execute.mockReset().mockResolvedValue([[], []]);
});

describe('W17 — approval request repository owns filtering and lifecycle SQL', () => {
  it('keeps dynamic status/type predicates, bind order and interpolated pagination', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: 2 }], []])
      .mockResolvedValueOnce([[{ id: 1 }], []]);
    const filters = { status: 'pending', type: 'seller', page: 2, limit: 10 };

    await expect(approvalRequestRepository.countRegistrationRequests(filters)).resolves.toBe(2);
    const rows = await approvalRequestRepository.findPendingRegistrationRequests(filters);
    expect(rows).toHaveLength(1);

    expect(norm(mocks.execute.mock.calls[0][0])).toBe(
      'SELECT COUNT(*) as total FROM organisation_upgrade_requests r WHERE r.status = ? AND r.registration_type = ?',
    );
    expect(norm(mocks.execute.mock.calls[1][0])).toContain(
      'LEFT JOIN subscription_plans sp ON sp.id = r.requested_plan_id WHERE r.status = ? AND r.registration_type = ? ORDER BY r.created_at DESC LIMIT 10 OFFSET 10',
    );
    expect(mocks.execute.mock.calls.map((call) => call[1])).toEqual([
      ['pending', 'seller'],
      ['pending', 'seller'],
    ]);
  });

  it('uses the 1 = 1 fallback and reports zero for an empty count result', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 0 }], []]);

    await expect(approvalRequestRepository.countRegistrationRequests({ page: 1, limit: 20 })).resolves.toBe(0);

    expect(norm(mocks.execute.mock.calls[0][0])).toBe(
      'SELECT COUNT(*) as total FROM organisation_upgrade_requests r WHERE 1 = 1',
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([]);
  });

  it('keeps the pending-only guard and returns an empty row set without throwing', async () => {
    const rows = await approvalRequestRepository.findPendingRegistrationRequestById(404);

    expect(rows).toEqual([]);
    expect(norm(mocks.execute.mock.calls[0][0])).toBe(
      "SELECT * FROM organisation_upgrade_requests WHERE id = ? AND status = 'pending'",
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([404]);
  });

  it('owns the rejection update with admin id, notes then request id', async () => {
    await approvalRequestRepository.rejectRegistrationRequest(7, 'duplicate', 42);

    expect(norm(mocks.execute.mock.calls[0][0])).toBe(
      "UPDATE organisation_upgrade_requests SET status = 'rejected', approved_by = ?, approved_at = NOW(), notes = ? WHERE id = ?",
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([7, 'duplicate', 42]);
  });

  it('propagates pool failures unchanged', async () => {
    const error = new Error('pool failed');
    mocks.execute.mockRejectedValueOnce(error);

    await expect(approvalRequestRepository.findPendingRegistrationRequestById(1)).rejects.toBe(error);
  });
});

describe('W17 — approval organisation repository owns lookup and routing SQL', () => {
  it('keeps org-type slug lookup, type update and owner lookup bind order', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ id: 5 }], []])
      .mockResolvedValueOnce([{}, []])
      .mockResolvedValueOnce([[{ owner_id: 77 }], []]);

    await expect(approvalOrganisationRepository.findOrganisationTypeIdBySlug('shop')).resolves.toBe(5);
    await approvalOrganisationRepository.updateOrganisationType(5, 88);
    await expect(approvalOrganisationRepository.findOrganisationOwner(88)).resolves.toEqual({ owner_id: 77 });

    expect(mocks.execute.mock.calls.map((call) => norm(call[0]))).toEqual([
      'SELECT id FROM organisation_types WHERE slug = ? LIMIT 1',
      'UPDATE organisations SET org_type_id = ? WHERE id = ?',
      'SELECT owner_id FROM organisations WHERE id = ?',
    ]);
    expect(mocks.execute.mock.calls.map((call) => call[1])).toEqual([
      ['shop'], [5, 88], [88],
    ]);
  });

  it('returns null for missing lookup rows', async () => {
    await expect(approvalOrganisationRepository.findOrganisationTypeIdBySlug('missing')).resolves.toBeNull();
    await expect(approvalOrganisationRepository.findOrganisationOwner(404)).resolves.toBeNull();
  });
});

describe('W17 — repository accepts an external executor without owning transactions', () => {
  function makeConnection(executeImpl: (...args: any[]) => Promise<unknown>) {
    return {
      execute: vi.fn(executeImpl),
      beginTransaction: vi.fn(async () => undefined),
      commit: vi.fn(async () => undefined),
      rollback: vi.fn(async () => undefined),
      release: vi.fn(),
    };
  }

  it('writes through the supplied connection and lets the caller commit', async () => {
    mocks.execute.mockImplementation(() => { throw new Error('pool must not be used inside a transaction'); });
    const conn = makeConnection(async () => [[], []]);

    await conn.beginTransaction();
    await approvalRequestRepository.rejectRegistrationRequest(9, 'x', 42, conn as any);
    await conn.commit();

    expect(conn.execute).toHaveBeenCalledTimes(1);
    expect(norm(conn.execute.mock.calls[0][0])).toContain("status = 'rejected'");
    expect(conn.execute.mock.calls[0][1]).toEqual([9, 'x', 42]);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.commit).toHaveBeenCalledTimes(1);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('propagates a connection failure and lets the caller roll back', async () => {
    mocks.execute.mockImplementation(() => { throw new Error('pool must not be used inside a transaction'); });
    const error = new Error('connection failed');
    const conn = makeConnection(async () => { throw error; });

    await conn.beginTransaction();
    await expect(
      approvalRequestRepository.rejectRegistrationRequest(9, 'x', 42, conn as any),
    ).rejects.toBe(error);
    await conn.rollback();

    expect(conn.execute).toHaveBeenCalledTimes(1);
    expect(conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(conn.rollback).toHaveBeenCalledTimes(1);
    expect(conn.commit).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });
});
