import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * B39 — durable replay for terminal payment events (mock-only).
 *
 * Contract under test:
 *  - one stable durable subscriber id/queue for the four terminal event names;
 *  - every registration uses the existing subscribe() + replay mechanism;
 *  - a dispatch failure is propagated (the durable worker must retry);
 *  - payment:succeeded / payment:refunded keep their accounting-replay path;
 *  - the subscriber is registered before the outbox poller starts.
 *
 * No database, Redis, provider or network: eventBusV2 and the subscriber worker
 * factory are mocked.
 */

const mocks = vi.hoisted(() => ({
  subscribe: vi.fn(),
  getInMemoryHandlers: vi.fn(),
  createSubscriberWorker: vi.fn(() => ({ id: 'worker-terminal-replay' })),
}));

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: {
    subscribe: mocks.subscribe,
    getInMemoryHandlers: mocks.getInMemoryHandlers,
  },
}));

vi.mock('../../../shared/event-bus/subscriber.worker.js', () => ({
  createSubscriberWorker: mocks.createSubscriberWorker,
}));

const TERMINAL_EVENTS = [
  'payment:failed-event',
  'payment:cancelled-event',
  'payment:expired-event',
  'payment:completed',
];

const envelope = (eventName: string, payload: Record<string, unknown> = { paymentId: 42 }) =>
  ({
    eventId: `evt-${eventName}`,
    eventName,
    schemaVersion: 1,
    occurredAt: '2026-12-11T00:00:00.000Z',
    publishedAt: '2026-12-11T00:00:01.000Z',
    correlationId: 'corr-1',
    causationId: 'cause-1',
    actorId: null,
    aggregateType: 'payment',
    aggregateId: '42',
    aggregateVersion: 1,
    payload,
    metadata: {},
  }) as any;

async function loadModule() {
  return import('../application/payment-terminal-replay.listener.js');
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createSubscriberWorker.mockImplementation(() => ({ id: 'worker-terminal-replay' }));
});

describe('B39 terminal payment durable replay — registration', () => {
  it('registers one stable durable subscriber id/queue for every terminal event', async () => {
    const mod = await loadModule();
    mod.resetPaymentTerminalReplayRegistrationForTests();

    mod.registerPaymentTerminalReplaySubscribers();

    expect(mocks.subscribe).toHaveBeenCalledTimes(TERMINAL_EVENTS.length);
    const registrations = mocks.subscribe.mock.calls.map((call) => call[0]);

    for (const registration of registrations) {
      expect(registration.subscriberId).toBe('payment-terminal-replay');
      expect(registration.queueName).toBe('payment-terminal-replay');
      expect(registration.subscriberId).toBe(mod.PAYMENT_TERMINAL_REPLAY_SUBSCRIBER_ID);
      expect(registration.queueName).toBe(mod.PAYMENT_TERMINAL_REPLAY_QUEUE);
      expect(typeof registration.handler).toBe('function');
      expect(registration.options).toMatchObject({
        deliveryGuarantee: 'at-least-once',
        attempts: 6,
        backoffDelay: 2000,
        concurrency: 2,
        startingCursor: 'latest',
      });
    }
  });

  it('covers exactly the four terminal event names', async () => {
    const mod = await loadModule();
    mod.resetPaymentTerminalReplayRegistrationForTests();

    mod.registerPaymentTerminalReplaySubscribers();

    const registered = mocks.subscribe.mock.calls.map((call) => call[0].eventName).sort();
    expect(registered).toEqual([...TERMINAL_EVENTS].sort());
    expect(mod.PAYMENT_TERMINAL_REPLAY_EVENTS).toEqual(TERMINAL_EVENTS);
    expect(registered).not.toContain('payment:succeeded');
    expect(registered).not.toContain('payment:refunded');
  });

  it('is idempotent: a second registration adds nothing', async () => {
    const mod = await loadModule();
    mod.resetPaymentTerminalReplayRegistrationForTests();

    mod.registerPaymentTerminalReplaySubscribers();
    mod.registerPaymentTerminalReplaySubscribers();

    expect(mocks.subscribe).toHaveBeenCalledTimes(TERMINAL_EVENTS.length);
  });

  it('creates its worker with the same subscriber id and queue name', async () => {
    const mod = await loadModule();

    const workers = await mod.createPaymentTerminalReplayWorkers();

    expect(workers).toHaveLength(1);
    expect(mocks.createSubscriberWorker).toHaveBeenCalledTimes(1);
    const config = mocks.createSubscriberWorker.mock.calls[0][0] as any;
    expect(config.subscriberId).toBe('payment-terminal-replay');
    expect(config.queueName).toBe('payment-terminal-replay');
    expect(config.attempts).toBe(6);
    expect(config.backoffDelay).toBe(2000);
    expect(typeof config.handler).toBe('function');
  });
});

describe('B39 terminal payment durable replay — dispatch semantics', () => {
  it('re-invokes every in-memory handler registered for the event name', async () => {
    const failedHandler = vi.fn(async () => undefined);
    const bookingHandler = vi.fn(() => undefined);
    mocks.getInMemoryHandlers.mockReturnValue([failedHandler, bookingHandler]);

    const mod = await loadModule();
    mod.resetPaymentTerminalReplayRegistrationForTests();
    mod.registerPaymentTerminalReplaySubscribers();

    const registration = mocks.subscribe.mock.calls.find(
      (call) => call[0].eventName === 'payment:failed-event',
    )![0];

    await expect(registration.handler(envelope('payment:failed-event'))).resolves.toBeUndefined();

    expect(mocks.getInMemoryHandlers).toHaveBeenCalledWith('payment:failed-event');
    expect(failedHandler).toHaveBeenCalledWith({ paymentId: 42 });
    expect(bookingHandler).toHaveBeenCalledWith({ paymentId: 42 });
  });

  it('propagates an asynchronous handler failure so the worker retries', async () => {
    mocks.getInMemoryHandlers.mockReturnValue([
      vi.fn(async () => undefined),
      vi.fn(async () => {
        throw new Error('booking cancel failed');
      }),
    ]);

    const mod = await loadModule();
    mod.resetPaymentTerminalReplayRegistrationForTests();
    mod.registerPaymentTerminalReplaySubscribers();

    const registration = mocks.subscribe.mock.calls.find(
      (call) => call[0].eventName === 'payment:cancelled-event',
    )![0];

    await expect(registration.handler(envelope('payment:cancelled-event'))).rejects.toThrow(
      /booking cancel failed/,
    );
  });

  it('propagates a synchronous handler failure instead of reporting success', async () => {
    mocks.getInMemoryHandlers.mockReturnValue([
      vi.fn(() => {
        throw new Error('sync handler failed');
      }),
    ]);

    const mod = await loadModule();

    await expect(
      mod.replayPaymentTerminalEvent('payment:expired-event', { paymentId: 7 }),
    ).rejects.toThrow(/sync handler failed/);
  });

  it('rejects when no in-memory handler is registered for a terminal event', async () => {
    mocks.getInMemoryHandlers.mockReturnValue([]);

    const mod = await loadModule();

    await expect(
      mod.replayPaymentTerminalEvent('payment:completed', { paymentId: 9 }),
    ).rejects.toThrow(/No in-memory handler is registered for terminal payment event "payment:completed"/);
  });

  it('names the affected event and the subscriber in the failure', async () => {
    mocks.getInMemoryHandlers.mockReturnValue([]);

    const mod = await loadModule();

    await expect(
      mod.replayPaymentTerminalEvent('payment:failed-event', { paymentId: 9 }),
    ).rejects.toThrow(/payment-terminal-replay/);
    await expect(
      mod.replayPaymentTerminalEvent('payment:failed-event', { paymentId: 9 }),
    ).rejects.toThrow(/payment:failed-event/);
  });

  it('rejects for every terminal event name when the handler list is empty', async () => {
    mocks.getInMemoryHandlers.mockReturnValue([]);

    const mod = await loadModule();

    for (const eventName of TERMINAL_EVENTS) {
      await expect(mod.replayPaymentTerminalEvent(eventName, {})).rejects.toThrow(
        new RegExp(`No in-memory handler is registered for terminal payment event "${eventName}"`),
      );
    }
  });

  it('dispatches successfully when at least one handler is registered', async () => {
    const handler = vi.fn(async () => undefined);
    mocks.getInMemoryHandlers.mockReturnValue([handler]);

    const mod = await loadModule();

    await expect(
      mod.replayPaymentTerminalEvent('payment:completed', { paymentId: 11 }),
    ).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledWith({ paymentId: 11 });
  });
});

describe('B39 terminal payment durable replay — preserved guarantees', () => {
  it('keeps payment:succeeded and payment:refunded on the existing accounting replay subscriber', () => {
    const source = readFileSync(
      new URL('../../financial/application/accounting-event.listener.ts', import.meta.url),
      'utf8',
    );
    const block = source.slice(
      source.indexOf('const ACCOUNTING_REPLAY_EVENTS = ['),
      source.indexOf("] as const;", source.indexOf('const ACCOUNTING_REPLAY_EVENTS = [')),
    );
    expect(block).toContain("'payment:succeeded'");
    expect(block).toContain("'payment:refunded'");
    expect(block).toContain("'payment:allocation-refunded'");

    // The new subscriber must not touch that list, import that module, or claim
    // the success/refund events for itself.
    const own = readFileSync(
      new URL('../application/payment-terminal-replay.listener.ts', import.meta.url),
      'utf8',
    );
    const ownBlock = own.slice(
      own.indexOf('export const PAYMENT_TERMINAL_REPLAY_EVENTS = ['),
      own.indexOf('] as const;', own.indexOf('export const PAYMENT_TERMINAL_REPLAY_EVENTS = [')),
    );
    expect(ownBlock).not.toContain("'payment:succeeded'");
    expect(ownBlock).not.toContain("'payment:refunded'");
    expect(own).not.toMatch(/from '[^']*accounting-event\.listener/);
    expect(own).not.toMatch(/registerAccountingReplaySubscribers/);
  });

  it('does not ask for a full historical backfill (initial cursor is latest, not 0)', async () => {
    const mod = await loadModule();
    expect(mod.PAYMENT_TERMINAL_REPLAY_STARTING_CURSOR).toBe('latest');
  });

  it('registers the subscriber before the outbox poller starts', () => {
    const source = readFileSync(new URL('../../../normal-server.ts', import.meta.url), 'utf8');
    const registerAt = source.indexOf('registerPaymentTerminalReplaySubscribers()');
    const workerAt = source.indexOf('createPaymentTerminalReplayWorkers()');
    const pollerAt = source.indexOf('new OutboxPoller(');
    const startAt = source.indexOf('outboxPoller.start()');

    expect(registerAt).toBeGreaterThan(-1);
    expect(workerAt).toBeGreaterThan(registerAt);
    expect(pollerAt).toBeGreaterThan(workerAt);
    expect(startAt).toBeGreaterThan(pollerAt);
  });
});
