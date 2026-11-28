// ============================================================================
// P7-03 Wave B — Module 25 repository boundary.
// SAFETY: getPool and runProvidedTransaction are mocked. No database, Docker,
// migration, seed, Live or financial environment is accessed. These specs pin
// moved SQL text, bind order/coercion, first-row/null behaviour, empty results,
// error propagation, row locks and transaction commit/rollback/release order.
// ============================================================================
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
});

const h = vi.hoisted(() => {
  const calls: Array<{ kind: 'query' | 'execute'; scope: 'pool' | 'conn'; sql: string; params: any[] }> = [];
  const events: string[] = [];
  let rows: any[] = [];
  let forcedError: Error | null = null;

  const executor = (scope: 'pool' | 'conn') => ({
    query: async (sql: string, params: any[] = []) => {
      calls.push({ kind: 'query', scope, sql, params });
      if (forcedError) throw forcedError;
      return [rows, []];
    },
    execute: async (sql: string, params: any[] = []) => {
      calls.push({ kind: 'execute', scope, sql, params });
      if (forcedError) throw forcedError;
      return [rows, []];
    },
  });

  const conn = {
    ...executor('conn'),
    beginTransaction: async () => { events.push('begin'); },
    commit: async () => { events.push('commit'); },
    rollback: async () => { events.push('rollback'); },
    release: () => { events.push('release'); },
  };

  const pool = {
    ...executor('pool'),
    getConnection: async () => { events.push('acquire'); return conn; },
  };

  return {
    pool,
    conn,
    calls,
    events,
    reset() {
      calls.length = 0;
      events.length = 0;
      rows = [];
      forcedError = null;
    },
    setRows(next: any[]) { rows = next; },
    setError(error: Error | null) { forcedError = error; },
  };
});

const provided = vi.hoisted(() => ({ runProvidedTransaction: vi.fn() }));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));
vi.mock('../../../database/database.transaction.js', () => ({
  runProvidedTransaction: provided.runProvidedTransaction,
}));

import { tournamentDescriptionDataRepository } from '../infrastructure/repositories/tournament-description-data.repository.js';
import { tournamentEligibilityRepository } from '../infrastructure/repositories/tournament-eligibility.repository.js';
import { tournamentRefereeRepository } from '../infrastructure/repositories/tournament-referee.repository.js';
import { tournamentTransactionRepository } from '../infrastructure/repositories/tournament-transaction.repository.js';
import { participantDrawRepository } from '../infrastructure/repositories/participant-draw.repository.js';
import { participantMemberRepository } from '../infrastructure/repositories/participant-member.repository.js';
import { teamInvitationRepository } from '../infrastructure/repositories/team-invitation.repository.js';
import { tournamentRefundRequestRepository } from '../infrastructure/repositories/tournament-refund-request.repository.js';

const normalize = (sql: string) => sql.replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.clearAllMocks();
  h.reset();
  provided.runProvidedTransaction.mockImplementation(async (_conn: any, work: () => Promise<unknown>) => {
    h.events.push('provided-begin');
    try {
      const value = await work();
      h.events.push('provided-commit');
      return value;
    } catch (err) {
      h.events.push('provided-rollback');
      throw err;
    }
  });
});

describe('Module 25 — description reference-data repository', () => {
  it('pins the four single-label queries with pass-through binds and first-row result', async () => {
    h.setRows([{ name: 'Padel' }, { name: 'Ignored' }]);

    await expect(tournamentDescriptionDataRepository.findSport('7' as any)).resolves.toEqual({ name: 'Padel' });
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT name FROM sports WHERE id = ?', params: ['7'],
    });

    h.reset();
    h.setRows([{ name: 'Knockout' }]);
    await tournamentDescriptionDataRepository.findBracketType(2);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT name FROM tournament_bracket_types WHERE id = ?', params: [2],
    });

    h.reset();
    h.setRows([{ name: 'Standard', format_type: 'doubles' }]);
    await tournamentDescriptionDataRepository.findMatchFormat(3);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT name, format_type FROM sport_formats WHERE id = ?', params: [3],
    });

    h.reset();
    h.setRows([{ name: 'Main Court' }]);
    await tournamentDescriptionDataRepository.findBranch(4);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT name FROM branches WHERE id = ?', params: [4],
    });
  });

  it('preserves the exact GROUP_CONCAT placeholder shape and string coercion', async () => {
    h.setRows([{ v: 'Beginner, Pro' }]);
    await expect(tournamentDescriptionDataRepository.findPlayerLevelLabel([3, 9])).resolves.toBe('Beginner, Pro');
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: "SELECT GROUP_CONCAT(name SEPARATOR ', ') AS v FROM player_levels WHERE id IN (?,?)",
      params: [3, 9],
    });
  });

  it('returns null/empty-string for empty rows and propagates pool errors unchanged', async () => {
    await expect(tournamentDescriptionDataRepository.findSport(1)).resolves.toBeNull();
    await expect(tournamentDescriptionDataRepository.findPlayerLevelLabel([1])).resolves.toBe('');

    h.reset();
    h.setError(new Error('db unavailable'));
    await expect(tournamentDescriptionDataRepository.findSport(1)).rejects.toThrow('db unavailable');
  });
});

describe('Module 25 — eligibility source-data repository', () => {
  it('pins the batched users/profile queries and nested bind shape', async () => {
    h.setRows([{ id: 1 }]);
    await tournamentEligibilityRepository.findUsers([1, 2]);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT id, gender, birth_date FROM users WHERE id IN (?) AND deleted_at IS NULL',
      params: [[1, 2]],
    });

    h.reset();
    h.setRows([{ user_id: 1, main_level_id: 8 }]);
    await tournamentEligibilityRepository.findPlayerProfiles([1, 2]);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'pool',
      sql: 'SELECT user_id, main_level_id FROM player_profiles WHERE user_id IN (?)',
      params: [[1, 2]],
    });
  });

  it('uses the supplied transactional executor and returns [] for no rows', async () => {
    const rows = await tournamentEligibilityRepository.findUsers([5], h.conn as any);
    expect(rows).toEqual([]);
    expect(h.calls[0].scope).toBe('conn');
    expect(h.calls[0].params).toEqual([[5]]);
  });
});

describe('Module 25 — referee lookup repository', () => {
  it('pins the active-referee query, raw first value, null and execute kind', async () => {
    h.setRows([{ user_id: 42 }, { user_id: 99 }]);
    await expect(tournamentRefereeRepository.findActiveUserId(11)).resolves.toBe(42);
    expect(h.calls[0]).toEqual({
      kind: 'execute', scope: 'pool',
      sql: 'SELECT user_id FROM referees WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      params: [11],
    });

    h.reset();
    await expect(tournamentRefereeRepository.findActiveUserId(12)).resolves.toBeNull();
  });
});

describe('Module 25 — draw/request lock repositories', () => {
  it('pins the current-draw FOR UPDATE lock and locked-status truthiness', async () => {
    h.setRows([{ status: 'locked' }]);
    await expect(participantDrawRepository.isCurrentDrawLocked(5, h.conn as any)).resolves.toBe(true);
    expect(h.calls[0]).toEqual({
      kind: 'execute', scope: 'conn',
      sql: 'SELECT status FROM tournament_draws WHERE tournament_id = ? AND is_current = 1 FOR UPDATE',
      params: [5],
    });

    h.reset();
    h.setRows([{ status: 'draft' }]);
    await expect(participantDrawRepository.isCurrentDrawLocked(5)).resolves.toBe(false);
    expect(h.calls[0].scope).toBe('pool');

    h.reset();
    await expect(participantDrawRepository.isCurrentDrawLocked(5)).resolves.toBe(false);
  });

  it('pins the replacement-request FOR UPDATE lookup with reversed bind order', async () => {
    const row = { id: 900, tournament_id: 5, status: 'pending' };
    h.setRows([row, { id: 901 }]);
    await expect(participantMemberRepository.lockReplacementRequest(5, 900, h.conn as any)).resolves.toEqual(row);
    expect(h.calls[0]).toEqual({
      kind: 'query', scope: 'conn',
      sql: 'SELECT * FROM tournament_replacement_requests WHERE id = ? AND tournament_id = ? FOR UPDATE',
      params: [900, 5],
    });

    h.reset();
    await expect(participantMemberRepository.lockReplacementRequest(5, 900, h.conn as any)).resolves.toBeNull();
  });

  it('pins lazy-expiration SQL with and without the optional participant scope', async () => {
    h.setRows([{ id: 7 }]);
    await expect(teamInvitationRepository.listOverduePendingIds(12)).resolves.toEqual([{ id: 7 }]);
    expect(normalize(h.calls[0].sql)).toBe(
      "SELECT id FROM tournament_team_invitations WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= NOW() AND participant_id = ?",
    );
    expect(h.calls[0].params).toEqual([12]);

    h.reset();
    await teamInvitationRepository.listOverduePendingIds();
    expect(normalize(h.calls[0].sql)).toBe(
      "SELECT id FROM tournament_team_invitations WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= NOW()",
    );
    expect(h.calls[0].params).toEqual([]);
  });

  it('pins the latest raw refund-request read with first-row/null behaviour', async () => {
    const row = { id: 31, registration_id: 8, status: 'pending' };
    h.setRows([row, { id: 30 }]);
    await expect(tournamentRefundRequestRepository.findLatestRawByRegistration(8)).resolves.toEqual(row);
    expect(normalize(h.calls[0].sql)).toBe(
      'SELECT * FROM tournament_registration_refund_requests WHERE registration_id = ? ORDER BY id DESC LIMIT 1',
    );
    expect(h.calls[0]).toMatchObject({ kind: 'execute', scope: 'pool' });
    expect(h.calls[0].params).toEqual([8]);

    h.reset();
    await expect(tournamentRefundRequestRepository.findLatestRawByRegistration(8)).resolves.toBeNull();
  });
});

describe('Module 25 — transaction repository lifecycle', () => {
  it('acquires, begins, commits exactly once and releases on success', async () => {
    const result = await tournamentTransactionRepository.runInTransaction(async (conn) => {
      h.events.push('work');
      expect(conn).toBe(h.conn);
      return 17;
    });
    expect(result).toBe(17);
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'commit', 'release']);
    expect(h.calls).toEqual([]);
  });

  it('honours an explicit commit without a second commit', async () => {
    await tournamentTransactionRepository.runInTransaction(async (_conn, tx) => {
      h.events.push('work');
      await tx.commit();
    });
    expect(h.events.filter((e) => e === 'commit')).toHaveLength(1);
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'commit', 'release']);
  });

  it('rolls back and releases on callback error, rethrowing unchanged', async () => {
    const boom = new Error('work failed');
    await expect(tournamentTransactionRepository.runInTransaction(async () => {
      h.events.push('work');
      throw boom;
    })).rejects.toBe(boom);
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'rollback', 'release']);
    expect(h.events).not.toContain('commit');
  });

  it('locks the tournament row before work and commits in order', async () => {
    await tournamentTransactionRepository.runWithTournamentLock(9, async (conn) => {
      h.events.push('work');
      expect(conn).toBe(h.conn);
      expect(h.calls).toEqual([{
        kind: 'query', scope: 'conn',
        sql: 'SELECT id FROM tournaments WHERE id = ? FOR UPDATE', params: [9],
      }]);
    });
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'commit', 'release']);
  });

  it('does not commit after an explicit early rollback', async () => {
    await tournamentTransactionRepository.runWithTournamentLock(9, async (_conn, tx) => {
      h.events.push('work');
      await tx.rollback();
    });
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'rollback', 'release']);
    expect(h.events).not.toContain('commit');
  });

  it('never rolls back a committed connection when post-commit work throws', async () => {
    const boom = new Error('post-commit audit failed');
    await expect(tournamentTransactionRepository.runInTransaction(async (_conn, tx) => {
      h.events.push('work');
      await tx.commit();
      throw boom;
    })).rejects.toBe(boom);

    expect(h.events).toEqual(['acquire', 'begin', 'work', 'commit', 'release']);
    expect(h.events).not.toContain('rollback');
  });

  it('rolls back exactly once when an early rollback is followed by an error', async () => {
    const boom = new Error('post-rollback failure');
    await expect(tournamentTransactionRepository.runWithTournamentLock(9, async (_conn, tx) => {
      h.events.push('work');
      await tx.rollback();
      throw boom;
    })).rejects.toBe(boom);

    expect(h.events).toEqual(['acquire', 'begin', 'work', 'rollback', 'release']);
    expect(h.events.filter((e) => e === 'rollback')).toHaveLength(1);
  });

  it('rolls back and releases when locked work throws', async () => {
    await expect(tournamentTransactionRepository.runWithTournamentLock(9, async () => {
      h.events.push('work');
      throw new Error('locked work failed');
    })).rejects.toThrow('locked work failed');
    expect(h.events).toEqual(['acquire', 'begin', 'work', 'rollback', 'release']);
  });

  it('retains the runProvidedTransaction lifecycle and always releases', async () => {
    const result = await tournamentTransactionRepository.runInProvidedTransaction(async (conn) => {
      h.events.push('work');
      expect(conn).toBe(h.conn);
      return 23;
    });
    expect(result).toBe(23);
    expect(provided.runProvidedTransaction).toHaveBeenCalledWith(h.conn, expect.any(Function));
    expect(h.events).toEqual(['acquire', 'provided-begin', 'work', 'provided-commit', 'release']);

    h.reset();
    await expect(tournamentTransactionRepository.runInProvidedTransaction(async () => {
      h.events.push('work');
      throw new Error('provided failed');
    })).rejects.toThrow('provided failed');
    expect(h.events).toEqual(['acquire', 'provided-begin', 'work', 'provided-rollback', 'release']);
  });

  it('acquires the tournament lock inside the provided transaction before work', async () => {
    await tournamentTransactionRepository.runInProvidedTransactionWithTournamentLock(4, async () => {
      h.events.push('work');
      expect(h.calls).toEqual([{
        kind: 'query', scope: 'conn',
        sql: 'SELECT id FROM tournaments WHERE id = ? FOR UPDATE', params: [4],
      }]);
    });
    expect(provided.runProvidedTransaction).toHaveBeenCalledWith(h.conn, expect.any(Function));
    expect(h.events).toEqual(['acquire', 'provided-begin', 'work', 'provided-commit', 'release']);
  });
});

describe('Module 25 — application DB boundary', () => {
  it('keeps direct pool/SQL aliases out of every scoped application service', () => {
    const files = [
      'tournament.service.ts',
      'group-stage.service.ts',
      'knockout-transition.service.ts',
      'match-schedule.service.ts',
      'participant-draw.service.ts',
      'participant-member.service.ts',
      'team-invitation.service.ts',
      'tournament-eligibility.service.ts',
      'tournament-refund.service.ts',
      'tournament-prize-award.service.ts',
    ];
    for (const file of files) {
      const source = readFileSync(new URL(`../application/${file}`, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/\bgetPool\s*\(/);
      expect(source, file).not.toMatch(/\b(?:pool|db|conn)\s*\.\s*(?:query|execute)\s*\(/);
    }
  });
});
