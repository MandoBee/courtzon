import type mysql from 'mysql2/promise';
import { Invitation } from '../../domain/invitation.entity.js';
import { matchEventPublisher } from '../events/match-event-publisher.js';
import { invitationRepository } from '../../infrastructure/repositories/invitation.repository.js';

type Executor = mysql.Pool | mysql.PoolConnection;

export class InvitationService {
  async send(
    matchId: number,
    userId: number,
    expiresAt: Date | null,
    conn?: mysql.PoolConnection
  ): Promise<Invitation> {
    const invitationId = await invitationRepository.insert(matchId, userId, expiresAt, conn);

    const invitation = new Invitation({
      id: invitationId,
      matchId,
      userId,
      status: 'sent',
      sentAt: new Date(),
      readAt: null,
      respondedAt: null,
      expiresAt,
    });

    await matchEventPublisher.publish({
      type: 'invitation:sent',
      payload: { matchId, userId, timestamp: new Date().toISOString() },
      }, { executor: conn });

    return invitation;
  }

  async decline(invitationId: number): Promise<void> {
    const inv = await invitationRepository.findById(invitationId);
    if (!inv) throw new Error('Invitation not found');
    if (inv.status !== 'sent' && inv.status !== 'read') {
      throw new Error('Invitation cannot be declined in its current state');
    }

    const invitation = new Invitation({
      id: invitationId, matchId: inv.match_id, userId: inv.user_id,
      status: inv.status, sentAt: new Date(), readAt: null,
      respondedAt: null, expiresAt: null,
    });
    invitation.decline();

    await invitationRepository.markDeclined(invitationId);

    await matchEventPublisher.publish({
      type: 'invitation:declined',
      payload: { matchId: inv.match_id, userId: inv.user_id, timestamp: new Date().toISOString() },
    });
  }

  async expireByMatchId(matchId: number, conn?: mysql.PoolConnection): Promise<void> {
    const affected = await invitationRepository.expireByMatchId(matchId, conn);
    if (affected > 0) {
      const userIds = await invitationRepository.findExpiredUserIds(matchId, conn);
      for (const userId of userIds) {
        await matchEventPublisher.publish({
          type: 'invitation:expired',
          payload: { matchId, userId, timestamp: new Date().toISOString() },
          }, { executor: conn });
      }
    }
  }

  /**
   * Resolve a single player's outstanding invitation for a match. Used when the
   * player becomes a participant through a different path (e.g. a join request
   * is approved) — the invitation is no longer actionable, so it is moved to the
   * terminal `expired` state. This runs inside the approving transaction and is
   * idempotent: only `sent`/`read` rows are touched, so double-approve cannot
   * double-expire.
   */
  async expireByMatch(matchId: number, userId: number, executor?: Executor): Promise<void> {
    const affected = await invitationRepository.expireByMatch(matchId, userId, executor);
    if (affected > 0) {
      await matchEventPublisher.publish({
        type: 'invitation:expired',
        payload: { matchId, userId, timestamp: new Date().toISOString() },
        }, { executor });
    }
  }
}

export const invitationService = new InvitationService();
