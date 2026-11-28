import { leagueRepository } from '../infrastructure/repositories/league.repository.js';
import { divisionRepository } from '../infrastructure/repositories/division.repository.js';
import { leagueTeamRepository } from '../infrastructure/repositories/league-team.repository.js';
import { validateLeagueTransition, validateTeamTransition } from '../domain/lifecycle.js';
import type { LeagueAttributes, LeagueTeamAttributes, LeagueDashboard } from '../domain/league.types.js';
import { NotFoundError, ConflictError } from '../../../shared/errors/app-error.js';
import { ErrorCodes } from '../../../shared/errors/error-codes.js';
import { eventBusV2 } from '../../../shared/event-bus/event-bus.v2.js';

export class LeagueService {
  async create(data: Partial<LeagueAttributes>): Promise<LeagueAttributes> {
    const existing = await leagueRepository.findByCode(data.code!);
    if (existing) throw new ConflictError('League code already exists', ErrorCodes.ACADEMY_PROGRAM_CODE_EXISTS);
    const id = await leagueRepository.create(data);
    const league = await leagueRepository.findById(id);
    eventBusV2.emit('league.created', { leagueId: id, name: data.name } as Record<string, unknown>, {
      aggregateType: 'league', aggregateId: String(id), aggregateVersion: 1,
    });
    return league!;
  }

  async list(filters: {
    page?: number; limit?: number; search?: string; status?: string;
    sport_id?: number; season_id?: number; is_public?: boolean;
  }) {
    return leagueRepository.list(filters);
  }

  async getById(id: number): Promise<LeagueAttributes> {
    const l = await leagueRepository.findById(id);
    if (!l) throw new NotFoundError('League', ErrorCodes.ACADEMY_PROGRAM_NOT_FOUND);
    return l;
  }

  async update(id: number, data: Partial<LeagueAttributes>): Promise<LeagueAttributes> {
    await this.getById(id);
    if (data.code) {
      const existing = await leagueRepository.findByCode(data.code);
      if (existing && existing.id !== id) throw new ConflictError('League code already exists', ErrorCodes.ACADEMY_PROGRAM_CODE_EXISTS);
    }
    await leagueRepository.update(id, data);
    return this.getById(id);
  }

  async updateStatus(id: number, status: string): Promise<LeagueAttributes> {
    const l = await this.getById(id);
    validateLeagueTransition(l.status, status as any);
    await leagueRepository.updateStatus(id, status);
    return this.getById(id);
  }

  async publish(id: number) { return this.updateStatus(id, 'registration_open'); }
  async openRegistration(id: number) { return this.updateStatus(id, 'registration_open'); }
  async closeRegistration(id: number) { return this.updateStatus(id, 'registration_closed'); }
  async start(id: number) { return this.updateStatus(id, 'running'); }
  async complete(id: number) { return this.updateStatus(id, 'completed'); }
  async cancel(id: number) { return this.updateStatus(id, 'cancelled'); }
  async archive(id: number) { return this.updateStatus(id, 'archived'); }

  async getDashboard(): Promise<LeagueDashboard> {
    return leagueRepository.getDashboard();
  }

  async registerTeam(leagueId: number, teamName: string, captainId?: number, playerIds?: number[]): Promise<LeagueTeamAttributes> {
    const l = await this.getById(leagueId);
    if (l.status !== 'registration_open' && l.status !== 'registration_closed') {
      throw new ConflictError('Registration is not open for this league', ErrorCodes.ACADEMY_CAPACITY_EXCEEDED);
    }

    const division = await divisionRepository.findFirstByLeague(leagueId);
    if (!division) throw new NotFoundError('No divisions found for this league', ErrorCodes.ACADEMY_GROUP_NOT_FOUND);
    const divisionId = division.id!;
    const capacity = division.capacity || l.max_teams;

    const existing = await leagueTeamRepository.findByDivisionAndName(divisionId, teamName);
    if (existing) throw new ConflictError('Team name already registered in this division', ErrorCodes.ACADEMY_ENROLLMENT_EXISTS);

    const confirmedCount = await leagueTeamRepository.countConfirmedByDivision(divisionId);
    const isFull = capacity > 0 && confirmedCount >= capacity;

    const status = isFull ? 'waiting' : 'pending';
    let waitingOrder: number | undefined;
    if (isFull) {
      waitingOrder = await leagueTeamRepository.findNextWaitingOrder(divisionId);
    }

    const seed = (await leagueTeamRepository.countByDivision(divisionId)) + 1;

    const teamId = await leagueTeamRepository.insert({
      division_id: divisionId,
      team_name: teamName,
      captain_id: captainId ?? null,
      player_ids: playerIds,
      status,
      waiting_order: waitingOrder,
      seed,
    });

    return await leagueTeamRepository.findById(teamId);
  }

  async cancelRegistration(teamId: number): Promise<void> {
    const team = await leagueTeamRepository.findById(teamId);
    if (!team) throw new NotFoundError('Team registration', ErrorCodes.ACADEMY_ENROLLMENT_NOT_FOUND);
    validateTeamTransition(team.status, 'cancelled');
    await leagueTeamRepository.markCancelled(teamId);
  }

  async confirmRegistration(teamId: number): Promise<void> {
    const team = await leagueTeamRepository.findById(teamId);
    if (!team) throw new NotFoundError('Team registration', ErrorCodes.ACADEMY_ENROLLMENT_NOT_FOUND);
    validateTeamTransition(team.status, 'confirmed');
    await leagueTeamRepository.markConfirmed(teamId);

    const divisionId = team.division_id;
    const waiting = await leagueTeamRepository.findFirstWaitingByDivision(divisionId);
    if (waiting) {
      const capacity = (await divisionRepository.findCapacityById(divisionId)) ?? 0;
      const confirmedCount = await leagueTeamRepository.countConfirmedByDivision(divisionId);
      if (capacity === 0 || confirmedCount < capacity) {
        await leagueTeamRepository.markConfirmed(waiting.id!);
      }
    }
  }
}

export const leagueService = new LeagueService();
