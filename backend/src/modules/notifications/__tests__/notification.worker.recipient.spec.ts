import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ProcessNotificationDigestJob,
  SendScheduledNotificationJob,
} from '../../../infrastructure/queue/queue.service.js';

/**
 * CZ-001 — scheduled and digest worker recipient integrity.
 *
 * The scheduled worker (including `booking:reminder`) and the digest worker
 * must skip a missing recipient terminally, without creating notification or
 * delivery rows and without consuming retries. Unrelated failures still reject.
 */
const repo = vi.hoisted(() => ({
  createDelivery: vi.fn(async () => 1),
  updateDeliveryStatus: vi.fn(async () => undefined),
  recordAnalytics: vi.fn(async () => undefined),
  sendToDeadLetter: vi.fn(async () => 1),
  getFailedDeliveries: vi.fn(async () => []),
  retryFromDeadLetter: vi.fn(async () => undefined),
  getDelivery: vi.fn(async () => null),
  findDeliveredDelivery: vi.fn(async () => null),
}));
const notificationRepo = vi.hoisted(() => ({
  create: vi.fn(),
  recipientExists: vi.fn(),
  hasExisting: vi.fn(),
}));
const deliver = vi.hoisted(() => vi.fn(async () => ({ success: true, provider: 'in_app' })));
const auditEvent = vi.hoisted(() => vi.fn(async () => undefined));
const queueAdd = vi.hoisted(() => vi.fn(async () => undefined));
const logFns = vi.hoisted(() => ({
  error: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: vi.fn(async () => [[]]) }),
}));
vi.mock('../infrastructure/repositories/delivery.repository.js', () => repo);
vi.mock('../infrastructure/repositories/notification.repository.js', () => ({
  notificationRepository: notificationRepo,
}));
vi.mock('../application/template.service.js', () => ({
  getTemplate: vi.fn(async () => ({
    id: 1,
    version: 1,
    type: 'info',
    priority: 'normal',
    titleTemplate: '',
    bodyTemplate: '',
  })),
  resolveTemplate: vi.fn(() => ({ title: 'Title', body: 'Body' })),
}));
vi.mock('../application/presence.service.js', () => ({
  isOnline: vi.fn(async () => false),
  queueForReconnect: vi.fn(),
}));
vi.mock('../infrastructure/providers/provider.interface.js', () => ({
  deliverToChannel: deliver,
}));
vi.mock('../application/quiet-hours.service.js', () => ({
  isInQuietHours: vi.fn(async () => ({ inQuietHours: false })),
  shouldBypassQuietHours: vi.fn(async () => false),
}));
vi.mock('../application/audit.service.js', () => ({ recordAuditEvent: auditEvent }));
vi.mock('../application/ab-testing.service.js', () => ({
  selectVariant: vi.fn(async () => ({ templateId: null })),
  recordAbResult: vi.fn(),
}));
vi.mock('../application/feature-flags.service.js', () => ({
  isFeatureEnabled: vi.fn(async () => false),
}));
vi.mock('../../../infrastructure/queue/queue.service.js', () => ({
  queueService: { add: queueAdd },
}));
vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => logFns,
  logger: logFns,
}));

const { handleSendScheduledNotification, handleProcessNotificationDigest } = await import(
  '../infrastructure/notification.worker.js'
);

function scheduledJob(overrides: Partial<SendScheduledNotificationJob> = {}): SendScheduledNotificationJob {
  return {
    templateId: 0,
    userId: 77,
    scheduledAt: new Date('2026-12-07T10:00:00.000Z'),
    payload: { eventName: 'booking:reminder', bookingId: 9 },
    locale: 'en',
    ...overrides,
  };
}

function digestJob(overrides: Partial<ProcessNotificationDigestJob> = {}): ProcessNotificationDigestJob {
  return {
    userId: 77,
    categorySlug: 'system',
    eventName: 'system:digest',
    windowId: 1,
    count: 2,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  notificationRepo.recipientExists.mockResolvedValue(true);
  notificationRepo.hasExisting.mockResolvedValue(false);
  notificationRepo.create.mockResolvedValue(501);
  repo.createDelivery.mockResolvedValue(77);
  auditEvent.mockResolvedValue(undefined);
  queueAdd.mockResolvedValue(undefined);
});

describe('CZ-001 — scheduled worker recipient integrity', () => {
  it('terminally skips a missing booking-reminder recipient', async () => {
    notificationRepo.recipientExists.mockResolvedValueOnce(false);

    await expect(handleSendScheduledNotification(scheduledJob({ userId: 404 })))
      .resolves.toBeUndefined();

    expect(notificationRepo.create).not.toHaveBeenCalled();
    expect(repo.createDelivery).not.toHaveBeenCalled();
    expect(logFns.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 404, eventName: 'booking:reminder', reason: 'recipient_missing' }),
      expect.any(String),
    );
  });

  it('keeps valid booking-reminder behavior unchanged', async () => {
    notificationRepo.create.mockResolvedValueOnce(501);

    await expect(handleSendScheduledNotification(scheduledJob()))
      .resolves.toBeUndefined();

    expect(notificationRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 77, eventName: 'booking:reminder' }),
    );
    expect(repo.createDelivery).toHaveBeenCalledWith(501, 77, 'in_app');
    expect(repo.recordAnalytics).toHaveBeenCalledWith(501, 77, 'sent', 'in_app');
  });

  it('terminally skips a missing recipient for another non-tournament event', async () => {
    notificationRepo.recipientExists.mockResolvedValueOnce(false);

    await expect(handleSendScheduledNotification(scheduledJob({
      userId: 404,
      payload: { eventName: 'system:birthday' },
    }))).resolves.toBeUndefined();

    expect(notificationRepo.create).not.toHaveBeenCalled();
    expect(logFns.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 404, eventName: 'system:birthday', reason: 'recipient_missing' }),
      expect.any(String),
    );
  });

  it('keeps unrelated scheduled-worker failures retryable', async () => {
    notificationRepo.create.mockRejectedValueOnce(new Error('db down'));

    await expect(handleSendScheduledNotification(scheduledJob())).rejects.toThrow('db down');
  });
});

describe('CZ-001 — digest worker recipient integrity', () => {
  it('terminally skips a missing digest recipient', async () => {
    notificationRepo.recipientExists.mockResolvedValueOnce(false);

    await expect(handleProcessNotificationDigest(digestJob({ userId: 404 })))
      .resolves.toBeUndefined();

    expect(notificationRepo.create).not.toHaveBeenCalled();
    expect(repo.createDelivery).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(logFns.warn).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 404, eventName: 'system:digest', reason: 'recipient_missing' }),
      expect.any(String),
    );
  });

  it('keeps valid digest behavior unchanged', async () => {
    notificationRepo.create.mockResolvedValueOnce(601);

    await expect(handleProcessNotificationDigest(digestJob()))
      .resolves.toBeUndefined();

    expect(notificationRepo.hasExisting).not.toHaveBeenCalled();
    expect(notificationRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 77, eventName: 'system:digest' }),
    );
    expect(repo.createDelivery).toHaveBeenCalledWith(601, 77, 'in_app');
    expect(repo.recordAnalytics).toHaveBeenCalledWith(601, 77, 'digested', 'in_app');
  });

  it('suppresses a duplicate digest retry when the idempotency key already exists', async () => {
    const idempotencyKey = 'digest-hourly-2026-12-15T10-77';
    notificationRepo.hasExisting.mockResolvedValueOnce(true);

    await expect(handleProcessNotificationDigest(digestJob({ idempotencyKey })))
      .resolves.toBeUndefined();

    expect(notificationRepo.hasExisting).toHaveBeenCalledWith(
      77,
      'system:digest',
      'digest_run',
      idempotencyKey,
    );
    expect(notificationRepo.create).not.toHaveBeenCalled();
    expect(repo.createDelivery).not.toHaveBeenCalled();
    expect(repo.recordAnalytics).not.toHaveBeenCalled();
    expect(auditEvent).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(logFns.info).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 77,
        eventName: 'system:digest',
        idempotencyKey,
        reason: 'duplicate_suppressed',
      }),
      expect.any(String),
    );
  });

  it('stores the idempotency key on first digest creation and suppresses repeated execution', async () => {
    const idempotencyKey = 'digest-hourly-2026-12-15T10-77';
    const seen = new Set<string>();
    notificationRepo.hasExisting.mockImplementation(async (_u: number, _e: string, _t: string, key: string) => seen.has(key));
    notificationRepo.create.mockImplementation(async (data: any) => {
      if (data.relatedEntityId) seen.add(data.relatedEntityId);
      return 602;
    });

    await expect(handleProcessNotificationDigest(digestJob({ idempotencyKey })))
      .resolves.toBeUndefined();
    await expect(handleProcessNotificationDigest(digestJob({ idempotencyKey })))
      .resolves.toBeUndefined();

    expect(notificationRepo.hasExisting).toHaveBeenCalledWith(
      77,
      'system:digest',
      'digest_run',
      idempotencyKey,
    );
    expect(notificationRepo.create).toHaveBeenCalledTimes(1);
    expect(notificationRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 77,
        eventName: 'system:digest',
        relatedEntityType: 'digest_run',
        relatedEntityId: idempotencyKey,
      }),
    );
    expect(repo.createDelivery).toHaveBeenCalledTimes(1);
    expect(repo.createDelivery).toHaveBeenCalledWith(602, 77, 'in_app');
    expect(repo.recordAnalytics).toHaveBeenCalledTimes(1);
  });

  it('keeps unrelated digest-worker failures retryable', async () => {
    notificationRepo.create.mockRejectedValueOnce(new Error('db down'));

    await expect(handleProcessNotificationDigest(digestJob())).rejects.toThrow('db down');
  });
});
