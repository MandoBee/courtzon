import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wave A batch 8 — settlement presentation/repository parity.
 * Mocked getPool only; no real DB or containers are used.
 */
const { executeMock } = vi.hoisted(() => ({ executeMock: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: vi.fn(), getConnection: vi.fn() }),
}));
vi.mock('../application/settlement.service.js', () => ({
  settlementService: { getSettlements: vi.fn() },
}));
vi.mock('../../financial/application/booking-settlement.service.js', () => ({
  bookingSettlementService: {
    listEligible: vi.fn(), getEconomics: vi.fn(),
    settleBookingEconomics: vi.fn(), collectBookingRecovery: vi.fn(),
  },
}));

import { settlementPresentationRepository } from '../infrastructure/repositories/settlement-presentation.repository.js';
import { settlementService } from '../application/settlement.service.js';
import { bookingSettlementService } from '../../financial/application/booking-settlement.service.js';
import { getSettlementsHandler } from '../presentation/settlement.controller.js';
import {
  listEligibleBookingsHandler, settleBookingHandler,
} from '../presentation/booking-settlement.controller.js';

const presentationFiles = [
  '../../rbac/presentation/rbac.controller.ts',
  '../../settlement/presentation/booking-settlement.controller.ts',
  '../../settlement/presentation/settlement.controller.ts',
  '../../sports-engine/presentation/sports-engine.controller.ts',
  '../../support/presentation/support.controller.ts',
  '../../upload/presentation/upload.routes.ts',
];

function makeReply() {
  return {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) { this.statusCode = code; return this; },
    send(body: any) { this.payload = body; return this; },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  executeMock.mockReset();
});

describe('zero direct database access in the six presentation files', () => {
  const forbidden = [
    'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    'SELECT ', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
  ];

  it.each(presentationFiles)('%s contains no DB primitives and no raw SQL', (relativePath) => {
    const source = readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8');
    for (const token of forbidden) expect(source).not.toContain(token);
  });
});

describe('settlementPresentationRepository predicates', () => {
  it('isSuperAdmin keeps the exact SQL and [userId] parameter order', async () => {
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);

    await expect(settlementPresentationRepository.isSuperAdmin(9)).resolves.toBe(true);
    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain("r.slug IN ('super_admin', 'super-admin')");
    expect(sql).toContain('ur.is_active = TRUE LIMIT 1');
    expect(params).toEqual([9]);
  });

  it('verifyOrgAccess short-circuits on owner row and falls back to role scope', async () => {
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    await expect(settlementPresentationRepository.verifyOrgAccess(9, 77)).resolves.toBe(true);
    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(executeMock.mock.calls[0][1]).toEqual([77, 9]);

    executeMock
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);
    await expect(settlementPresentationRepository.verifyOrgAccess(9, 77)).resolves.toBe(true);
    expect(executeMock).toHaveBeenCalledTimes(3);
    expect(executeMock.mock.calls[2][0]).toContain("urs.scope_type = 'organisation'");
    expect(executeMock.mock.calls[2][1]).toEqual([9, 77]);
  });

  it('verifyOrgAccess returns false for empty rows', async () => {
    executeMock.mockResolvedValue([[], []]);
    await expect(settlementPresentationRepository.verifyOrgAccess(9, 77)).resolves.toBe(false);
  });

  it('verifyOrgOwnership keeps the [orgId, userId, userId, userId] order', async () => {
    executeMock
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);

    await expect(settlementPresentationRepository.verifyOrgOwnership(9, 77)).resolves.toBe(true);
    const [sql, params] = executeMock.mock.calls[0];
    expect(sql).toContain('owner_id = ? OR ? IN');
    expect(sql).toContain("'super_admin', 'super-admin', 'admin'");
    expect(params).toEqual([77, 9, 9, 9]);
    expect(executeMock.mock.calls[1][1]).toEqual([9, 77]);
  });

  it('propagates query errors', async () => {
    executeMock.mockRejectedValueOnce(new Error('pool failed'));
    await expect(settlementPresentationRepository.isSuperAdmin(9)).rejects.toThrow('pool failed');
  });
});

describe('booking settlement controller scope guards', () => {
  it('admin lists eligible bookings with the parsed page/limit and no forced org', async () => {
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    (bookingSettlementService.listEligible as any).mockResolvedValue({ data: [], total: 0 });

    const reply = makeReply();
    await listEligibleBookingsHandler(
      { userId: 1, query: { page: '2', limit: '5' } } as any, reply as any,
    );

    expect(bookingSettlementService.listEligible).toHaveBeenCalledWith(null, 2, 5);
    expect(reply.payload).toEqual({ data: [], total: 0 });
  });

  it('non-admin without an organisation id is forbidden', async () => {
    executeMock.mockResolvedValueOnce([[], []]);

    const reply = makeReply();
    await listEligibleBookingsHandler({ userId: 9, query: {} } as any, reply as any);

    expect(reply.statusCode).toBe(403);
    expect(reply.payload).toEqual({
      error: 'FORBIDDEN', message: 'You do not have access to this organisation',
    });
    expect(bookingSettlementService.listEligible).not.toHaveBeenCalled();
  });

  it('non-admin with a scoped organisation reaches the service', async () => {
    executeMock
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);
    (bookingSettlementService.listEligible as any).mockResolvedValue({ data: [{ id: 1 }], total: 1 });

    await listEligibleBookingsHandler(
      { userId: 9, query: { organisationId: '77' } } as any, makeReply() as any,
    );

    expect(executeMock.mock.calls[1][1]).toEqual([77, 9]);
    expect(bookingSettlementService.listEligible).toHaveBeenCalledWith(77, 1, 20);
  });

  it('settlement detail errors propagate before eligibility handling', async () => {
    (bookingSettlementService.getEconomics as any).mockResolvedValue({ organisationId: 77, eligibility: 'ELIGIBLE' });
    executeMock.mockRejectedValueOnce(new Error('access db failed'));

    await expect(settleBookingHandler(
      { userId: 1, params: { bookingId: '10' }, body: {} } as any, makeReply() as any,
    )).rejects.toThrow('access db failed');
    expect(bookingSettlementService.settleBookingEconomics).not.toHaveBeenCalled();
  });

  it('admin can settle an eligible booking with the original call signature', async () => {
    (bookingSettlementService.getEconomics as any).mockResolvedValue({ organisationId: 77, eligibility: 'ELIGIBLE' });
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    (bookingSettlementService.settleBookingEconomics as any).mockResolvedValue({ ok: true });

    const reply = makeReply();
    await settleBookingHandler(
      { userId: 1, params: { bookingId: '10' }, body: { coachAmount: 30, orgAmount: 70 } } as any,
      reply as any,
    );

    expect(bookingSettlementService.settleBookingEconomics).toHaveBeenCalledWith(10, 30, 70, 1);
    expect(reply.payload).toEqual({ ok: true });
  });
});

describe('settlement list controller scoping', () => {
  it('admin receives the unfiltered service result', async () => {
    executeMock.mockResolvedValueOnce([[{ 1: 1 }], []]);
    const result = { data: [{ organisation_id: 1 }, { organisation_id: 2 }], total: 2, page: 1, limit: 20 };
    (settlementService.getSettlements as any).mockResolvedValue(result);

    const reply = makeReply();
    await getSettlementsHandler({ userId: 1, query: { page: '1', limit: '20' } } as any, reply as any);

    expect(settlementService.getSettlements).toHaveBeenCalledWith({
      status: undefined, orgId: undefined, branchId: undefined, from: undefined, to: undefined,
      page: 1, limit: 20,
    });
    expect(reply.payload).toBe(result);
  });

  it('non-admin filters rows per organisation and recomputes total', async () => {
    const rows = [{ organisation_id: 77 }, { organisation_id: 88 }];
    executeMock
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []])
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ 1: 1 }], []]);
    (settlementService.getSettlements as any).mockResolvedValue({ data: rows, total: 2, page: 3, limit: 20 });

    const reply = makeReply();
    await getSettlementsHandler({ userId: 9, query: { orgId: '77', page: '3' } } as any, reply as any);

    expect(settlementService.getSettlements).toHaveBeenCalledWith(expect.objectContaining({ orgId: 77, page: 3 }));
    expect(executeMock.mock.calls[1][1]).toEqual([77, 9, 9, 9]);
    expect(executeMock.mock.calls[3][1]).toEqual([9, 88]);
    expect(reply.payload).toEqual({ data: rows, total: 2, page: 3, limit: 20 });
  });

  it('non-admin with no owned organisations gets an empty scoped result', async () => {
    executeMock.mockResolvedValue([[], []]);
    (settlementService.getSettlements as any).mockResolvedValue({
      data: [{ organisation_id: 88 }], total: 1, page: 1, limit: 20,
    });

    const reply = makeReply();
    await getSettlementsHandler({ userId: 9, query: {} } as any, reply as any);

    expect(reply.payload).toEqual({ data: [], total: 0, page: 1, limit: 20 });
  });
});
