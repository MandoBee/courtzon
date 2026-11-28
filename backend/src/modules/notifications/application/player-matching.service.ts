import { queueService } from '../../../infrastructure/queue/queue.service.js';
import { dispatchToUser, type DispatchOptions } from './dispatcher.service.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';
import { playerMatchingRepository } from '../infrastructure/repositories/player-matching.repository.js';

const log = createModuleLogger('player-matching');

export interface MatchingCriteria {
  sportId?: number;
  clubId?: number;
  branchId?: number;
  skillLevel?: string;
  gender?: string;
  minAge?: number;
  maxAge?: number;
  maxDistance?: number;
  latitude?: number;
  longitude?: number;
  requiredPlayers: number;
  excludeUserIds?: number[];
}

export interface MatchResult {
  userId: number;
  score: number;
}

export async function findEligiblePlayers(
  criteria: MatchingCriteria,
  limit: number = 10,
): Promise<MatchResult[]> {
  const rows = await playerMatchingRepository.findEligiblePlayers(criteria, limit);

  return rows.map((r: any) => ({
    userId: r.id,
    score: r.score,
  }));
}

export async function sendMatchInvitations(
  bookingId: number,
  sportId: number,
  branchId: number,
  requiredPlayers: number,
  currentPlayers: number,
  creatorId: number,
): Promise<void> {
  const remaining = requiredPlayers - currentPlayers;
  if (remaining <= 0) return;

  const criteria: MatchingCriteria = {
    sportId,
    branchId,
    requiredPlayers: remaining,
    excludeUserIds: [creatorId],
  };

  const matches = await findEligiblePlayers(criteria, remaining);
  if (!matches.length) return;

  for (const match of matches) {
    await dispatchToUser({
      userId: match.userId,
      eventName: 'match:invitation',
      categorySlug: 'system',
      type: 'info',
      priority: 'high',
      data: { bookingId },
      relatedEntityType: 'booking',
      relatedEntityId: String(bookingId),
      senderId: creatorId,
      actions: [
        { label: 'Join Match', actionKey: 'join_match', routePattern: `/bookings/${bookingId}/join`, icon: 'users' },
        { label: 'Decline', actionKey: 'decline_match', routePattern: `/bookings/${bookingId}/decline`, icon: 'x', confirmMessage: 'Are you sure you want to decline?' },
      ],
      digestable: false,
    });
  }

  await playerMatchingRepository.insertMatchRequest(
    bookingId,
    sportId,
    branchId,
    requiredPlayers,
    matches.length,
    creatorId,
  );
}

export async function handlePlayerJoined(
  bookingId: number,
  playerId: number,
): Promise<void> {
  const requests = await playerMatchingRepository.findActiveMatchRequest(bookingId);

  if (!requests.length) return;

  const request = requests[0];

  const joined = await playerMatchingRepository.countConfirmedPlayers(bookingId);

  if ((joined[0] as any).cnt >= (request as any).required_players) {
    await playerMatchingRepository.deactivateMatchRequest((request as any).id);

    await dispatchToUser({
      userId: request.created_by,
      eventName: 'booking:fully-booked',
      categorySlug: 'system',
      type: 'success',
      priority: 'high',
      data: { bookingId, requiredPlayers: request.required_players },
      relatedEntityType: 'booking',
      relatedEntityId: String(bookingId),
      digestable: false,
    });
  }
}
