import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Event delivery integrity regression suite.
 *
 * SAFETY: database, outbox repository, queue and logger side effects are mocked.
 * No MySQL, Redis, Docker, Live, Paymob or schema operation is performed.
 *
 * Contract under test:
 *  - emit() awaits outbox persistence and propagates persistence failures;
 *  - duplicate event_ids are skipped (no second in-memory/queue delivery);
 *  - listener/enqueue failures are contained and observable, never unhandled;
 *  - post-commit delivery failures never roll back committed business work.
 */

vi.mock('../../database/mysql.js', () => ({
  getPool: vi.fn(),
  acquireConnection: vi.fn(),
}));

vi.mock('../../infrastructure/event-store/published-events.repository.js', () => ({
  publishedEventsRepository: {
    insertOnce: vi.fn(),
    insert: vi.fn(),
  },
}));

vi.mock('../../infrastructure/queue/queue.service.js', () => ({
  queueService: { addToQueue: vi.fn(), add: vi.fn() },
}));

vi.mock('../../infrastructure/dead-letter/dead-letter.repository.js', () => ({
  deadLetterRepository: {
    findPendingByMessageIdAndType: vi.fn(),
    insert: vi.fn(),
    incrementRetry: vi.fn(),
    markResolved: vi.fn(),
    findRetryableByType: vi.fn(),
  },
}));

import { getPool } from '../../database/mysql.js';
import { runProvidedTransaction } from '../../database/database.transaction.js';
import { publishedEventsRepository } from '../../infrastructure/event-store/published-events.repository.js';
import { deadLetterRepository } from '../../infrastructure/dead-letter/dead-letter.repository.js';
import { queueService } from '../../infrastructure/queue/queue.service.js';
import { registry } from '../../infrastructure/metrics/metrics.js';
import { eventBusV2, handleOutboxRetry, handleOutboxRetryDlqSweep, OUTBOX_RETRY_JOB } from './event-bus.v2.js';

function fakeConnection(order: string[]) {
  return {
    beginTransaction: vi.fn(async () => { order.push('begin'); }),
    commit: vi.fn(async () => { order.push('commit'); }),
    rollback: vi.fn(async () => { order.push('rollback'); }),
    execute: vi.fn(async () => [[]]),
    query: vi.fn(async () => [[]]),
    release: vi.fn(),
  } as never;
}

async function settleMicrotasks() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

async function counterValue(name: string, labels: Record<string, string>): Promise<number> {
  const metric = registry.getSingleMetric(name) as any;
  if (!metric) throw new Error(`Missing metric ${name}`);
  const result = await metric.get();
  const row = result.values.find((v: any) =>
    Object.entries(labels).every(([key, value]) => v.labels[key] === value),
  );
  return row ? Number(row.value) : 0;
}

beforeEach(() => {
  vi.clearAllMocks();
  (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockReset();
  (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (publishedEventsRepository.insert as ReturnType<typeof vi.fn>).mockReset();
  (publishedEventsRepository.insert as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (queueService.addToQueue as ReturnType<typeof vi.fn>).mockReset();
  (queueService.addToQueue as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (queueService.add as ReturnType<typeof vi.fn>).mockReset();
  (queueService.add as ReturnType<typeof vi.fn>).mockResolvedValue('outbox-retry-job');
  (deadLetterRepository.findPendingByMessageIdAndType as ReturnType<typeof vi.fn>).mockReset();
  (deadLetterRepository.findPendingByMessageIdAndType as ReturnType<typeof vi.fn>).mockResolvedValue(null);
  (deadLetterRepository.insert as ReturnType<typeof vi.fn>).mockReset();
  (deadLetterRepository.insert as ReturnType<typeof vi.fn>).mockResolvedValue(77);
  (deadLetterRepository.incrementRetry as ReturnType<typeof vi.fn>).mockReset();
  (deadLetterRepository.incrementRetry as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (deadLetterRepository.markResolved as ReturnType<typeof vi.fn>).mockReset();
  (deadLetterRepository.markResolved as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (deadLetterRepository.findRetryableByType as ReturnType<typeof vi.fn>).mockReset();
  (deadLetterRepository.findRetryableByType as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (getPool as ReturnType<typeof vi.fn>).mockReturnValue({
    execute: vi.fn().mockResolvedValue([[]]),
    query: vi.fn().mockResolvedValue([[]]),
  });
});

describe('EventBus failure regression - delivery contract', () => {
  it('success: persists once and delivers exactly one in-memory event', async () => {
    const received: any[] = [];
    eventBusV2.on('reg.success', (data: any) => received.push(data));

    await expect(eventBusV2.emit('reg.success', { value: 1 })).resolves.toBeUndefined();

    expect(publishedEventsRepository.insertOnce).toHaveBeenCalledTimes(1);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ value: 1 });
  });

  it('listener rejection is contained: emit resolves and later handlers still run', async () => {
    const later = vi.fn();
    eventBusV2.on('reg.listener-reject', () => Promise.reject(new Error('listener exploded')));
    eventBusV2.on('reg.listener-reject', later);

    await expect(eventBusV2.emit('reg.listener-reject', { value: 2 })).resolves.toBeUndefined();
    await settleMicrotasks();

    expect(later).toHaveBeenCalledTimes(1);
  });

  it('sync exception is contained: emit resolves and later handlers still run', async () => {
    const later = vi.fn();
    eventBusV2.on('reg.sync-throw', () => { throw new Error('sync exploded'); });
    eventBusV2.on('reg.sync-throw', later);

    await expect(eventBusV2.emit('reg.sync-throw', { value: 3 })).resolves.toBeUndefined();

    expect(later).toHaveBeenCalledTimes(1);
  });

  it('async rejection is caught after an await boundary', async () => {
    const later = vi.fn();
    eventBusV2.on('reg.async-reject', async () => {
      await Promise.resolve();
      throw new Error('async exploded');
    });
    eventBusV2.on('reg.async-reject', later);

    await expect(eventBusV2.emit('reg.async-reject', { value: 4 })).resolves.toBeUndefined();
    await settleMicrotasks();

    expect(later).toHaveBeenCalledTimes(1);
  });

  it('multi-listener failure does not stop the remaining listeners', async () => {
    const third = vi.fn();
    eventBusV2.on('reg.multi', () => { throw new Error('first failed'); });
    eventBusV2.on('reg.multi', () => Promise.reject(new Error('second failed')));
    eventBusV2.on('reg.multi', third);

    await expect(eventBusV2.emit('reg.multi', { value: 5 })).resolves.toBeUndefined();
    await settleMicrotasks();

    expect(third).toHaveBeenCalledTimes(1);
  });

  it('duplicate protection: an already-persisted event skips all delivery side effects', async () => {
    const delivered = vi.fn();
    eventBusV2.on('reg.duplicate', delivered);
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const before = await counterValue('courtzon_eventbus_emit_duplicate_total', { event_name: 'reg.duplicate' });

    await expect(eventBusV2.emit('reg.duplicate', { value: 6 })).resolves.toBeUndefined();

    const after = await counterValue('courtzon_eventbus_emit_duplicate_total', { event_name: 'reg.duplicate' });
    expect(publishedEventsRepository.insertOnce).toHaveBeenCalledTimes(1);
    expect(delivered).not.toHaveBeenCalled();
    expect(queueService.addToQueue).not.toHaveBeenCalled();
    expect(after).toBe(before + 1);
  });

  it('no unhandled rejection is produced by a rejected in-memory handler', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      eventBusV2.on('reg.unhandled', () => Promise.reject(new Error('must not surface')));
      await eventBusV2.emit('reg.unhandled', { value: 7 });
      await settleMicrotasks();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('unawaited outbox failure never becomes an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    const err = Object.assign(new Error('unobserved outbox failure'), { code: 'ECONNRESET' });
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockRejectedValueOnce(err);

    try {
      // Deliberately fire-and-forget: the EventBus must attach its own observer.
      void eventBusV2.emit('reg.unobserved-outbox', { value: 10 });
      await settleMicrotasks();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('outbox persistence failure rejects emit and increments the failure counter', async () => {
    const eventName = 'reg.observability';
    const before = await counterValue('courtzon_eventbus_emit_failed_total', { event_name: eventName });
    const err = Object.assign(new Error('outbox down'), { code: 'ECONNRESET' });
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockRejectedValueOnce(err);

    await expect(eventBusV2.emit(eventName, { value: 8 })).rejects.toThrow('outbox down');

    const after = await counterValue('courtzon_eventbus_emit_failed_total', { event_name: eventName });
    expect(after).toBe(before + 1);
    expect(queueService.addToQueue).not.toHaveBeenCalled();
  });

  it('post-commit queue failure never rolls back the committed transaction', async () => {
    const order: string[] = [];
    const conn = fakeConnection(order);
    const delivered = vi.fn();
    eventBusV2.on('reg.post-commit', delivered);
    eventBusV2.subscribe({
      subscriberId: 'reg.post-commit.subscriber',
      eventName: 'reg.post-commit',
      queueName: 'reg.post-commit.queue',
      handler: async () => {},
    });
    (queueService.addToQueue as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('redis down'));

    await runProvidedTransaction(conn, async () => {
      await eventBusV2.emit('reg.post-commit', { value: 9 });
      expect(delivered).not.toHaveBeenCalled();
    });

    expect(order).toEqual(['begin', 'commit']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(delivered).toHaveBeenCalledTimes(1);
    expect(queueService.addToQueue).toHaveBeenCalledTimes(1);
  });

  it('unawaited outbox failure after commit schedules a durable retry (no silent loss)', async () => {
    const order: string[] = [];
    const conn = fakeConnection(order);
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(Object.assign(new Error('outbox down'), { code: 'ECONNRESET' }));

    await runProvidedTransaction(conn, async () => {
      // Deliberately fire-and-forget, matching the non-awaited production callsites.
      void eventBusV2.emit('reg.durable-retry', { value: 11 });
    });
    await settleMicrotasks();

    expect(order).toEqual(['begin', 'commit']);
    expect(conn.rollback).not.toHaveBeenCalled();
    expect(queueService.add).toHaveBeenCalledTimes(1);
    const [jobType, job] = (queueService.add as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(jobType).toBe(OUTBOX_RETRY_JOB);
    expect(job).toMatchObject({ eventName: 'reg.durable-retry', payload: { value: 11 } });
    expect(deadLetterRepository.insert).toHaveBeenCalledTimes(1);
    // The durable row is written on the business transaction's own connection,
    // so it survives a commit and disappears with a rollback.
    expect(deadLetterRepository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ messageType: 'event-bus.outbox-retry' }), conn,
    );
    expect(queueService.addToQueue).not.toHaveBeenCalled();
  });

  it('rolled-back transaction binds the retry row to the rolled-back connection and never enqueues', async () => {
    const order: string[] = [];
    const conn = fakeConnection(order);
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('outbox down'));

    await expect(runProvidedTransaction(conn, async () => {
      await expect(eventBusV2.emit('reg.retry-rollback', { value: 12 })).rejects.toThrow('outbox down');
      throw new Error('business failed');
    })).rejects.toThrow('business failed');
    await settleMicrotasks();

    expect(order).toEqual(['begin', 'rollback']);
    expect(queueService.add).not.toHaveBeenCalled();
    // It was inserted on the same connection and the rollback removes it; only
    // the after-commit hook could have created a phantom published_events row.
    expect(deadLetterRepository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ messageType: 'event-bus.outbox-retry' }), conn,
    );
  });

  it('Redis enqueue failure still leaves the DB-backed retry row', async () => {
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('outbox down'));
    (queueService.add as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('redis down'));

    void eventBusV2.emit('reg.retry-redis-down', { value: 13 });
    await settleMicrotasks();

    expect(queueService.add).toHaveBeenCalledTimes(1);
    expect(deadLetterRepository.insert).toHaveBeenCalledTimes(1);
    expect(deadLetterRepository.insert).toHaveBeenCalledWith(expect.objectContaining({
      messageId: expect.any(String),
      messageType: 'event-bus.outbox-retry',
      messageCategory: 'event',
    }), undefined);
  });

  it('retry handler restores the outbox row and resolves the DLQ entry', async () => {
    await handleOutboxRetry({
      eventId: 'retry-success',
      eventName: 'reg.retry-handler',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      correlationId: '',
      causationId: '',
      actorId: null,
      aggregateType: 'test',
      aggregateId: '1',
      aggregateVersion: 1,
      payload: { value: 14 },
      metadata: {},
      deadLetterId: 77,
    });

    expect(publishedEventsRepository.insertOnce).toHaveBeenCalledTimes(1);
    expect(deadLetterRepository.markResolved).toHaveBeenCalledWith(77, 'resolved');
    expect(deadLetterRepository.incrementRetry).not.toHaveBeenCalled();
  });

  it('duplicate retry resolves the DLQ entry without a second side effect', async () => {
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>).mockResolvedValue(false);

    await handleOutboxRetry({
      eventId: 'retry-duplicate',
      eventName: 'reg.retry-duplicate',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      correlationId: '',
      causationId: '',
      actorId: null,
      aggregateType: 'test',
      aggregateId: '1',
      aggregateVersion: 1,
      payload: { value: 15 },
      metadata: {},
      deadLetterId: 78,
    });

    expect(publishedEventsRepository.insertOnce).toHaveBeenCalledTimes(1);
    expect(deadLetterRepository.markResolved).toHaveBeenCalledWith(78, 'resolved');
  });

  it('retry failure increments the DLQ retry counter and rethrows', async () => {
    (publishedEventsRepository.insertOnce as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('still down'));

    await expect(handleOutboxRetry({
      eventId: 'retry-failure',
      eventName: 'reg.retry-failure',
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      correlationId: '',
      causationId: '',
      actorId: null,
      aggregateType: 'test',
      aggregateId: '1',
      aggregateVersion: 1,
      payload: { value: 16 },
      metadata: {},
      deadLetterId: 79,
    })).rejects.toThrow('still down');

    expect(deadLetterRepository.incrementRetry).toHaveBeenCalledWith(79);
    expect(deadLetterRepository.markResolved).not.toHaveBeenCalled();
  });

  it('DLQ sweeper retries due outbox rows after a Redis outage', async () => {
    (deadLetterRepository.findRetryableByType as ReturnType<typeof vi.fn>).mockResolvedValue([{
      id: 88,
      payload: {
        eventId: 'retry-swept',
        eventName: 'reg.retry-sweep',
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        correlationId: '',
        causationId: '',
        actorId: null,
        aggregateType: 'test',
        aggregateId: '1',
        aggregateVersion: 1,
        payload: { value: 17 },
        metadata: {},
      },
    }]);

    await handleOutboxRetryDlqSweep();

    expect(deadLetterRepository.findRetryableByType).toHaveBeenCalledWith('event-bus.outbox-retry', 100);
    expect(publishedEventsRepository.insertOnce).toHaveBeenCalledTimes(1);
    expect(deadLetterRepository.markResolved).toHaveBeenCalledWith(88, 'resolved');
  });
});
