import { matchEventPublisher } from '../events/match-event-publisher.js';
import { AppError } from '../../../../shared/errors/app-error.js';
import { matchSessionRepository } from '../../infrastructure/repositories/match-session.repository.js';

export class SessionService {
  async start(matchId: number): Promise<void> {
    const existing = await matchSessionRepository.findByMatchId(matchId);
    if (existing.length) throw new AppError('Session already exists', 409, 'SESSION_EXISTS');

    const matchRows = await matchSessionRepository.findMatchStatus(matchId);
    if (!matchRows.length) throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    if ((matchRows[0] as any).status !== 'closed') {
      throw new AppError('Match must be closed before starting', 400, 'MATCH_NOT_CLOSED');
    }

    await matchSessionRepository.insertStarted(matchId);
    await matchSessionRepository.markInProgress(matchId);

    await matchEventPublisher.publish({
      type: 'session:started',
      payload: { matchId, startedAt: new Date().toISOString(), timestamp: new Date().toISOString() },
    });
  }

  async complete(matchId: number, winnerId?: number, scores?: Record<string, unknown>): Promise<void> {
    const sessRows = await matchSessionRepository.findActive(matchId);
    if (!sessRows.length) throw new AppError('No active session', 404, 'NO_ACTIVE_SESSION');

    await matchSessionRepository.completeActive(matchId, winnerId || null, scores ? JSON.stringify(scores) : null);
    await matchSessionRepository.markCompleted(matchId);

    await matchEventPublisher.publish({
      type: 'session:completed',
      payload: {
        matchId,
        durationMinutes: 0,
        winnerId,
        timestamp: new Date().toISOString(),
      },
    });
  }

  async void(matchId: number): Promise<void> {
    await matchSessionRepository.voidActive(matchId);
  }
}

export const sessionService = new SessionService();
