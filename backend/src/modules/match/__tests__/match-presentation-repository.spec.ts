import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Match P7-03 Wave A batch 6 — presentation/repository parity.
 *
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 * Application services are mocked so guard/order assertions stay deterministic.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  withdraw: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  closeMatch: vi.fn(),
  cancelMatch: vi.fn(),
  startMatch: vi.fn(),
  completeMatch: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../application/services/join-request.service.js', () => ({
  joinRequestService: {
    submit: vi.fn(),
    changeSide: vi.fn(),
    withdraw: mocks.withdraw,
    approve: mocks.approve,
    reject: mocks.reject,
  },
}));
vi.mock('../application/services/match.service.js', () => ({
  matchService: {
    closeMatch: mocks.closeMatch,
    cancelMatch: mocks.cancelMatch,
    startMatch: mocks.startMatch,
    completeMatch: mocks.completeMatch,
  },
}));

import {
  getMatchesHandler,
  getMyMatchesHandler,
  getAdminMatchesHandler,
  getOrgMatchesHandler,
  getOrgMatchHandler,
  getMatchHandler,
  withdrawJoinHandler,
  getApplicantsHandler,
} from '../presentation/match.controller.js';

function req(overrides: any = {}): any {
  return {
    userId: 42, query: {}, params: {}, body: {}, ip: '127.0.0.1', headers: {}, ...overrides,
  };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

/** Route pooled reads by SQL fragment while recording every call/parameter set. */
function routeExecute(rows: Array<[string, unknown[]]>) {
  mocks.execute.mockImplementation(async (sql: string, params: any[]) => {
    const text = String(sql);
    for (const [fragment, response] of rows) {
      if (text.includes(fragment)) return [response];
    }
    return [[]];
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.execute.mockResolvedValue([[]]);
  mocks.query.mockResolvedValue([[]]);
  mocks.withdraw.mockResolvedValue(undefined);
});

describe('match presentation has zero direct database access', () => {
  it('match.controller.ts contains no pool/connection calls or SQL statement strings', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/match.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ', 'RowDataPacket',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('matchPresentationRepository');
  });

  it('the repository owns all eleven presentation read operations', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../infrastructure/repositories/match-presentation.repository.ts', import.meta.url)), 'utf8',
    );
    for (const method of [
      'resolveMatchId', 'findMatchCreator', 'listPublicUpcomingMatches', 'listMyMatches',
      'listAdminMatches', 'listOrgMatches', 'findOrgMatch', 'findMatchDetail',
      'findSubmittedJoinRequest', 'listApplicants',
    ]) {
      expect(source, method).toContain(method);
    }
  });
});

describe('match list scopes', () => {
  it('discover list keeps public/upcoming predicates, binds the user thrice and decorates rows', async () => {
    const row = { id: 1, status: 'full', result_entry_open: 1, result_status: null, played_at: '2026-01-01 10:00:00' };
    mocks.execute.mockResolvedValueOnce([row ? [row] : []]);
    const reply = res();

    await getMatchesHandler(req({ userId: 42 }), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.execute.mock.calls[0] as any[];
    expect(params).toEqual([42, 42, 42]);
    expect(sql).toContain("m.status IN ('open', 'full')");
    expect(sql).toContain("pmd.visibility = 'public'");
    expect(sql).toContain('bk.start_at_utc >= UTC_TIMESTAMP()');
    expect(sql).toContain('as result_status,');
    const sent = reply.out.sent.data[0];
    expect(typeof sent.result_state).toBe('string');
    expect('result_status' in sent).toBe(false);
  });

  it('my-matches keeps every status, binds six user ids and returns an empty list unchanged', async () => {
    const reply = res();

    await getMyMatchesHandler(req({ userId: 55 }), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.execute.mock.calls[0] as any[];
    expect(params).toEqual([55, 55, 55, 55, 55, 55]);
    expect(sql).toContain('EXISTS (SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id AND mp.user_id = ?)');
    expect(sql).not.toContain("m.status IN ('open', 'full')");
    expect(reply.out.sent).toEqual({ data: [] });
  });

  it('admin list builds status filter plus LIMIT/OFFSET with exact parameter order', async () => {
    await getAdminMatchesHandler(req({ query: { status: 'open', limit: '5', offset: '10' } }), res());

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(params).toEqual(['open', 5, 10]);
    expect(sql).toContain('WHERE 1=1 AND m.status = ?');
    expect(sql).toContain('LIMIT ? OFFSET ?');
    expect(sql).toContain('bk.organisation_id');
  });

  it('org list keeps tenant isolation first in the parameter order', async () => {
    await getOrgMatchesHandler(req({
      params: { orgId: '7' }, query: { status: 'full', limit: '3', offset: '2' },
    }), res());

    const [sql, params] = mocks.query.mock.calls[0] as any[];
    expect(params).toEqual([7, 'full', 3, 2]);
    expect(sql).toContain('WHERE bk.organisation_id = ? AND m.status = ?');
    expect(sql).toContain('bk.branch_id');
  });

  it('org detail answers the exact not-found contract and otherwise binds [matchId, orgId]', async () => {
    const notFound = res();
    await getOrgMatchHandler(req({ params: { orgId: '7', matchId: '99' } }), notFound);
    expect(notFound.out.statusCode).toBe(404);
    expect(notFound.out.sent).toEqual({
      error: 'MATCH_NOT_FOUND', message: 'Match not found in this organisation',
    });
    expect(mocks.execute.mock.calls[0][1]).toEqual([99, 7]);

    vi.resetAllMocks();
    mocks.execute.mockResolvedValue([[{ id: 99, result_entry_open: 1, result_status: null }]]);
    const found = res();
    await getOrgMatchHandler(req({ params: { orgId: '7', matchId: '99' } }), found);
    expect(found.out.statusCode).toBe(200);
    expect(found.out.sent.data.id).toBe(99);
    expect('result_status' in found.out.sent.data).toBe(false);
  });

  it('match detail resolves by id/booking id then binds the actor five times before the match id', async () => {
    routeExecute([
      ['UNION SELECT id FROM matches', [{ id: 99 }]],
      ['FROM matches m', [{ id: 99, format_snapshot: '{"a":1}', rule_snapshot: 'not-json', result_status: null }]],
    ]);
    const reply = res();

    await getMatchHandler(req({ userId: 9, params: { id: '999' } }), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.execute.mock.calls[0][1]).toEqual([999, 999]);
    expect(mocks.execute.mock.calls[1][1]).toEqual([9, 9, 9, 9, 9, 99]);
    const detail = mocks.execute.mock.calls[1][0] as string;
    expect(detail).toContain('u.phone_number');
    expect(reply.out.sent.data.format_snapshot).toEqual({ a: 1 });
    expect(reply.out.sent.data.rule_snapshot).toBeNull();
    expect('result_status' in reply.out.sent.data).toBe(false);
  });
});

describe('match withdraw and applicant guards', () => {
  it('withdraw finds the submitted join request then delegates with the request id and actor', async () => {
    routeExecute([
      ['UNION SELECT id FROM matches', [{ id: 99 }]],
      ["status = 'submitted'", [{ id: 12 }]],
    ]);
    const reply = res();

    await withdrawJoinHandler(req({ userId: 42, params: { id: '999' } }), reply);

    expect(mocks.execute.mock.calls[1][1]).toEqual([99, 42]);
    expect(mocks.withdraw).toHaveBeenCalledWith(12, 42);
    expect(reply.out.sent).toEqual({ success: true });
  });

  it('withdraw stops with 404 when no submitted request exists', async () => {
    routeExecute([['UNION SELECT id FROM matches', [{ id: 99 }]]]);

    await expect(withdrawJoinHandler(req({ userId: 42, params: { id: '999' } }), res()))
      .rejects.toMatchObject({ statusCode: 404, errorCode: 'NOT_FOUND' });
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it('applicants keep creator guard, two ordered lists and the exact response envelope', async () => {
    const joinRows = [{ id: 3, user_id: 8 }];
    const participantRows = [{ user_id: 8, role: 'player' }];
    routeExecute([
      ['UNION SELECT id FROM matches', [{ id: 99 }]],
      ['public_match_details', [{ creator_id: 42 }]],
      ['FROM join_requests jr', joinRows],
      ['FROM match_participants mp', participantRows],
    ]);
    const reply = res();

    await getApplicantsHandler(req({ userId: 42, params: { id: '999' } }), reply);

    expect(mocks.execute).toHaveBeenCalledTimes(4);
    expect(mocks.execute.mock.calls[1][1]).toEqual([99]);
    expect(mocks.execute.mock.calls[2][0]).toContain('ORDER BY jr.submitted_at DESC');
    expect(mocks.execute.mock.calls[2][1]).toEqual([99]);
    expect(mocks.execute.mock.calls[3][0]).toContain('ORDER BY mp.joined_at, mp.id');
    expect(mocks.execute.mock.calls[3][1]).toEqual([99]);
    expect(reply.out.sent).toEqual({ data: { joinRequests: joinRows, participants: participantRows } });
  });

  it('applicants deny a non-creator before reading either list', async () => {
    routeExecute([
      ['UNION SELECT id FROM matches', [{ id: 99 }]],
      ['public_match_details', [{ creator_id: 7 }]],
    ]);

    await expect(getApplicantsHandler(req({ userId: 42, params: { id: '999' } }), res()))
      .rejects.toMatchObject({ statusCode: 403, message: 'Only the match creator can perform this action' });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it('applicants answer 404 when the match has no public-details row', async () => {
    routeExecute([['UNION SELECT id FROM matches', [{ id: 99 }]]]);

    await expect(getApplicantsHandler(req({ userId: 42, params: { id: '999' } }), res()))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.execute).toHaveBeenCalledTimes(2);
  });

  it('propagates a pooled-query error without sending a response', async () => {
    const error = new Error('pool unavailable');
    mocks.execute.mockRejectedValueOnce(error);

    await expect(getMatchesHandler(req(), res())).rejects.toBe(error);
  });
});
