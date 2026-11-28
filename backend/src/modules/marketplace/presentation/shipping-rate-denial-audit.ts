import type { FastifyReply, FastifyRequest } from 'fastify';
import { recordAudit } from '../../audit-log/index.js';

/**
 * Phase 1F-10 — narrow, route-scoped denial observability for Shipping Rates.
 *
 * The audit_logs contract already provides actor_id, action, entity_type and
 * reason. No schema change is needed. Denial events intentionally omit
 * entityId/ipAddress/userAgent: client org ids are untrusted and raw headers
 * must never be copied into audit rows.
 */

export const SHIPPING_RATE_ACCESS_DENIED = 'SHIPPING_RATE.ACCESS_DENIED' as const;

export const SHIPPING_RATE_DENIAL_REASONS = [
  'NO_PERMISSION',
  'ORG_NOT_APPROVED',
  'CROSS_TENANT',
  'PLATFORM_ADMIN_REQUIRED',
] as const;

export type ShippingRateDenialReason = typeof SHIPPING_RATE_DENIAL_REASONS[number];

/** Per-request marker: one denial may produce at most one audit event. */
const DENIAL_AUDITED = Symbol.for('courtzon.shippingRateDenialAudited');

export function auditShippingRateDenialOnce(
  request: FastifyRequest,
  reason: ShippingRateDenialReason,
): void {
  const rawActorId = (request as any).userId;
  const actorId = Number(rawActorId);
  // Anonymous denials are not audited: the contract has no trustworthy actor
  // and inventing one would misattribute the event.
  if (!Number.isSafeInteger(actorId) || actorId <= 0) return;
  if ((request as any)[DENIAL_AUDITED] === true) return;
  (request as any)[DENIAL_AUDITED] = true;

  try {
    // recordAudit is best-effort; a failed write must never change the response.
    Promise.resolve(recordAudit({
      actorId,
      action: SHIPPING_RATE_ACCESS_DENIED,
      entityType: 'shipping_rate',
      reason,
    })).catch(() => {});
  } catch {
    // Synchronous failure is ignored for the same reason.
  }
}

type ShippingRateGuard = (
  request: FastifyRequest,
  reply: FastifyReply,
) => Promise<unknown> | unknown;

/**
 * Wrap an existing guard without changing its decision or response. Only an
 * actual 403 response is audited; 401/400/500 are left untouched.
 */
export function auditedShippingRateGuard(
  guard: ShippingRateGuard,
  reason: ShippingRateDenialReason,
) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await guard(request, reply);
    if (reply.statusCode === 403) auditShippingRateDenialOnce(request, reason);
  };
}
