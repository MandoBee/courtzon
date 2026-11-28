import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * P7-03 Wave B — Module 20 (coaches) mutation-access/repository boundary.
 * SAFETY: getPool and org-access are mocked; no database, Docker, Live or
 * financial access. Ownership, role precedence and error semantics stay in
 * the application guard.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  isPlatformAdmin: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute }),
}));
vi.mock('../../../shared/middleware/org-access.js', () => ({
  isPlatformAdmin: mocks.isPlatformAdmin,
}));

import { authorizeCoachSessionMutation } from '../application/coach-session-access.js';

const sql = (value: unknown) => String(value).replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isPlatformAdmin.mockResolvedValue(false);
});

describe('coach session access guard has no direct database access', () => {
  it('application source contains no pool/connection calls', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../application/coach-session-access.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('coachSessionDataRepository');
  });
});

describe('ownership-derived authorization', () => {
  it('authorizes the owning coach and preserves SQL, binds and response shaping', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: 15, status: 'confirmed' },
    ]]);

    await expect(
      authorizeCoachSessionMutation(7, 42, { coach: true, admin: true }),
    ).resolves.toEqual({ id: 42, role: 'coach', bookingId: 15, status: 'confirmed' });

    expect(sql(mocks.execute.mock.calls[0][0])).toBe(
      'SELECT cs.*, cp.user_id AS coach_user_id FROM coach_sessions cs LEFT JOIN coach_profiles cp ON cp.id = cs.coach_id WHERE cs.id = ?',
    );
    expect(mocks.execute.mock.calls[0][1]).toEqual([7]);
    expect(mocks.isPlatformAdmin).toHaveBeenCalledWith(42);
  });

  it('authorizes the player owner even without a linked coach profile', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 8, coach_user_id: null, player_id: '77', booking_id: null, status: 'requested' },
    ]]);

    await expect(
      authorizeCoachSessionMutation(8, 77, { player: true }),
    ).resolves.toEqual({ id: 77, role: 'player', bookingId: null, status: 'requested' });
  });

  it('coerces a numeric-string booking id and status', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 9, coach_user_id: 5, player_id: 5, booking_id: '21', status: 3 },
    ]]);

    await expect(
      authorizeCoachSessionMutation(9, 5, { coach: true }),
    ).resolves.toEqual({ id: 5, role: 'coach', bookingId: 21, status: '3' });
  });

  it('gives admin precedence over ownership when the policy allows it', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: null, status: 'scheduled' },
    ]]);
    mocks.isPlatformAdmin.mockResolvedValue(true);

    await expect(
      authorizeCoachSessionMutation(7, 42, { coach: true, admin: true }),
    ).resolves.toMatchObject({ role: 'admin' });
  });

  it('authorizes a platform admin who is not an owner', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: null, status: 'scheduled' },
    ]]);
    mocks.isPlatformAdmin.mockResolvedValue(true);

    await expect(
      authorizeCoachSessionMutation(7, 500, { admin: true }),
    ).resolves.toEqual({ id: 500, role: 'admin', bookingId: null, status: 'scheduled' });
  });

  it('rejects a caller who is neither owner nor platform admin', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: 12, status: 'scheduled' },
    ]]);

    await expect(
      authorizeCoachSessionMutation(7, 700, { coach: true, player: true, admin: true }),
    ).rejects.toMatchObject({
      name: 'ForbiddenError', statusCode: 403, errorCode: 'FORBIDDEN',
      message: 'You are not authorized to modify this session',
    });
  });

  it('never substitutes organisation membership for strict session ownership', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: 12, status: 'scheduled', organisation_id: 3 },
    ]]);

    await expect(
      authorizeCoachSessionMutation(7, 42, { player: true }),
    ).rejects.toMatchObject({ name: 'ForbiddenError', statusCode: 403 });
  });

  it('denies an owner when the endpoint policy excludes their role', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { id: 7, coach_user_id: 42, player_id: 99, booking_id: 12, status: 'scheduled' },
    ]]);

    await expect(
      authorizeCoachSessionMutation(7, 42, { player: true }),
    ).rejects.toMatchObject({ name: 'ForbiddenError', statusCode: 403 });
  });
});

describe('empty results and error propagation', () => {
  it('throws NotFoundError for an empty session lookup without checking admin roles', async () => {
    mocks.execute.mockResolvedValueOnce([[]]);

    await expect(
      authorizeCoachSessionMutation(404, 500, { admin: true }),
    ).rejects.toMatchObject({ name: 'NotFoundError', statusCode: 404, errorCode: 'NOT_FOUND' });
    expect(mocks.isPlatformAdmin).not.toHaveBeenCalled();
  });

  it('propagates lookup errors unchanged', async () => {
    const failure = new Error('lookup failed');
    mocks.execute.mockRejectedValueOnce(failure);
    await expect(
      authorizeCoachSessionMutation(7, 42, { coach: true }),
    ).rejects.toBe(failure);
    expect(mocks.isPlatformAdmin).not.toHaveBeenCalled();
  });
});
