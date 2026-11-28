import { matchEventPublisher } from '../events/match-event-publisher.js';
import { joinRequestService } from './join-request.service.js';
import { AppError } from '../../../../shared/errors/app-error.js';
import { waitingListRepository } from '../../infrastructure/repositories/waiting-list.repository.js';

export class WaitingListService {
  async add(matchId: number, userId: number): Promise<void> {
    const existing = await waitingListRepository.findEntry(matchId, userId);
    if (existing.length) throw new AppError('Already on waiting list', 409, 'ALREADY_WAITING');

    await waitingListRepository.add(matchId, userId);

    await matchEventPublisher.publish({
      type: 'waiting_list:entry_added',
      payload: { matchId, userId, position: 0, timestamp: new Date().toISOString() },
    });
  }

  async remove(matchId: number, userId: number): Promise<void> {
    await waitingListRepository.remove(matchId, userId);
    await waitingListRepository.reindex(matchId);

    await matchEventPublisher.publish({
      type: 'waiting_list:entry_removed',
      payload: { matchId, userId, timestamp: new Date().toISOString() },
    });
  }

  async promoteNext(matchId: number): Promise<boolean> {
    const wlRows = await waitingListRepository.findNext(matchId);
    if (!wlRows.length) return false;
    const entry = wlRows[0] as any;

    await waitingListRepository.remove(matchId, entry.user_id);
    await waitingListRepository.reindex(matchId);

    await joinRequestService.submit(matchId, entry.user_id);

    await matchEventPublisher.publish({
      type: 'waiting_list:promoted',
      payload: { matchId, userId: entry.user_id, position: 0, timestamp: new Date().toISOString() },
    });

    return true;
  }
}

export const waitingListService = new WaitingListService();
