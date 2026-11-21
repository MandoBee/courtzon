import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByLeague: vi.fn(),
  findTeamsByLeague: vi.fn(),
  findMatchesByLeague: vi.fn(),
  findLeagueById: vi.fn(),
  getPlayerStats: vi.fn(),
  getPool: vi.fn(),
  recordAudit: vi.fn(),
}));

// Keep every imported collaborator in-memory: no MySQL, Redis, EventBus or
// application singleton is loaded while exercising these two handlers.
vi.mock('../application/season.service.js', () => ({ seasonService: {} }));
vi.mock('../application/league.service.js', () => ({ leagueService: {} }));
vi.mock('../application/division.service.js', () => ({ divisionService: {} }));
vi.mock('../application/fixture.service.js', () => ({ fixtureService: {} }));
vi.mock('../application/standing.service.js', () => ({ standingService: {} }));
vi.mock('../application/statistics.service.js', () => ({
  statisticsService: { getPlayerStats: mocks.getPlayerStats },
}));
vi.mock('../infrastructure/repositories/division.repository.js', () => ({
  divisionRepository: { findByLeague: mocks.findByLeague, findTeamsByLeague: mocks.findTeamsByLeague },
}));
vi.mock('../infrastructure/repositories/fixture.repository.js', () => ({
  fixtureRepository: { findMatchesByLeague: mocks.findMatchesByLeague },
}));
vi.mock('../infrastructure/repositories/league.repository.js', () => ({
  leagueRepository: { findById: mocks.findLeagueById },
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../../database/mysql.js', () => ({ getPool: mocks.getPool }));

import { listDivisionsHandler, listTeamsHandler, listMatchesHandler, getPlayerStatsHandler } from './league.controller.js';

function makeRequest(params: Record<string, unknown> = {}, query: Record<string, unknown> = {}) {
  return { params, query, userId: 1, ip: '127.0.0.1', headers: {} } as any;
}

function makeReply() {
  const send = vi.fn((payload: unknown) => payload);
  return { send, status: vi.fn(() => ({ send })) } as any;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('league.controller — Rule 12 Batch 1A extractions', () => {
  describe('listDivisionsHandler', () => {
    it('passes the numeric league id to divisionRepository.findByLeague', async () => {
      mocks.findByLeague.mockResolvedValue([]);

      await listDivisionsHandler(makeRequest({ id: '42' }), makeReply());

      expect(mocks.findByLeague).toHaveBeenCalledTimes(1);
      expect(mocks.findByLeague).toHaveBeenCalledWith(42);
    });

    it('returns the repository rows as { data: divisions }', async () => {
      const divisions = [{ id: 1, league_id: 42, name: 'A', tier: 1 }];
      mocks.findByLeague.mockResolvedValue(divisions);
      const reply = makeReply();

      await listDivisionsHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledTimes(1);
      expect(reply.send).toHaveBeenCalledWith({ data: divisions });
    });

    it('returns { data: [] } when the repository finds no divisions', async () => {
      mocks.findByLeague.mockResolvedValue([]);
      const reply = makeReply();

      await listDivisionsHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledWith({ data: [] });
    });
  });

  describe('getPlayerStatsHandler', () => {
    it('passes the numeric league id to leagueRepository.findById', async () => {
      mocks.findLeagueById.mockResolvedValue({ id: 77, season_id: 9 });
      mocks.getPlayerStats.mockResolvedValue([]);

      await getPlayerStatsHandler(makeRequest({ id: '77' }), makeReply());

      expect(mocks.findLeagueById).toHaveBeenCalledTimes(1);
      expect(mocks.findLeagueById).toHaveBeenCalledWith(77);
    });

    it('passes the resolved season_id to statisticsService.getPlayerStats', async () => {
      mocks.findLeagueById.mockResolvedValue({ id: 77, season_id: 9 });
      mocks.getPlayerStats.mockResolvedValue([{ player_id: 3, points: 12 }]);

      await getPlayerStatsHandler(makeRequest({ id: '77' }), makeReply());

      expect(mocks.getPlayerStats).toHaveBeenCalledTimes(1);
      expect(mocks.getPlayerStats).toHaveBeenCalledWith({
        season_id: 9,
        division_id: undefined,
        player_id: undefined,
        team_id: undefined,
      });
    });

    it('converts optional division_id, player_id and team_id to numbers', async () => {
      mocks.findLeagueById.mockResolvedValue({ id: 77, season_id: 9 });
      mocks.getPlayerStats.mockResolvedValue([]);

      await getPlayerStatsHandler(
        makeRequest({ id: '77' }, { division_id: '2', player_id: '3', team_id: '4' }),
        makeReply(),
      );

      expect(mocks.getPlayerStats).toHaveBeenCalledWith({
        season_id: 9,
        division_id: 2,
        player_id: 3,
        team_id: 4,
      });
    });

    it('returns { data: [] } and skips stats when the league is null', async () => {
      mocks.findLeagueById.mockResolvedValue(null);
      const reply = makeReply();

      await getPlayerStatsHandler(makeRequest({ id: '77' }), reply);

      expect(mocks.findLeagueById).toHaveBeenCalledWith(77);
      expect(reply.send).toHaveBeenCalledWith({ data: [] });
      expect(mocks.getPlayerStats).not.toHaveBeenCalled();
    });
  });

  describe('listTeamsHandler', () => {
    it('passes the numeric league id to divisionRepository.findTeamsByLeague', async () => {
      mocks.findTeamsByLeague.mockResolvedValue([]);

      await listTeamsHandler(makeRequest({ id: '42' }), makeReply());

      expect(mocks.findTeamsByLeague).toHaveBeenCalledTimes(1);
      expect(mocks.findTeamsByLeague).toHaveBeenCalledWith(42);
    });

    it('passes team rows through unchanged in the { data: teams } envelope', async () => {
      const teams = [{ id: 1, division_id: 3, status: 'pending', seed: 2, division_name: 'A' }];
      mocks.findTeamsByLeague.mockResolvedValue(teams);
      const reply = makeReply();

      await listTeamsHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledTimes(1);
      expect(reply.send).toHaveBeenCalledWith({ data: teams });
      expect(reply.send.mock.calls[0][0].data).toBe(teams);
    });

    it('returns { data: [] } when the repository finds no teams', async () => {
      mocks.findTeamsByLeague.mockResolvedValue([]);
      const reply = makeReply();

      await listTeamsHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledWith({ data: [] });
    });

    it('propagates repository errors without sending a response', async () => {
      const error = new Error('db down');
      mocks.findTeamsByLeague.mockRejectedValue(error);
      const reply = makeReply();

      await expect(listTeamsHandler(makeRequest({ id: '42' }), reply)).rejects.toBe(error);
      expect(reply.send).not.toHaveBeenCalled();
    });
  });

  describe('listMatchesHandler', () => {
    it('passes the numeric league id to fixtureRepository.findMatchesByLeague', async () => {
      mocks.findMatchesByLeague.mockResolvedValue([]);

      await listMatchesHandler(makeRequest({ id: '42' }), makeReply());

      expect(mocks.findMatchesByLeague).toHaveBeenCalledTimes(1);
      expect(mocks.findMatchesByLeague).toHaveBeenCalledWith(42);
    });

    it('passes match rows through unchanged in the { data: matches } envelope', async () => {
      const matches = [{ id: 9, home_team_name: 'Home', away_team_name: 'Away' }];
      mocks.findMatchesByLeague.mockResolvedValue(matches);
      const reply = makeReply();

      await listMatchesHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledTimes(1);
      expect(reply.send).toHaveBeenCalledWith({ data: matches });
      expect(reply.send.mock.calls[0][0].data).toBe(matches);
    });

    it('returns { data: [] } when the repository finds no matches', async () => {
      mocks.findMatchesByLeague.mockResolvedValue([]);
      const reply = makeReply();

      await listMatchesHandler(makeRequest({ id: '42' }), reply);

      expect(reply.send).toHaveBeenCalledWith({ data: [] });
    });

    it('propagates repository errors without sending a response', async () => {
      const error = new Error('db down');
      mocks.findMatchesByLeague.mockRejectedValue(error);
      const reply = makeReply();

      await expect(listMatchesHandler(makeRequest({ id: '42' }), reply)).rejects.toBe(error);
      expect(reply.send).not.toHaveBeenCalled();
    });
  });
});
