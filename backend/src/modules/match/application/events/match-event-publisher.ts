import type mysql from 'mysql2/promise';
import { eventBusV2 } from '../../../../shared/event-bus/index.js';
import { createModuleLogger } from '../../../../shared/utils/logger.js';
import { matchEventAudienceRepository } from '../../infrastructure/repositories/match-event-audience.repository.js';
import type { MatchDomainEvent, MatchRealtimeAudience } from './match.events.js';

const log = createModuleLogger('match-event-publisher');

export interface MatchPublishOptions {
  /**
   * Executor for the source audience read. When the domain event is emitted
   * from inside the same transaction, pass the transaction connection so the
   * context (including match_participants) is visible.
   */
  executor?: mysql.Pool | mysql.PoolConnection;
  /** Explicit audience overrides (e.g. a roster captured before it is cleared). */
  audience?: Partial<MatchRealtimeAudience>;
}

export class MatchEventPublisher {
  async publish(event: MatchDomainEvent, options: MatchPublishOptions = {}): Promise<void> {
    let payload = event.payload as unknown as Record<string, unknown>;
    try {
      const context = await this.resolveAudience(event.payload.matchId, options);
      payload = { ...event.payload, ...context };
    } catch (err) {
      // A failed context read must never swallow the domain event.
      log.error({ err, type: event.type, matchId: event.payload.matchId }, 'match.audience_resolve_failed');
    }

    // When the domain event is created inside a transaction, the outbox row and
    // the socket/notification delivery MUST be transaction-bound: the outbox
    // insert goes through the SAME connection (atomic with the business write)
    // and the in-memory handlers fire only after commit via the ALS transaction
    // context established by withTransaction / runProvidedTransaction.
    const executor = options.executor ?? null;
    const isConnection = executor != null && typeof (executor as mysql.PoolConnection).beginTransaction === 'function';
    const transactionConnection = isConnection ? (executor as mysql.PoolConnection) : undefined;
    eventBusV2.emit(event.type as never, payload as never, undefined, transactionConnection);
  }

  private async resolveAudience(matchId: number, options: MatchPublishOptions): Promise<MatchRealtimeAudience> {
    const { matchRows, participantRows } = await matchEventAudienceRepository.load(matchId, options.executor);
    const row = matchRows[0] as Record<string, unknown> | undefined;

    const context: MatchRealtimeAudience = {
      organisationId: row ? (row.tournament_organisation_id ?? row.booking_organisation_id ?? null) as number | null : null,
      branchId: row ? (row.tournament_branch_id ?? row.booking_branch_id ?? null) as number | null : null,
      bookingId: row ? row.booking_id as number | null : null,
      tournamentId: row ? row.tournament_id as number | null : null,
      visibility: row ? row.visibility as MatchRealtimeAudience['visibility'] : null,
      creatorId: row
        ? (row.public_creator_id ?? row.tournament_creator_id ?? row.booking_user_id ?? null) as number | null
        : undefined,
      participantUserIds: participantRows.map((r) => Number((r as Record<string, unknown>).user_id)),
    };

    return {
      ...context,
      ...(options.audience ?? {}),
    };
  }
}

export const matchEventPublisher = new MatchEventPublisher();