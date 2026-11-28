import { standingRepository } from '../infrastructure/repositories/standing.repository.js';
import { divisionRepository } from '../infrastructure/repositories/division.repository.js';
import { fixtureRepository } from '../infrastructure/repositories/fixture.repository.js';
import { leagueTeamRepository } from '../infrastructure/repositories/league-team.repository.js';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { leagueRepository } from '../infrastructure/repositories/league.repository.js';

export class StandingService {
  async getStandings(divisionId: number) {
    return standingRepository.getStandings(divisionId);
  }

  async recalculate(divisionId: number): Promise<void> {
    const divRow = await divisionRepository.findLeagueIdById(divisionId);
    if (!divRow) throw new NotFoundError('Division', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);
    const leagueId = divRow.league_id;

    const league = await leagueRepository.findById(leagueId);
    if (!league) throw new NotFoundError('League', ErrorCodes.ACADEMY_PROGRAM_NOT_FOUND);

    const completedMatches = await fixtureRepository.findCompletedMatchesWithWinnerByDivision(divisionId);
    const teams = await leagueTeamRepository.findConfirmedIds(divisionId);

    await standingRepository.recalculateStandings(
      divisionId,
      completedMatches as any[],
      teams as any[],
      league.points_per_win,
      league.points_per_draw,
    );
  }
}

export const standingService = new StandingService();
