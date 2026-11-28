// ============================================================================
// P7-03 Wave B — Module 29 application/repository boundary.
// SAFETY: getPool is mocked. No DB, Docker, migration, seed, Live or payment
// environment is touched. These specs pin the exact SQL/binds and the exact
// transaction decision points that remain in the application service.
// ============================================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = '127.0.0.1';
  process.env.DB_PORT = '3307';
  process.env.DB_USER = 'root';
  process.env.DB_PASSWORD = 'courtzon2026';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.REDIS_HOST = '127.0.0.1';
  process.env.REDIS_PORT = '6379';
});

const SELECT_RECORD = 'SELECT * FROM match_result_records WHERE id = ?';
const SELECT_PARTICIPANTS = 'SELECT * FROM match_result_participants WHERE result_id = ?';
const CLEAR_PARTICIPANT = [
  'UPDATE match_result_participants',
  '           SET rating_before = ?, rating_after = ?, evidence_counted = 0',
  '           WHERE id = ?',
].join('\r\n');
const CLEAR_RECORD = 'UPDATE match_result_records SET evidence_counted = 0, rating_applied_at = NULL WHERE id = ?';
const APPLY_PARTICIPANT = [
  'UPDATE match_result_participants',
  '             SET rating_snapshot_percent = ?, rating_before = ?, rating_after = ?, evidence_counted = 1',
  '             WHERE id = ?',
].join('\r\n');
const APPLY_RECORD = 'UPDATE match_result_records SET evidence_counted = 1, rating_applied_at = NOW() WHERE id = ?';

const h = vi.hoisted(() => {
  const state: {
    calls: Array<{ sql: string; params: any[] }>;
    order: string[];
    recordRows: any[];
    participantRows: any[];
    failOn: string;
  } = {
    calls: [], order: [], recordRows: [], participantRows: [], failOn: '',
  };
  const recordSql = 'SELECT * FROM match_result_records WHERE id = ?';
  const participantSql = 'SELECT * FROM match_result_participants WHERE result_id = ?';

  const conn = {
    beginTransaction: vi.fn(async () => { state.order.push('beginTransaction'); }),
    commit: vi.fn(async () => { state.order.push('commit'); }),
    rollback: vi.fn(async () => { state.order.push('rollback'); }),
    release: vi.fn(() => { state.order.push('release'); }),
    execute: vi.fn(async (sql: string, params: any[] = []) => {
      state.order.push('execute');
      state.calls.push({ sql, params });
      if (state.failOn && sql.includes(state.failOn)) throw new Error('forced SQL failure');
      if (sql === recordSql) return [state.recordRows, []];
      if (sql === participantSql) return [state.participantRows, []];
      return [[], []];
    }),
  };
  const pool = {
    getConnection: vi.fn(async () => {
      state.order.push('getConnection');
      return conn;
    }),
  };
  return {
    conn,
    pool,
    state,
    reset() {
      state.calls.length = 0;
      state.order.length = 0;
      state.recordRows = [];
      state.participantRows = [];
      state.failOn = '';
    },
    setRows(recordRows: any[], participantRows: any[]) {
      state.recordRows = recordRows;
      state.participantRows = participantRows;
    },
    setFailOn(value: string) {
      state.failOn = value;
    },
  };
});

vi.mock('../../../database/mysql.js', () => ({ getPool: () => h.pool }));

const rating = vi.hoisted(() => ({
  failStep: '',
  order: [] as string[],
  setMatchEvidenceActive: vi.fn(),
  resolveOverallPercent: vi.fn(),
  recalculate: vi.fn(),
  resolveOverallPercentAt: vi.fn(),
  applyEvidence: vi.fn(),
  adjustMatchStat: vi.fn(),
  recordMatchStat: vi.fn(),
}));
vi.mock('../application/rating/rating.service.js', () => ({ ratingService: rating }));

const repo = vi.hoisted(() => ({
  findById: vi.fn(),
  getParticipants: vi.fn(),
  findActiveRuleSet: vi.fn(),
  getMatchContext: vi.fn(),
  updateResult: vi.fn(),
  replaceParticipants: vi.fn(),
}));
vi.mock('../infrastructure/match-result.repository.js', () => ({ matchResultRepository: repo }));

const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: audit.recordAudit }));

const bus = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock('../../../shared/event-bus/index.js', () => ({ eventBusV2: bus }));

const tournament = vi.hoisted(() => ({
  planKnockoutResultCorrection: vi.fn(),
  reconcileKnockoutResultCorrection: vi.fn(),
}));
vi.mock('../../tournaments/application/tournament.service.js', () => ({ tournamentService: tournament }));

import { matchResultService } from '../application/match-result.service.js';

const RULES = {
  score_structure: 'sets',
  best_of: 3,
  sets_to_win: 2,
  first_to: 6,
  margin: 2,
  tiebreak_at: 6,
  tiebreak_first_to: 7,
  draw_allowed: false,
  terminations: ['retired', 'walkover', 'forfeit', 'abandoned'],
};

function dbRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 17,
    sport_id: 22,
    outcome: 'completed',
    played_at: '2026-09-01 10:00:00',
    evidence_counted: 0,
    rating_applied_at: null,
    ...overrides,
  };
}

function dbParticipant(id: number, userId: number, evidence: string, outcome: string) {
  return { id, user_id: userId, match_evidence: evidence, outcome };
}

function domainRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 17,
    matchId: 42,
    sportId: 22,
    formatId: 1,
    ruleSetId: 1,
    rulesSnapshot: RULES,
    matchType: 'public',
    playedAt: '2026-09-01 10:00:00',
    branchId: null,
    resourceId: null,
    tournamentId: null,
    academyId: null,
    timezone: null,
    participantPayload: [
      { userId: 5, side: 'home', teamIndex: 0 },
      { userId: 6, side: 'away', teamIndex: 1 },
    ],
    rawResult: { outcome: 'completed' },
    finalResult: null,
    outcome: 'completed',
    submissionStatus: 'approved',
    submittedBy: 5,
    submittedAt: '2026-09-01T11:00:00.000Z',
    acceptedBy: null,
    acceptedAt: null,
    autoApproved: false,
    disputedBy: null,
    disputedAt: null,
    disputeReason: null,
    resolvedBy: null,
    resolvedAt: null,
    resolutionNote: null,
    submissionDeadlineAt: null,
    autoApprovalDeadlineAt: null,
    evidenceCounted: true,
    ratingAppliedAt: null,
    createdAt: '2026-09-01T11:00:00.000Z',
    updatedAt: '2026-09-01T11:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.reset();
  rating.failStep = '';
  rating.order.length = 0;

  rating.setMatchEvidenceActive.mockImplementation(async (_source: string, _id: number, active: boolean) => {
    rating.order.push(`setActive:${active}`);
  });
  rating.resolveOverallPercent.mockImplementation(async () => {
    rating.order.push('resolveOverallPercent');
    if (rating.failStep === 'recalculate') throw new Error('recalculate failed');
    return 60;
  });
  rating.recalculate.mockImplementation(async () => {
    rating.order.push('recalculate');
    if (rating.failStep === 'recalculate') throw new Error('recalculate failed');
    return 55;
  });
  rating.resolveOverallPercentAt.mockImplementation(async () => {
    rating.order.push('snapshot');
    if (rating.failStep === 'applyEvidence') throw new Error('rating apply failed');
    return 61;
  });
  rating.applyEvidence.mockImplementation(async (input: any) => {
    rating.order.push(`apply:${input.valuePercent}:${input.reason}`);
    if (rating.failStep === 'applyEvidence') throw new Error('rating apply failed');
    return { before: 61, after: 63 };
  });
  rating.recordMatchStat.mockImplementation(async () => { rating.order.push('recordMatchStat'); });
  rating.adjustMatchStat.mockImplementation(async () => { rating.order.push('adjustMatchStat'); });

  repo.findById.mockResolvedValue(domainRecord());
  repo.getParticipants.mockResolvedValue([]);
  repo.findActiveRuleSet.mockResolvedValue({ formatId: 1, ruleSetId: 1, version: 1, rules: RULES, standingsRules: null });
  repo.getMatchContext.mockResolvedValue({
    tournamentId: null,
    formatSnapshot: null,
    participantSlots: domainRecord().participantPayload,
  });
  repo.updateResult.mockResolvedValue(undefined);
  repo.replaceParticipants.mockResolvedValue(undefined);
});

describe('P7-03 Module 29 — application SQL relocation', () => {
  it('applyRatingForRecord: exact SQL and binds for the counted path, then commit + release', async () => {
    h.setRows(
      [dbRecord()],
      [dbParticipant(10, 5, '100', 'win'), dbParticipant(11, 6, '0', 'loss')],
    );

    await matchResultService.applyRatingForRecord(17, 42);

    expect(h.state.calls.map((c) => c.sql)).toEqual([
      SELECT_RECORD,
      SELECT_PARTICIPANTS,
      APPLY_PARTICIPANT,
      APPLY_PARTICIPANT,
      APPLY_RECORD,
    ]);
    expect(h.state.calls.map((c) => c.params)).toEqual([
      [17],
      [17],
      [61, 61, 63, 10],
      [61, 61, 63, 11],
      [17],
    ]);
    expect(rating.applyEvidence).toHaveBeenCalledWith(expect.objectContaining({
      source: 'match_result',
      sourceRefId: 17,
      evidenceType: 'match_evidence',
      valuePercent: 100,
      reason: 'match result completed',
    }));
    expect(rating.applyEvidence).toHaveBeenCalledWith(expect.objectContaining({ valuePercent: 0 }));
    expect(rating.recordMatchStat).toHaveBeenCalledTimes(2);
    expect(rating.order).toEqual([
      'setActive:true',
      'snapshot', 'apply:100:match result completed', 'recordMatchStat',
      'snapshot', 'apply:0:match result completed', 'recordMatchStat',
    ]);
    expect(h.state.order.slice(0, 2)).toEqual(['getConnection', 'beginTransaction']);
    expect(h.state.order.slice(-2)).toEqual(['commit', 'release']);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('applyRatingForRecord: no_result keeps the final record UPDATE but skips all participant rating work', async () => {
    h.setRows(
      [dbRecord({ outcome: 'no_result' })],
      [dbParticipant(10, 5, '50', 'draw')],
    );

    await matchResultService.applyRatingForRecord(17, 42);

    expect(h.state.calls.map((c) => c.sql)).toEqual([SELECT_RECORD, SELECT_PARTICIPANTS, APPLY_RECORD]);
    expect(h.state.calls.map((c) => c.params)).toEqual([[17], [17], [17]]);
    expect(rating.setMatchEvidenceActive).not.toHaveBeenCalled();
    expect(rating.resolveOverallPercentAt).not.toHaveBeenCalled();
    expect(rating.applyEvidence).not.toHaveBeenCalled();
    expect(rating.recordMatchStat).not.toHaveBeenCalled();
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('applyRatingForRecord: empty record rolls back the open transaction before release', async () => {
    h.setRows([], []);

    await expect(matchResultService.applyRatingForRecord(17, 42)).resolves.toBeUndefined();

    expect(h.state.calls).toHaveLength(1);
    expect(h.state.calls[0]).toEqual({ sql: SELECT_RECORD, params: [17] });
    expect(h.state.order).toEqual(['getConnection', 'beginTransaction', 'execute', 'rollback', 'release']);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(rating.setMatchEvidenceActive).not.toHaveBeenCalled();
  });

  it('applyRatingForRecord: already-applied guard rolls back before returning', async () => {
    h.setRows(
      [dbRecord({ evidence_counted: 1, rating_applied_at: '2026-09-01 12:00:00' })],
      [dbParticipant(10, 5, '100', 'win')],
    );

    await expect(matchResultService.applyRatingForRecord(17, 42)).resolves.toBeUndefined();

    expect(h.state.calls).toHaveLength(1);
    expect(h.state.calls[0].sql).toBe(SELECT_RECORD);
    expect(h.state.order).toEqual(['getConnection', 'beginTransaction', 'execute', 'rollback', 'release']);
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(rating.setMatchEvidenceActive).not.toHaveBeenCalled();
  });

  it('applyRatingForRecord: rating failure rolls back, rethrows unchanged and releases', async () => {
    h.setRows([dbRecord()], [dbParticipant(10, 5, '100', 'win')]);
    rating.failStep = 'applyEvidence';

    await expect(matchResultService.applyRatingForRecord(17, 42)).rejects.toThrow('rating apply failed');

    expect(h.state.order.slice(-2)).toEqual(['rollback', 'release']);
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.state.calls.map((c) => c.sql)).toEqual([SELECT_RECORD, SELECT_PARTICIPANTS]);
  });

  it('applyRatingForRecord: force bypasses the guard and keeps adjustMatchStat semantics', async () => {
    h.setRows(
      [dbRecord({ evidence_counted: 1, rating_applied_at: '2026-09-01 12:00:00' })],
      [dbParticipant(10, 5, '100', 'win')],
    );

    await matchResultService.applyRatingForRecord(17, 42, {
      force: true,
      oldParticipants: [{ userId: 5, outcome: 'draw' }] as any,
    });

    expect(rating.adjustMatchStat).toHaveBeenCalledWith(5, 22, 'draw', 'win');
    expect(rating.recordMatchStat).not.toHaveBeenCalled();
    expect(h.state.calls.map((c) => c.sql)).toEqual([
      SELECT_RECORD, SELECT_PARTICIPANTS, APPLY_PARTICIPANT, APPLY_RECORD,
    ]);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('invalidateResultEvidence: exact SQL and binds for counted → no_result correction, then commit + release', async () => {
    h.setRows(
      [dbRecord()],
      [dbParticipant(10, 5, '100', 'win'), dbParticipant(11, 6, '0', 'loss')],
    );

    await matchResultService.correctResult(17, 999, { outcome: 'abandoned' });

    expect(h.state.calls.map((c) => c.sql)).toEqual([
      SELECT_RECORD,
      SELECT_PARTICIPANTS,
      CLEAR_PARTICIPANT,
      CLEAR_PARTICIPANT,
      CLEAR_RECORD,
    ]);
    expect(h.state.calls.map((c) => c.params)).toEqual([
      [17],
      [17],
      [60, 55, 10],
      [60, 55, 11],
      [17],
    ]);
    expect(rating.setMatchEvidenceActive).toHaveBeenCalledWith('match_result', 17, false, expect.any(String));
    expect(rating.recalculate).toHaveBeenCalledWith(
      5, 22, null, 'match result corrected to no_result', 'match_result:17',
    );
    expect(rating.applyEvidence).not.toHaveBeenCalled();
    expect(rating.order).toEqual([
      'setActive:false',
      'resolveOverallPercent', 'recalculate',
      'resolveOverallPercent', 'recalculate',
    ]);
    expect(h.state.order.slice(0, 2)).toEqual(['getConnection', 'beginTransaction']);
    expect(h.state.order.slice(-2)).toEqual(['commit', 'release']);
    expect(h.conn.commit).toHaveBeenCalledTimes(1);
    expect(h.conn.rollback).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });

  it('invalidateResultEvidence: empty record rolls back the open transaction before release', async () => {
    h.setRows([], []);

    await expect(matchResultService.correctResult(17, 999, { outcome: 'abandoned' })).resolves.toBeDefined();

    expect(h.state.calls).toHaveLength(1);
    expect(h.state.calls[0]).toEqual({ sql: SELECT_RECORD, params: [17] });
    expect(h.state.order).toEqual(['getConnection', 'beginTransaction', 'execute', 'rollback', 'release']);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(rating.setMatchEvidenceActive).not.toHaveBeenCalled();
  });

  it('invalidateResultEvidence: recalculation failure rolls back, rethrows and releases', async () => {
    h.setRows([dbRecord()], [dbParticipant(10, 5, '100', 'win')]);
    rating.failStep = 'recalculate';

    await expect(matchResultService.correctResult(17, 999, { outcome: 'abandoned' }))
      .rejects.toThrow('recalculate failed');

    expect(h.state.order.slice(-2)).toEqual(['rollback', 'release']);
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
    expect(h.state.calls.map((c) => c.sql)).toEqual([SELECT_RECORD, SELECT_PARTICIPANTS]);
  });

  it('write failure inside the transaction rolls back and rethrows unchanged', async () => {
    h.setRows([dbRecord()], [dbParticipant(10, 5, '100', 'win')]);
    h.setFailOn('UPDATE match_result_records');

    await expect(matchResultService.applyRatingForRecord(17, 42))
      .rejects.toThrow('forced SQL failure');

    expect(h.state.order.slice(-2)).toEqual(['rollback', 'release']);
    expect(h.conn.rollback).toHaveBeenCalledTimes(1);
    expect(h.conn.commit).not.toHaveBeenCalled();
    expect(h.conn.release).toHaveBeenCalledTimes(1);
  });
});
