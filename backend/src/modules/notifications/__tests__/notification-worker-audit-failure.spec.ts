import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-023B regression evidence — the notification worker's previously empty
 * `catch {}` around audit calls now emits a structured event + metric while
 * leaving delivery outcomes unchanged. DB/network dependencies are mocked.
 */

const repo = vi.hoisted(() => ({
  createDelivery: vi.fn(),
  updateDeliveryStatus: vi.fn(),
  recordAnalytics: vi.fn(),
  sendToDeadLetter: vi.fn(),
  getFailedDeliveries: vi.fn(),
  retryFromDeadLetter: vi.fn(),
  getDelivery: vi.fn(),
  findDeliveredDelivery: vi.fn(),
}));
const deliver = vi.hoisted(() => vi.fn());
const auditEvent = vi.hoisted(() => vi.fn());
const queueAdd = vi.hoisted(() => vi.fn());
const logFns = vi.hoisted(() => ({
  error: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(), query: vi.fn() }),
}));
vi.mock('../infrastructure/repositories/delivery.repository.js', () => repo);
vi.mock('../infrastructure/repositories/notification.repository.js', () => ({
  notificationRepository: { create: vi.fn(async () => 1) },
}));
vi.mock('../application/template.service.js', () => ({
  getTemplate: vi.fn(async () => ({ id: 1, version: 1, type: 'info' })),
  resolveTemplate: vi.fn(() => ({ title: 'Title', body: 'Body' })),
}));
vi.mock('../application/presence.service.js', () => ({
  isOnline: vi.fn(async () => false),
  queueForReconnect: vi.fn(),
}));
vi.mock('../infrastructure/providers/provider.interface.js', () => ({ deliverToChannel: deliver }));
vi.mock('../application/quiet-hours.service.js', () => ({
  isInQuietHours: vi.fn(async () => ({ inQuietHours: false })),
  shouldBypassQuietHours: vi.fn(async () => false),
}));
vi.mock('../application/audit.service.js', () => ({ recordAuditEvent: auditEvent }));
vi.mock('../application/ab-testing.service.js', () => ({
  selectVariant: vi.fn(async () => ({ templateId: null })),
  recordAbResult: vi.fn(),
}));
vi.mock('../application/feature-flags.service.js', () => ({ isFeatureEnabled: vi.fn(async () => false) }));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({ queueService: { add: queueAdd } }));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => logFns,
  logger: logFns,
}));

import { handleProcessNotification } from '../infrastructure/notification.worker.js';
import {
  AUDIT_PERSISTENCE_FAILED_EVENT,
  auditPersistenceFailuresTotal,
} from '../../audit-log/infrastructure/audit-failure.observability.js';

const JOB = {
  notificationId: 11,
  userId: 5,
  channel: 'email',
  deliveryId: 0,
  templateId: 1,
  locale: 'en',
  eventName: 'booking:confirmed',
  categorySlug: 'bookings',
  title: 'Title',
  body: 'Body',
  priority: 'normal',
};

beforeEach(() => {
  Object.values(repo).forEach((fn) => fn.mockReset());
  deliver.mockReset();
  auditEvent.mockReset();
  queueAdd.mockReset();
  Object.values(logFns).forEach((fn) => fn.mockClear());
  auditPersistenceFailuresTotal.reset();

  repo.createDelivery.mockResolvedValue(101);
  repo.findDeliveredDelivery.mockResolvedValue(null);
  repo.getDelivery.mockResolvedValue({ id: 101, attempts: 1, maxRetries: 3 });
  deliver.mockResolvedValue({ success: true, provider: 'email' });
});

describe('CZ-023B — notification worker audit boundary', () => {
  it('an injected audit failure is structured/counted and never changes successful delivery', async () => {
    auditEvent.mockRejectedValue(new Error('injected audit failure'));

    await expect(handleProcessNotification({ ...JOB })).resolves.toBeUndefined();

    expect(repo.updateDeliveryStatus).toHaveBeenCalledWith(101, 'delivered');
    expect(repo.sendToDeadLetter).not.toHaveBeenCalled();
    expect(auditEvent).toHaveBeenCalled();

    const failureCalls = logFns.error.mock.calls.filter(
      ([context]) => (context as Record<string, unknown>)?.event === AUDIT_PERSISTENCE_FAILED_EVENT,
    );
    expect(failureCalls.length).toBeGreaterThan(0);
    const [context, message] = failureCalls[0] as [Record<string, unknown>, string];
    expect(message).toBe(AUDIT_PERSISTENCE_FAILED_EVENT);
    expect(context).toMatchObject({
      event: AUDIT_PERSISTENCE_FAILED_EVENT,
      source: 'notification_worker_audit',
      entityType: 'notification',
      entityId: 11,
      outcome: 'ignored_best_effort',
    });
    const metric = await auditPersistenceFailuresTotal.get();
    const failureTotal = metric.values
      .filter((value) => value.labels.source === 'notification_worker_audit')
      .reduce((sum, value) => sum + value.value, 0);
    expect(failureTotal).toBeGreaterThan(0);
  });
});
