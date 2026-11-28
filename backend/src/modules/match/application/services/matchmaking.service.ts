import { eligibilityService } from './eligibility.service.js';
import { invitationService } from './invitation.service.js';
import type { MatchCriteria } from '../../domain/match-criteria.vo.js';
import { matchmakingRepository } from '../../infrastructure/repositories/matchmaking.repository.js';
import { createModuleLogger } from '../../../../shared/utils/logger.js';

const log = createModuleLogger('matchmaking');

export class MatchmakingService {
  async sendInvitations(matchId: number, sportId: number, criteria: MatchCriteria, creatorId: number): Promise<number> {
    const playerIds = await eligibilityService.findEligiblePlayerIds(criteria, sportId, creatorId);

    let sent = 0;
    for (const playerId of playerIds) {
      try {
        await invitationService.send(matchId, playerId, null);
        sent++;
      } catch (err: any) {
        if (!err.message?.includes('DUPLICATE_INVITATION')) {
          log.error({ err, playerId, matchId }, 'Failed to send invitation');
        }
      }
    }

    log.info({ matchId, eligibleCount: playerIds.length, sentCount: sent }, 'Matchmaking invitations sent');
    return sent;
  }

  async getPublicMatchCriteria(matchId: number): Promise<{
    criteria: MatchCriteria;
    sportId: number;
    creatorId: number;
  } | null> {
    const r = await matchmakingRepository.findPublicMatchCriteria(matchId);
    if (!r) return null;

    const { MatchCriteria } = await import('../../domain/match-criteria.vo.js');
    return {
      criteria: new MatchCriteria({
        minAge: r.min_age, maxAge: r.max_age,
        targetGender: r.target_gender, targetLevelId: r.target_level_id,
      }),
      sportId: r.sport_id,
      creatorId: r.creator_id,
    };
  }
}

export const matchmakingService = new MatchmakingService();
