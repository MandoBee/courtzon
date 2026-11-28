import client from 'prom-client';
import { registry } from '../../../infrastructure/metrics/metrics.js';
import { createModuleLogger } from '../../../shared/utils/logger.js';

/**
 * CZ-023B — shared observability for best-effort audit writes.
 *
 * Audit persistence failures remain non-fatal (existing policy): the business
 * operation that emitted the audit must not fail because the audit row could
 * not be written. Previously several call sites swallowed the error entirely,
 * logged an unstructured message, or had no metric at all.
 *
 * This helper emits one stable structured event and increments one bounded
 * counter. Raw errors, SQL, request bodies, tokens and before/after state are
 * deliberately NOT logged — only allowlisted identifiers are included.
 */

export const AUDIT_PERSISTENCE_FAILED_EVENT = 'audit.persistence_failed' as const;

export type AuditFailureSource =
  | 'audit_log'
  | 'audit_command'
  | 'notification_audit_trail'
  | 'notification_worker_audit'
  | 'subscription_activation_audit'
  | 'settlement_reconciliation_audit';

export interface AuditFailureContext {
  source: AuditFailureSource;
  action?: string;
  entityType?: string;
  entityId?: number | string;
  commandId?: string;
  correlationId?: string;
}

const METRIC_NAME = 'courtzon_audit_persistence_failures_total';

/**
 * Reuse an already-registered counter if this module is re-evaluated against
 * the same registry (Vitest/HMR/module reload safety). No new dependency.
 */
export const auditPersistenceFailuresTotal: client.Counter<'source'> =
  (registry.getSingleMetric(METRIC_NAME) as client.Counter<'source'>) ??
  new client.Counter({
    name: METRIC_NAME,
    help: 'Total best-effort audit persistence failures (business operation continues).',
    labelNames: ['source'] as const,
    registers: [registry],
  });

const log = createModuleLogger('audit-failure');

function safeText(value: unknown, maxLength = 128): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function safeEntityId(value: unknown): number | string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') return safeText(value, 64);
  return undefined;
}

function safeErrorField(err: unknown, field: 'name' | 'code'): string | undefined {
  if (typeof err !== 'object' || err === null || !(field in err)) return undefined;
  const value = (err as Record<string, unknown>)[field];
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return safeText(value, 64);
}

/**
 * Report an audit persistence failure without changing the caller's outcome.
 * The metric is incremented even if the logger is unavailable, and logging is
 * still attempted if metric instrumentation unexpectedly throws.
 */
export function reportAuditPersistenceFailure(err: unknown, context: AuditFailureContext): void {
  const labels = { source: context.source };

  try {
    auditPersistenceFailuresTotal.inc(labels);
  } catch {
    // Observability must never turn a best-effort audit miss into a business error.
  }

  log.error({
    event: AUDIT_PERSISTENCE_FAILED_EVENT,
    source: context.source,
    action: safeText(context.action),
    entityType: safeText(context.entityType),
    entityId: safeEntityId(context.entityId),
    commandId: safeText(context.commandId, 64),
    correlationId: safeText(context.correlationId, 64),
    errorName: safeErrorField(err, 'name') ?? 'UnknownError',
    errorCode: safeErrorField(err, 'code'),
    outcome: 'ignored_best_effort',
  }, AUDIT_PERSISTENCE_FAILED_EVENT);
}

/**
 * Run an audit write under the existing best-effort policy.
 * Returns true only when persistence actually succeeded; never throws.
 */
export async function executeAuditWrite(
  write: () => Promise<void>,
  context: AuditFailureContext,
): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (err) {
    reportAuditPersistenceFailure(err, context);
    return false;
  }
}
