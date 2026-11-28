import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B — Module 23 (realtime) application/repository boundary.
 *
 * SAFETY: getPool is mocked. No database, Docker, migration, seed or Live
 * environment is accessed. These specs pin the SQL/bind order and user scope
 * moved into socket-room.repository.ts and the room-resolution business rules
 * that must stay in SocketRoomManager.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  getPool: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    error: mocks.logError,
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
  }),
}));

import { SocketRoomManager, socketRoomManager } from '../application/socket-room-manager.js';

const ORG_SQL = 'SELECT organisation_id FROM user_organisations WHERE user_id = ?';
const BRANCH_SQL = 'SELECT ub.branch_id FROM user_branches ub WHERE ub.user_id = ?';
const SELLER_SQL = 'SELECT organisation_id FROM seller_profiles WHERE user_id = ? AND organisation_id IS NOT NULL AND deleted_at IS NULL';
const ROLE_SQL = 'SELECT r.slug FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND ur.is_active = TRUE';

function seed(...rowSets: unknown[][]): void {
  mocks.execute.mockReset();
  for (const rows of rowSets) {
    mocks.execute.mockResolvedValueOnce([rows]);
  }
  mocks.execute.mockResolvedValue([[]]);
}

function sqlCalls() {
  return mocks.execute.mock.calls.map((call: any[]) => ({ sql: String(call[0]), params: call[1] as unknown[] }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getPool.mockReturnValue({ execute: mocks.execute });
  mocks.execute.mockResolvedValue([[]]);
  seed([], [], [], []);
});

describe('Wave B — socket room data access lives in the repository', () => {
  it('keeps the four exact SQL statements, their order, bind values and user scope', async () => {
    seed(
      [{ organisation_id: 11 }, { organisation_id: 12 }],
      [{ branch_id: 21 }],
      [{ organisation_id: 31 }],
      [{ slug: 'super_admin' }],
    );

    const rooms = await new SocketRoomManager().resolveRoomsForUser(7);

    expect(rooms).toEqual([
      'user:7', 'organisation:11', 'organisation:12', 'branch:21',
      'marketplace:seller:31', 'superadmin', 'admin', 'finance',
    ]);
    expect(sqlCalls()).toEqual([
      { sql: ORG_SQL, params: [7] },
      { sql: BRANCH_SQL, params: [7] },
      { sql: SELLER_SQL, params: [7] },
      { sql: ROLE_SQL, params: [7] },
    ]);
    expect(mocks.getPool).toHaveBeenCalledTimes(1);
  });

  it('has no DB alias or SQL left in the application service', () => {
    const source = readFileSync(
      new URL('../application/socket-room-manager.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toContain('getPool');
    expect(source).not.toContain('pool.execute');
    expect(source).not.toContain('pool.query');
    expect(source).not.toContain('SELECT ');
  });
});

describe('Wave B — retained socket room business rules', () => {
  it('accepts the hyphenated super-admin slug and omits the player room', async () => {
    seed([], [], [], [{ slug: 'coach' }, { slug: 'super-admin' }]);

    expect(await new SocketRoomManager().resolveRoomsForUser(42)).toEqual([
      'user:42', 'superadmin', 'admin', 'finance',
    ]);
  });

  it('adds the player room for ordinary roles and for completely empty results', async () => {
    seed([], [], [], [{ slug: 'coach' }, { slug: 'admin' }]);
    expect(await socketRoomManager.resolveRoomsForUser(5)).toEqual(['user:5', 'player']);

    seed([], [], [], []);
    expect(await socketRoomManager.resolveRoomsForUser(6)).toEqual(['user:6', 'player']);
  });

  it('repeats the admin rooms for every matching super-admin row (original shaping)', async () => {
    seed([], [], [], [{ slug: 'super_admin' }, { slug: 'super-admin' }]);

    expect(await new SocketRoomManager().resolveRoomsForUser(9)).toEqual([
      'user:9', 'superadmin', 'admin', 'finance', 'superadmin', 'admin', 'finance',
    ]);
  });

  it('swallows a query error, logs the original message and returns rooms gathered so far', async () => {
    const failure = new Error('branch query failed');
    mocks.execute.mockReset();
    mocks.execute.mockResolvedValueOnce([[{ organisation_id: 11 }]]);
    mocks.execute.mockRejectedValueOnce(failure);

    const rooms = await new SocketRoomManager().resolveRoomsForUser(17);

    expect(rooms).toEqual(['user:17', 'organisation:11']);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      { err: failure, userId: 17 },
      'room.resolve_failed',
    );
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it('propagates a getPool failure because pool acquisition stays outside the catch', async () => {
    const failure = new Error('pool unavailable');
    mocks.getPool.mockImplementationOnce(() => { throw failure; });

    await expect(new SocketRoomManager().resolveRoomsForUser(23)).rejects.toBe(failure);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});
