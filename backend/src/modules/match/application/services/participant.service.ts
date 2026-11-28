import { matchEventPublisher } from '../events/match-event-publisher.js';
import { AppError } from '../../../../shared/errors/app-error.js';
import { matchLifecycleRepository } from '../../infrastructure/repositories/match-lifecycle.repository.js';
import { participantRepository } from '../../infrastructure/repositories/participant.repository.js';

export class ParticipantService {
  async remove(matchId: number, userId: number): Promise<void> {
    const rows = await participantRepository.findRole(matchId, userId);
    if (!rows.length) throw new AppError('Participant not found', 404, 'PARTICIPANT_NOT_FOUND');
    if ((rows[0] as any).role === 'host') {
      throw new AppError('Host cannot leave the match', 400, 'HOST_CANNOT_LEAVE');
    }

    await participantRepository.remove(matchId, userId);
    await matchLifecycleRepository.reopenIfFull(matchId);

    await matchEventPublisher.publish({
      type: 'participant:removed',
      payload: { matchId, userId, timestamp: new Date().toISOString() },
    });
  }

  async countByMatchId(matchId: number): Promise<number> {
    return participantRepository.count(matchId);
  }
}

export const participantService = new ParticipantService();
