import { getPool } from '../../../../database/mysql.js';
import { runProvidedTransaction } from '../../../../database/database.transaction.js';
import { matchRepository } from '../../infrastructure/repositories/match.repository.js';
import { invitationService } from './invitation.service.js';
import { joinRequestService } from './join-request.service.js';
import { matchEventPublisher } from '../events/match-event-publisher.js';
import { createModuleLogger } from '../../../../shared/utils/logger.js';
import { deadlineRepository } from '../../infrastructure/repositories/deadline.repository.js';

const log = createModuleLogger('deadline-service');

export class DeadlineService {
  async closeExpiredMatches(): Promise<number> {
    const rows = await deadlineRepository.findExpiredOpenMatchIds();

    let closed = 0;
    for (const row of rows as any[]) {
      try {
        const match = await matchRepository.findById(row.id);
        if (!match) continue;

        match.transition('closed');
        await this.closeMatch(match.id);
        closed++;
      } catch (err) {
        log.error({ err, matchId: row.id }, 'Failed to close expired match');
      }
    }
    return closed;
  }

  private async closeMatch(matchId: number): Promise<void> {
    const pool = getPool();
    const conn = await pool.getConnection();
    try {
      // Group 6 — ALS transaction context: invitation/join-request events emitted
      // inside this manual transaction are delivered only after commit.
      await runProvidedTransaction(conn, async () => {
        await deadlineRepository.closeMatch(matchId, conn);

        await invitationService.expireByMatchId(matchId, conn);
        await joinRequestService.autoRejectPendingByMatchId(matchId, conn);

        await matchEventPublisher.publish({
          type: 'match:updated',
          payload: { matchId, timestamp: new Date().toISOString() },
        }, { executor: conn });
      });
    } finally {
      conn.release();
    }
  }

  async voidEmptyMatches(): Promise<number> {
    const rows = await deadlineRepository.findVoidCandidateIds();

    for (const row of rows as any[]) {
      await deadlineRepository.voidMatch(row.id);
    }
    return rows.length;
  }
}

export const deadlineService = new DeadlineService();
