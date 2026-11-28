import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * P7-03 Wave B — Module 20 (coaches) state-service/repository boundary.
 * SAFETY: getPool is mocked; no database, Docker, Live or financial access.
 */
const db = vi.hoisted(() => {
  const conn = {
    execute: vi.fn(),
    beginTransaction: vi.fn(),
    commit: vi.fn(),
    rollback: vi.fn(),
    release: vi.fn(),
  };
  return { execute: vi.fn(), getConnection: vi.fn(), conn };
});

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: db.execute, getConnection: db.getConnection }),
}));

import {
  CoachSessionStateService,
  InvalidTransitionError,
  coachSessionStateService,
} from '../application/coach-session-state.service.js';

const sql = (value: unknown) => String(value).replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.resetAllMocks();
  db.getConnection.mockResolvedValue(db.conn);
  db.conn.beginTransaction.mockResolvedValue(undefined);
  db.conn.commit.mockResolvedValue(undefined);
  db.conn.rollback.mockResolvedValue(undefined);
});

function queueConnResults(insertResult: unknown = { insertId: 91 }) {
  db.conn.execute
    .mockResolvedValueOnce([{ affectedRows: 1 }])
    .mockResolvedValueOnce([insertResult])
    .mockResolvedValueOnce([[{ id: 7, status: 'accepted' }]]);
}

describe('coach session state service has no direct database access', () => {
  it('application source contains no pool/connection calls', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../application/coach-session-state.service.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'getConnection(', 'pool.execute', 'pool.query', 'conn.execute', 'conn.query',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('coachSessionDataRepository');
  });
});

describe('transition lifecycle', () => {
  it('applies an accepted transition with exact SQL, bind order and commit', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'requested' }]]);
    queueConnResults({ insertId: 91 });

    const result = await coachSessionStateService.transition(
      7, 'accepted', { id: 3, role: 'coach' },
    );

    expect(db.execute.mock.calls[0][0]).toBe('SELECT * FROM coach_sessions WHERE id = ? LIMIT 1');
    expect(db.execute.mock.calls[0][1]).toEqual([7]);
    expect(db.getConnection).toHaveBeenCalledTimes(1);
    expect(db.conn.beginTransaction).toHaveBeenCalledTimes(1);
    expect(db.conn.execute.mock.calls[0][0]).toBe(
      'UPDATE coach_sessions SET responded_at = ?, status = ? WHERE id = ?',
    );
    expect(db.conn.execute.mock.calls[0][1][0]).toBeInstanceOf(Date);
    expect(db.conn.execute.mock.calls[0][1].slice(1)).toEqual(['accepted', 7]);
    expect(sql(db.conn.execute.mock.calls[1][0])).toBe(
      'INSERT INTO coach_session_events (session_id, event, actor_id, actor_role, metadata) VALUES (?, ?, ?, ?, ?)',
    );
    expect(db.conn.execute.mock.calls[1][1]).toEqual([7, 'accepted', 3, 'coach', null]);
    expect(db.conn.execute.mock.calls[2][0]).toBe('SELECT * FROM coach_sessions WHERE id = ?');
    expect(db.conn.execute.mock.calls[2][1]).toEqual([7]);
    expect(db.conn.commit.mock.invocationCallOrder[0])
      .toBeGreaterThan(db.conn.execute.mock.invocationCallOrder[2]);
    expect(db.conn.rollback).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ session: { id: 7, status: 'accepted' }, eventId: 91 });
  });

  it('appends cancellation metadata columns in the original order', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'confirmed' }]]);
    queueConnResults({ insertId: 92 });

    await coachSessionStateService.transition(7, 'cancelled', { id: 4, role: 'admin' }, {
      cancelledBy: 44, reason: 'weather',
    });

    expect(db.conn.execute.mock.calls[0][0]).toBe(
      'UPDATE coach_sessions SET cancelled_by = ?, cancellation_reason = ?, status = ? WHERE id = ?',
    );
    expect(db.conn.execute.mock.calls[0][1]).toEqual([44, 'weather', 'cancelled', 7]);
    expect(db.conn.execute.mock.calls[1][1][1]).toBe('cancelled');
    expect(db.conn.execute.mock.calls[1][1][4]).toBe('{"cancelledBy":44,"reason":"weather"}');
  });

  it('appends proposal metadata and maps the court_selected event', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'accepted' }]]);
    queueConnResults({ insertId: 93 });
    const proposedStartTime = '2026-12-01T10:00:00Z';

    await coachSessionStateService.transition(7, 'pending_acceptance', { id: 9, role: 'player' }, {
      proposedStartTime,
      proposedEndTime: '2026-12-01T11:00:00Z',
      proposedCourtId: 12,
    });

    expect(db.conn.execute.mock.calls[0][0]).toBe(
      'UPDATE coach_sessions SET proposed_start_time = ?, proposed_end_time = ?, proposed_court_id = ?, status = ? WHERE id = ?',
    );
    expect(db.conn.execute.mock.calls[0][1]).toEqual([
      proposedStartTime, '2026-12-01T11:00:00Z', 12, 'pending_acceptance', 7,
    ]);
    expect(db.conn.execute.mock.calls[1][1][1]).toBe('court_selected');
  });

  it('omits optional metadata fields that are absent or falsy', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'requested' }]]);
    queueConnResults();

    await coachSessionStateService.transition(7, 'cancelled', { id: 4, role: 'admin' }, {
      cancelledBy: 0, reason: '',
    });

    expect(db.conn.execute.mock.calls[0][0]).toBe(
      'UPDATE coach_sessions SET status = ? WHERE id = ?',
    );
    expect(db.conn.execute.mock.calls[0][1]).toEqual(['cancelled', 7]);
  });

  it('preserves the canonical event-name mapping for started transitions', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'confirmed' }]]);
    queueConnResults();

    await coachSessionStateService.transition(7, 'in_progress', { id: 3, role: 'coach' });

    expect(db.conn.execute.mock.calls[1][1][1]).toBe('started');
  });
});

describe('idempotency, validation and empty results', () => {
  it('returns the latest existing event id without opening a transaction', async () => {
    db.execute
      .mockResolvedValueOnce([[{ id: 7, status: 'accepted' }]])
      .mockResolvedValueOnce([[{ id: 55 }, { id: 54 }]]);

    await expect(
      coachSessionStateService.transition(7, 'accepted', { id: 3, role: 'coach' }),
    ).resolves.toEqual({ session: { id: 7, status: 'accepted' }, eventId: 55 });

    expect(db.execute.mock.calls[1][0]).toBe(
      'SELECT id FROM coach_session_events WHERE session_id = ? AND event = ? ORDER BY id DESC LIMIT 1',
    );
    expect(db.execute.mock.calls[1][1]).toEqual([7, 'accepted']);
    expect(db.getConnection).not.toHaveBeenCalled();
    expect(db.conn.execute).not.toHaveBeenCalled();
  });

  it('returns eventId 0 when already in target state and no event exists', async () => {
    db.execute
      .mockResolvedValueOnce([[{ id: 7, status: 'cancelled' }]])
      .mockResolvedValueOnce([[]]);

    const result = await coachSessionStateService.transition(
      7, 'cancelled', { id: 4, role: 'admin' },
    );

    expect(result).toEqual({ session: { id: 7, status: 'cancelled' }, eventId: 0 });
    expect(db.getConnection).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for an empty session lookup', async () => {
    db.execute.mockResolvedValueOnce([[]]);

    await expect(
      coachSessionStateService.transition(7, 'accepted', { id: 3, role: 'coach' }),
    ).rejects.toMatchObject({ name: 'NotFoundError', statusCode: 404, errorCode: 'NOT_FOUND' });
    expect(db.getConnection).not.toHaveBeenCalled();
  });

  it('rejects an invalid transition before acquiring a connection', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'completed' }]]);

    await expect(
      coachSessionStateService.transition(7, 'in_progress', { id: 3, role: 'coach' }),
    ).rejects.toBeInstanceOf(InvalidTransitionError);
    expect(db.getConnection).not.toHaveBeenCalled();
    expect(coachSessionStateService.getAllowedTransitions('completed')).toEqual([]);
    expect(coachSessionStateService.getAllowedTransitions('requested')).toEqual([
      'accepted', 'declined', 'counter_proposal', 'cancelled',
    ]);
  });
});

describe('transaction failure and error propagation', () => {
  it('rolls back and rethrows the original error when the event insert fails', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'requested' }]]);
    const failure = new Error('insert failed');
    db.conn.execute
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockRejectedValueOnce(failure);

    await expect(
      coachSessionStateService.transition(7, 'accepted', { id: 3, role: 'coach' }),
    ).rejects.toBe(failure);

    expect(db.conn.rollback).toHaveBeenCalledTimes(1);
    expect(db.conn.commit).not.toHaveBeenCalled();
    expect(db.conn.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back when beginTransaction fails and releases the connection', async () => {
    db.execute.mockResolvedValueOnce([[{ id: 7, status: 'requested' }]]);
    const failure = new Error('begin failed');
    db.conn.beginTransaction.mockRejectedValueOnce(failure);

    await expect(
      coachSessionStateService.transition(7, 'accepted', { id: 3, role: 'coach' }),
    ).rejects.toBe(failure);
    expect(db.conn.rollback).toHaveBeenCalledTimes(1);
    expect(db.conn.release).toHaveBeenCalledTimes(1);
  });

  it('propagates lookup errors unchanged', async () => {
    const failure = new Error('lookup failed');
    db.execute.mockRejectedValueOnce(failure);
    await expect(coachSessionStateService.getTimeline(7)).rejects.toBe(failure);
  });
});

describe('standalone event operations', () => {
  it('logEvent serializes metadata and returns the insert id', async () => {
    db.execute.mockResolvedValueOnce([{ insertId: 81 }]);
    await expect(
      coachSessionStateService.logEvent(7, 'note', { id: 3, role: 'coach' }, { note: 'ok' }),
    ).resolves.toBe(81);
    expect(sql(db.execute.mock.calls[0][0])).toBe(
      'INSERT INTO coach_session_events (session_id, event, actor_id, actor_role, metadata) VALUES (?, ?, ?, ?, ?)',
    );
    expect(db.execute.mock.calls[0][1]).toEqual([7, 'note', 3, 'coach', '{"note":"ok"}']);
  });

  it('getTimeline returns all rows ordered by creation time', async () => {
    const rows = [{ id: 2, event: 'accepted' }, { id: 1, event: 'requested' }];
    db.execute.mockResolvedValueOnce([rows]);
    await expect(coachSessionStateService.getTimeline(7)).resolves.toEqual(rows);
    expect(db.execute.mock.calls[0][0]).toBe(
      'SELECT * FROM coach_session_events WHERE session_id = ? ORDER BY created_at ASC',
    );
    expect(db.execute.mock.calls[0][1]).toEqual([7]);
  });

  it('validateTransition keeps the unchanged error message', () => {
    expect(() => new CoachSessionStateService().validateTransition('declined', 'accepted'))
      .toThrow("Cannot transition from 'declined' to 'accepted'");
  });
});
