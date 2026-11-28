import { NotFoundError } from '../../../shared/errors/app-error.js';
import {
  coachSessionDataRepository,
  type CoachSessionStatusUpdate,
} from '../infrastructure/repositories/coach-session-data.repository.js';

const COACH_SESSION_STATUSES = [
  'requested', 'accepted', 'declined', 'counter_proposal',
  'pending_acceptance', 'scheduled', 'confirmed', 'in_progress', 'completed',
  'cancelled', 'no_show',
] as const;

type CoachSessionStatus = typeof COACH_SESSION_STATUSES[number];

const TRANSITIONS: Record<CoachSessionStatus, CoachSessionStatus[]> = {
  requested: ['accepted', 'declined', 'counter_proposal', 'cancelled'],
  accepted: ['pending_acceptance', 'cancelled'],
  declined: [],
  counter_proposal: ['pending_acceptance', 'cancelled'],
  pending_acceptance: ['confirmed', 'cancelled'],
  scheduled: ['in_progress', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  no_show: [],
};

export class InvalidTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Cannot transition from '${from}' to '${to}'`);
    this.name = 'InvalidTransitionError';
  }
}

export class CoachSessionStateService {
  /**
   * Validate that a state transition is allowed.
   */
  validateTransition(from: string, to: string): void {
    const allowed = TRANSITIONS[from as CoachSessionStatus];
    if (!allowed || !allowed.includes(to as CoachSessionStatus)) {
      throw new InvalidTransitionError(from, to);
    }
  }

  /**
   * Apply a state transition to a coach session.
   * - Validates the transition
   * - Updates the session status + timestamp
   * - Logs an immutable timeline event
   * - Returns the updated session
   */
  async transition(
    sessionId: number,
    to: string,
    actor: { id: number; role: string },
    metadata?: Record<string, any>,
  ): Promise<{ session: any; eventId: number }> {
    // 1. Fetch current session
    const rows = await coachSessionDataRepository.findSessionById(sessionId);
    if (!rows.length) {
      throw new NotFoundError('Coach session');
    }
    const session = rows[0];
    const from = session.status;

    // 2. Idempotency: if already in target state, return success
    if (from === to) {
      const existingEvents = await coachSessionDataRepository.findLatestTransitionEvent(
        sessionId,
        this.eventNameForTransition(from, to),
      );
      return {
        session,
        eventId: existingEvents.length ? (existingEvents[0] as any).id : 0,
      };
    }

    // 3. Validate transition
    this.validateTransition(from, to);

    // 4. Build timestamp updates
    const now = new Date();
    const updates: CoachSessionStatusUpdate = {
      timestampColumn: this.timestampColumnFor(to),
      timestampValue: now,
      status: to,
    };

    if (to === 'cancelled') {
      if (metadata?.cancelledBy) {
        updates.cancelledBy = metadata.cancelledBy;
      }
      if (metadata?.reason) {
        updates.cancellationReason = metadata.reason;
      }
    }

    if (to === 'counter_proposal' || to === 'pending_acceptance') {
      if (metadata?.proposedStartTime) {
        updates.proposedStartTime = metadata.proposedStartTime;
      }
      if (metadata?.proposedEndTime) {
        updates.proposedEndTime = metadata.proposedEndTime;
      }
      if (metadata?.proposedCourtId) {
        updates.proposedCourtId = metadata.proposedCourtId;
      }
    }

    // 5. Apply transaction
    const conn = await coachSessionDataRepository.acquireConnection();
    try {
      await conn.beginTransaction();

      await coachSessionDataRepository.updateSessionStatus(sessionId, updates, conn);

      const eventName = this.eventNameForTransition(from, to);
      const eventId = await coachSessionDataRepository.insertEvent(
        sessionId,
        eventName,
        actor,
        metadata,
        conn,
      );

      // Re-fetch updated session
      const updatedRows = await coachSessionDataRepository.findSessionByIdForUpdate(sessionId, conn);

      await conn.commit();

      return { session: updatedRows[0], eventId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Log an immutable timeline event without changing session status.
   */
  async logEvent(
    sessionId: number,
    event: string,
    actor: { id: number; role: string },
    metadata?: Record<string, any>,
  ): Promise<number> {
    return coachSessionDataRepository.insertEvent(sessionId, event, actor, metadata);
  }

  /**
   * Get the timeline for a session.
   */
  async getTimeline(sessionId: number): Promise<any[]> {
    return coachSessionDataRepository.findTimeline(sessionId);
  }

  /**
   * Get all available transitions from current status.
   */
  getAllowedTransitions(from: string): string[] {
    return TRANSITIONS[from as CoachSessionStatus] || [];
  }

  /**
   * Map a state transition to a canonical event name.
   */
  private eventNameForTransition(from: string, to: string): string {
    const map: Record<string, Record<string, string>> = {
      requested: {
        accepted: 'accepted',
        declined: 'declined',
        counter_proposal: 'counter_proposal',
        cancelled: 'cancelled',
      },
      accepted: {
        pending_acceptance: 'court_selected',
        cancelled: 'cancelled',
      },
      counter_proposal: {
        pending_acceptance: 'court_selected',
        cancelled: 'cancelled',
      },
      pending_acceptance: {
        confirmed: 'confirmed',
        cancelled: 'cancelled',
      },
      confirmed: {
        in_progress: 'started',
        cancelled: 'cancelled',
      },
      in_progress: {
        completed: 'completed',
        cancelled: 'cancelled',
      },
    };
    return map[from]?.[to] || to;
  }

  /**
   * Which timestamp column to populate for a given status.
   */
  private timestampColumnFor(status: string): string | null {
    const map: Record<string, string> = {
      requested: 'requested_at',
      accepted: 'responded_at',
      declined: 'responded_at',
      counter_proposal: 'responded_at',
      confirmed: 'confirmed_at',
    };
    return map[status] || null;
  }
}

export const coachSessionStateService = new CoachSessionStateService();
