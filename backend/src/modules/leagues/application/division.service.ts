import { divisionRepository } from '../infrastructure/repositories/division.repository.js';
import { leagueTeamRepository } from '../infrastructure/repositories/league-team.repository.js';
import type { LeagueDivisionAttributes } from '../domain/league.types.js';
import { NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';

export class DivisionService {
  async create(data: Partial<LeagueDivisionAttributes>): Promise<LeagueDivisionAttributes> {
    const id = await divisionRepository.create(data);
    const division = await divisionRepository.findById(id);
    return division!;
  }

  async update(id: number, data: Partial<LeagueDivisionAttributes>): Promise<LeagueDivisionAttributes> {
    const d = await divisionRepository.findById(id);
    if (!d) throw new NotFoundError('Division', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);
    await divisionRepository.update(id, data);
    return (await divisionRepository.findById(id))!;
  }

  async promote(divisionId: number, teamCount: number): Promise<void> {
    const d = await divisionRepository.findById(divisionId);
    if (!d) throw new NotFoundError('Division', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);

    const teams = await divisionRepository.getTeamsWithStandings(divisionId);
    const top = teams
      .filter((t: any) => t.position !== null)
      .sort((a: any, b: any) => (a.position || 999) - (b.position || 999))
      .slice(0, teamCount);

    if (top.length === 0) throw new ConflictError('No ranked teams to promote', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);

    const higherDivision = await divisionRepository.findHigherTierByLeagueAndTier(divisionId, d.tier!);
    if (!higherDivision) throw new ConflictError('No higher tier division to promote to', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);
    const targetDivisionId = higherDivision.id!;

    for (const team of top) {
      await leagueTeamRepository.moveToDivision(team.team_id, targetDivisionId);
    }
  }

  async relegate(divisionId: number, teamCount: number): Promise<void> {
    const d = await divisionRepository.findById(divisionId);
    if (!d) throw new NotFoundError('Division', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);

    const teams = await divisionRepository.getTeamsWithStandings(divisionId);
    const bottom = teams
      .filter((t: any) => t.position !== null)
      .sort((a: any, b: any) => ((b.position || 0) - (a.position || 0)))
      .slice(0, teamCount);

    if (bottom.length === 0) throw new ConflictError('No ranked teams to relegate', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);

    const lowerDivision = await divisionRepository.findLowerTierByLeagueAndTier(divisionId, d.tier!);
    if (!lowerDivision) throw new ConflictError('No lower tier division to relegate to', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);
    const targetDivisionId = lowerDivision.id!;

    for (const team of bottom) {
      await leagueTeamRepository.moveToDivision(team.team_id, targetDivisionId);
    }
  }
}

export const divisionService = new DivisionService();
