import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wave A batch 8 — RBAC presentation/repository parity.
 * Mocked getPool only; no real DB or containers are used.
 */
const { executeMock } = vi.hoisted(() => ({ executeMock: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: executeMock, query: vi.fn(), getConnection: vi.fn() }),
}));
vi.mock('../application/rbac.service.js', () => ({
  rbacService: { getUserBookings: vi.fn() },
}));
vi.mock('../application/user-country-scope.js', () => ({ getUserCountryScope: vi.fn() }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: vi.fn() }));

import { rbacPresentationRepository } from '../infrastructure/repositories/rbac-presentation.repository.js';
import { getUserBookingsHandler } from '../presentation/rbac.controller.js';
import { rbacService } from '../application/rbac.service.js';
import { getUserCountryScope } from '../application/user-country-scope.js';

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

describe('rbacPresentationRepository.getCountryIdForUser', () => {
  it('keeps the original country lookup SQL and parameter order', async () => {
    executeMock.mockResolvedValueOnce([[{ country_id: 5 }], []]);

    await expect(rbacPresentationRepository.getCountryIdForUser(42)).resolves.toBe(5);
    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(executeMock.mock.calls[0][0]).toBe('SELECT country_id FROM users WHERE id = ?');
    expect(executeMock.mock.calls[0][1]).toEqual([42]);
  });

  it('returns null for an empty result', async () => {
    executeMock.mockResolvedValueOnce([[], []]);
    await expect(rbacPresentationRepository.getCountryIdForUser(404)).resolves.toBeNull();
  });

  it('propagates repository errors unchanged', async () => {
    executeMock.mockRejectedValueOnce(new Error('db down'));
    await expect(rbacPresentationRepository.getCountryIdForUser(42)).rejects.toThrow('db down');
  });
});

describe('country-scope controller guard', () => {
  it('allows a matching country and returns the original response shape', async () => {
    (getUserCountryScope as any).mockResolvedValue({ isSystem: false, countryId: 5 });
    executeMock.mockResolvedValueOnce([[{ country_id: 5 }], []]);
    (rbacService.getUserBookings as any).mockResolvedValue([{ id: 7 }]);

    const reply = makeReply();
    await getUserBookingsHandler({ userId: 1, params: { id: '42' }, query: {} } as any, reply as any);

    expect(reply.statusCode).toBe(200);
    expect(reply.payload).toEqual({ data: [{ id: 7 }] });
    expect(rbacService.getUserBookings).toHaveBeenCalledWith(42);
  });

  it('404s a mismatched country without reaching the service', async () => {
    (getUserCountryScope as any).mockResolvedValue({ isSystem: false, countryId: 5 });
    executeMock.mockResolvedValueOnce([[{ country_id: 9 }], []]);

    const reply = makeReply();
    await getUserBookingsHandler({ userId: 1, params: { id: '42' }, query: {} } as any, reply as any);

    expect(reply.statusCode).toBe(404);
    expect(reply.payload).toEqual({ error: 'NOT_FOUND', message: 'User not found' });
    expect(rbacService.getUserBookings).not.toHaveBeenCalled();
  });

  it('404s a missing target row and skips the lookup entirely for system scope', async () => {
    (getUserCountryScope as any).mockResolvedValueOnce({ isSystem: false, countryId: 5 });
    executeMock.mockResolvedValueOnce([[], []]);

    const denied = makeReply();
    await getUserBookingsHandler({ userId: 1, params: { id: '404' }, query: {} } as any, denied as any);
    expect(denied.statusCode).toBe(404);

    (getUserCountryScope as any).mockResolvedValueOnce({ isSystem: true, countryId: null });
    (rbacService.getUserBookings as any).mockResolvedValue([]);
    const allowed = makeReply();
    await getUserBookingsHandler({ userId: 1, params: { id: '404' }, query: {} } as any, allowed as any);
    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(rbacService.getUserBookings).toHaveBeenCalledWith(404);
  });
});
