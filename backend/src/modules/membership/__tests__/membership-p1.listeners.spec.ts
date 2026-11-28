import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * UAT C4 regression — the P1 lifecycle listener must not finalise a
 * subscription that the operator cash/card endpoint already finalised.
 * Event bus and service are mocked; no DB, Redis, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  on: vi.fn(),
  finalize: vi.fn(async () => undefined),
}));

vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { on: mocks.on, emit: vi.fn() },
}));
vi.mock('../application/membership-subscription.service.js', () => ({
  membershipSubscriptionService: { finalizePaidSubscription: mocks.finalize },
}));

import { registerMembershipP1Lifecycle } from '../application/membership-p1.listeners.js';

describe('Membership P1 lifecycle listener idempotency', () => {
  let handler: (data: Record<string, unknown>) => Promise<void>;

  // The real listener module registers only once (module-level `registered`
  // guard), so capture the registered callback once for all tests here.
  beforeAll(() => {
    registerMembershipP1Lifecycle();
    expect(mocks.on).toHaveBeenCalledWith('payment:succeeded', expect.any(Function));
    handler = mocks.on.mock.calls[0][1];
  });

  beforeEach(() => vi.clearAllMocks());

  it('skips events flagged as already finalised by the operator endpoint', async () => {
    await handler({
      referenceType: 'membership_subscription',
      referenceId: 468,
      metadata: { paymentMethod: 'cash', currency: 'EGP', lifecycleFinalized: true },
    });
    expect(mocks.finalize).not.toHaveBeenCalled();
  });

  it('still finalises gateway/webhook events without the flag', async () => {
    await handler({
      referenceType: 'membership_subscription',
      referenceId: 469,
      metadata: { paymentMethod: 'card', currency: 'EGP' },
    });
    expect(mocks.finalize).toHaveBeenCalledTimes(1);
    expect(mocks.finalize).toHaveBeenCalledWith(469, 'card');
  });

  it('ignores unrelated reference types', async () => {
    await handler({ referenceType: 'booking', referenceId: 470 });
    expect(mocks.finalize).not.toHaveBeenCalled();
  });
});
