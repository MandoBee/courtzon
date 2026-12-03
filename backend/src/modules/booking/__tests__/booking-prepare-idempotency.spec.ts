import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-F1-05 — booking prepare cross-key protection.
 *
 * The invariant: ONE unresolved payment attempt for one booking operation must
 * never produce a second payable gateway intention, even when the client uses a
 * different idempotency key, the Redis marker expired, or the 10-minute slot
 * lock expired.
 *
 * The durable identity is the slot selection hash persisted on
 * `payment_transactions.reference_id`; the guard + reservation run in one
 * transaction serialized by the resource row lock.
 *
 * MOCKED unit tests. They prove the service decision/ordering logic and a
 * MOCKED serialization; they do NOT prove InnoDB row-lock behaviour.
 */

const h = vi.hoisted(() => {
  const store = new Map<string, string>();
  const attempts: any[] = [];
  let nextId = 500;
  return {
    store,
    attempts,
    nextId: () => nextId++,
    redis: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => { store.set(key, value); return 'OK'; }),
      del: vi.fn(async (key: string) => { store.delete(key); return 1; }),
      eval: vi.fn(),
    },
    acquireAllForPrepare: vi.fn(),
    releaseAll: vi.fn(),
    execute: vi.fn(),
    checkSlotAvailability: vi.fn(),
    findResource: vi.fn(),
    priceCalculate: vi.fn(),
    commissionCalculate: vi.fn(),
    reserveGatewayOperation: vi.fn(),
    executeReservedGatewayOperation: vi.fn(),
    findPaymentById: vi.fn(),
    findAttempts: vi.fn(),
    withTransaction: vi.fn(),
    expirePayment: vi.fn(),
    cancelCommand: vi.fn(),
  };
});

vi.mock('../../../infrastructure/redis/redis.client.js', () => ({
  getRedisClient: () => h.redis,
}));

vi.mock('../infrastructure/redis/redis-lock.js', () => ({
  createLockOwner: (scope: string) => `${scope}:test-token`,
  redisLock: {
    acquire: vi.fn(),
    release: vi.fn(),
    acquireCoach: vi.fn(),
    releaseCoach: vi.fn(),
    acquireForPrepare: vi.fn(),
    acquireAllForPrepare: h.acquireAllForPrepare,
    acquireAll: vi.fn(),
    releaseAll: h.releaseAll,
  },
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: h.execute,
    query: h.execute,
    getConnection: vi.fn(),
  }),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

vi.mock('../../../database/database.transaction.js', () => ({
  withTransaction: h.withTransaction,
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn(),
  }),
}));

vi.mock('../../rbac/infrastructure/repositories/rbac.repository.js', () => ({
  rbacRepository: {
    getUserRoles: async () => [{ role_slug: 'super_admin' }],
    getUserPermissionKeys: async () => [],
  },
}));

vi.mock('../../../shared/middleware/org-access.js', () => ({
  canAccessBranch: vi.fn(async () => true),
  isPlatformAdmin: vi.fn(async () => false),
  hasGlobalPermission: vi.fn(async () => false),
}));

vi.mock('../../organisations/infrastructure/repositories/resource.repository.js', () => ({
  resourceRepository: { findById: h.findResource },
}));

vi.mock('../infrastructure/repositories/booking.repository.js', () => ({
  bookingRepository: {
    checkSlotAvailability: h.checkSlotAvailability,
    findById: vi.fn(),
    persistTransition: vi.fn(),
  },
}));

vi.mock('../infrastructure/repositories/booking-series.repository.js', () => ({
  bookingSeriesRepository: {},
  weekdayNumbersToSet: vi.fn(() => new Set()),
  weekdaySetToNumbers: vi.fn(() => []),
}));

vi.mock('../../financial/application/commission.service.js', () => ({
  commissionService: { calculate: h.commissionCalculate },
}));

vi.mock('../../financial/application/tax-resolution.service.js', () => ({
  taxResolution: {
    resolveOrgTaxRate: async () => ({ rate: 0 }),
    calculateTax: () => ({ taxRate: 0, taxRateId: null, taxAmount: 0, treatment: 'taxable' }),
  },
}));

vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../financial/infrastructure/transaction.repository.js', () => ({ transactionRepository: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));

vi.mock('../domain/pricing-engine.js', () => ({
  pricingEngine: { calculatePrice: h.priceCalculate },
  PricingEngine: class {},
}));

vi.mock('../../payment/application/payment.service.js', () => ({
  paymentService: {
    reserveGatewayOperation: h.reserveGatewayOperation,
    executeReservedGatewayOperation: h.executeReservedGatewayOperation,
  },
}));

vi.mock('../../payment/infrastructure/repositories/payment.repository.js', () => ({
  paymentRepository: {
    findById: h.findPaymentById,
    findPrepareAttemptsByOperation: h.findAttempts,
    expirePayment: h.expirePayment,
  },
}));

vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: h.cancelCommand },
}));

import { bookingService } from '../application/booking.service.js';

const PAYLOAD = {
  branchId: 6,
  resourceId: 5,
  bookingDate: '2031-04-12',
  startTime: '10:00',
  endTime: '11:00',
  paymentMethod: 'card' as const,
  bookingType: 'private_match' as const,
  returnUrl: 'https://example.test/bookings',
  idempotencyKey: 'client-key-0001',
};

const INTENTION_OK = {
  success: true,
  paymentId: 701,
  clientSecret: 'cs_prepare',
  intentionId: 'int_701',
};

const fakeConn = {
  execute: vi.fn(async (sql: any) => [
    String(sql).includes('FROM resources') ? [{ id: 5 }] : [],
    [],
  ]),
};

beforeEach(() => {
  vi.clearAllMocks();
  h.store.clear();
  h.attempts.length = 0;
  h.withTransaction.mockImplementation(async (fn: any) => fn(fakeConn));
  h.findAttempts.mockImplementation(async () => h.attempts.slice());
  h.reserveGatewayOperation.mockImplementation(async (_userId: any, input: any) => {
    const id = h.nextId();
    h.attempts.push({
      id,
      payment_status: 'created',
      gateway_reference: null,
      idempotency_key: input.idempotencyKey,
      reference_id: input.referenceId,
    });
    return { created: true, paymentId: id, traceId: 'trace-1' };
  });
  h.executeReservedGatewayOperation.mockImplementation(async (_u: any, _i: any, _m: any, reserved: any) => ({
    ...INTENTION_OK,
    paymentId: reserved?.paymentId ?? 701,
  }));
  h.findPaymentById.mockResolvedValue({ id: 500, payment_status: 'pending' });
  h.acquireAllForPrepare.mockResolvedValue(true);
  h.releaseAll.mockResolvedValue(undefined);
  h.execute.mockResolvedValue([[
    {
      organisation_id: 6,
      timezone: 'Africa/Cairo',
      opening_time: '08:00',
      closing_time: '22:00',
      full_name: 'Test Player',
      full_phone: '01000000000',
      email: 'test@example.test',
    },
  ]]);
  h.checkSlotAvailability.mockResolvedValue(true);
  h.findResource.mockResolvedValue({
    id: 5, opening_time: '08:00', closing_time: '22:00', slot_duration: 60, sport_id: 1,
  });
  h.priceCalculate.mockResolvedValue({ totalPrice: 100 });
  h.commissionCalculate.mockResolvedValue({ commissionAmount: 0, netAmount: 100, rate: 0 });
  h.expirePayment.mockResolvedValue(true);
});

describe('Booking prepare — reserved initiation and client key', () => {
  it('reserves with a durable slot identity and returns the server prepareId separately', async () => {
    const result = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);

    expect(result.prepareId).toBeTruthy();
    expect(result.prepareId).not.toBe(PAYLOAD.idempotencyKey);
    expect(result.clientSecret).toBe('cs_prepare');
    expect(typeof result.paymentId).toBe('number');

    const [, chargeInput, mode] = h.reserveGatewayOperation.mock.calls[0];
    expect(mode).toBe('intention');
    expect(chargeInput.idempotencyKey).toBe('bp_client-key-0001');
    expect(chargeInput.referenceType).toBe('booking_prepare');
    // B38-F1-05 — durable slot-selection hash, not the client key / prepareId.
    expect(typeof chargeInput.referenceId).toBe('number');
    expect(Number.isSafeInteger(chargeInput.referenceId)).toBe(true);
    expect(chargeInput.referenceId).toBeGreaterThan(0);
    expect(typeof chargeInput.requestFingerprint).toBe('string');

    // The guard + reservation ran inside the serialized transaction.
    expect(h.withTransaction).toHaveBeenCalledTimes(1);
    expect(h.reserveGatewayOperation.mock.calls[0][3]).toBe(fakeConn);
    // Provider invoked only after commit.
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.reserveGatewayOperation.mock.invocationCallOrder[0])
      .toBeLessThan(h.executeReservedGatewayOperation.mock.invocationCallOrder[0]);

    const marker = JSON.parse(String(h.store.get('booking:prepare:key:client-key-0001')));
    expect(marker).toMatchObject({
      prepareId: result.prepareId,
      userId: 42,
      reservationKey: 'bp_client-key-0001',
      state: 'ready',
    });
    expect(marker.paymentId).toBe(result.paymentId);
    expect(typeof marker.startedAt).toBe('string');
  });

  it('the operation identity is identical across a different client key (same slot)', async () => {
    await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    h.attempts.length = 0; // simulate the original row becoming non-blocking
    await bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-0002' } as any, 42);

    const refs = h.reserveGatewayOperation.mock.calls.map((call) => call[1].referenceId);
    expect(refs[0]).toBe(refs[1]);
  });

  it('a same-key/same-payload retry replays the same session without a provider call', async () => {
    const first = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    const retry = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);

    expect(retry.prepareId).toBe(first.prepareId);
    expect(retry.clientSecret).toBe('cs_prepare');
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.acquireAllForPrepare).toHaveBeenCalledTimes(1);
  });

  it('rejects a same-key/different-payload request with 409 and no new provider call', async () => {
    await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, startTime: '12:00', endTime: '13:00' } as any, 42),
    ).rejects.toThrow(/different booking payload/);

    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
  });

  it('a timeout followed by a same-key retry does not start a second charge', async () => {
    h.executeReservedGatewayOperation.mockRejectedValueOnce(new Error('gateway timeout'));
    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42)).rejects.toThrow(/timeout/);

    // The marker survives the uncertain outcome (written before the call).
    expect(h.store.has('booking:prepare:key:client-key-0001')).toBe(true);

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
      .rejects.toThrow(/still being processed/);

    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    // The unknown outcome must never locally expire the reserved row.
    expect(h.expirePayment).not.toHaveBeenCalled();
  });

  it('crash/timeout window: a marker without a session refuses a new intention and stays identifiable', async () => {
    const markerBefore = JSON.stringify({
      prepareId: 'prepare-uuid-1',
      userId: 42,
      reservationKey: 'bp_client-key-0001',
      startedAt: '2026-12-02T09:00:00.000Z',
      state: 'initializing',
    });
    h.store.set('booking:prepare:key:client-key-0001', markerBefore);

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
      .rejects.toThrow(/still being processed/);

    expect(h.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
    expect(h.acquireAllForPrepare).not.toHaveBeenCalled();
    expect(h.store.get('booking:prepare:key:client-key-0001')).toBe(markerBefore);
  });

  it('a PAID payment is never replayed with a payable client secret', async () => {
    await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    h.findPaymentById.mockResolvedValue({ id: 500, payment_status: 'paid' });

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
      .rejects.toThrow(/already completed/);
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
  });

  it.each(['failed', 'cancelled', 'expired', 'refunded'])(
    'a %s payment is not replayed with a payable client secret',
    async (finalStatus) => {
      await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
      h.findPaymentById.mockResolvedValue({ id: 500, payment_status: finalStatus });

      await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
        .rejects.toThrow(/attempt is final/);
      expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
      expect(h.store.has('booking:prepare:key:client-key-0001')).toBe(false);
    },
  );

  it('a pending payment IS replayed with its client secret (valid recovery)', async () => {
    const first = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    h.findPaymentById.mockResolvedValue({ id: 500, payment_status: 'pending' });

    const replay = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);

    expect(replay.prepareId).toBe(first.prepareId);
    expect(replay.clientSecret).toBe('cs_prepare');
    expect(replay.paymentId).toBe(first.paymentId);
  });

  it('a missing payment row is not treated as payable', async () => {
    await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    h.findPaymentById.mockResolvedValue(null);

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
      .rejects.toThrow(/still being processed/);
  });

  it('supports the legacy plain-prepareId marker shape during rollout', async () => {
    const first = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    h.store.set('booking:prepare:key:client-key-0001', first.prepareId);

    const replay = await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);

    expect(replay.prepareId).toBe(first.prepareId);
    expect(replay.clientSecret).toBe('cs_prepare');
  });

  it('does not expire the reserved payment row when the original is merely in progress', async () => {
    h.executeReservedGatewayOperation.mockResolvedValueOnce({
      success: true,
      inProgress: true,
      status: 'created',
      paymentId: 701,
      clientSecret: null,
    });

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42))
      .rejects.toThrow(/still being processed/);
    expect(h.releaseAll).toHaveBeenCalledTimes(1);
    expect(h.expirePayment).not.toHaveBeenCalled();
  });

  it('a genuinely new logical booking uses its own slot identity', async () => {
    await bookingService.prepareGatewayBooking(PAYLOAD as any, 42);
    // The earlier attempt is a DIFFERENT slot, so it is not part of this guard's
    // result set (the mocked read is cleared to model the reference_id filter).
    h.attempts.length = 0;
    await bookingService.prepareGatewayBooking({
      ...PAYLOAD,
      bookingDate: '2031-04-13',
      idempotencyKey: 'client-key-0002',
    } as any, 42);

    const refs = h.reserveGatewayOperation.mock.calls.map((call) => call[1].referenceId);
    expect(refs[0]).not.toBe(refs[1]);
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(2);
  });

  it('legacy keyless prepares still reserve with the server prepareId and the slot identity', async () => {
    const result = await bookingService.prepareGatewayBooking(
      { ...PAYLOAD, idempotencyKey: undefined } as any, 42,
    );

    const [, chargeInput] = h.reserveGatewayOperation.mock.calls[0];
    expect(chargeInput.idempotencyKey).toBe(result.prepareId);
    expect(typeof chargeInput.referenceId).toBe('number');
    expect(h.store.has('booking:prepare:key:')).toBe(false);
  });
});

describe('B38-F1-05 — cross-key unresolved-operation guard', () => {
  // Test A — first attempt unknown/processing, second request uses a DIFFERENT key.
  it('A: a different key cannot create a second intention for an unresolved attempt', async () => {
    h.executeReservedGatewayOperation.mockResolvedValueOnce({
      success: false, unknown: true, status: 'processing', paymentId: 500, errorMessage: 'timeout',
    }).mockResolvedValueOnce(INTENTION_OK);

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42)).rejects.toThrow(/still being processed/);
    // The provider outcome was unknown → the row remains unresolved.
    h.attempts[0].payment_status = 'processing';
    h.attempts[0].gateway_reference = 'gref_500';

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-OTHER' } as any, 42),
    ).rejects.toThrow(/already being processed/);

    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.expirePayment).not.toHaveBeenCalled();
  });

  // Test B — Redis marker/session gone (expired) must not matter.
  it('B: an expired Redis marker does not re-open a different-key attempt', async () => {
    h.attempts.push({ id: 900, payment_status: 'processing', gateway_reference: 'gref_900', idempotency_key: 'bp_old-key' });
    h.store.clear();

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already being processed/);

    expect(h.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  // Test C — the 10-minute Redis slot lock expired.
  it('C: an expired slot lock does not re-open a different-key attempt', async () => {
    h.acquireAllForPrepare.mockResolvedValue(true); // lock grantable (expired/absent)
    h.attempts.push({ id: 901, payment_status: 'created', gateway_reference: null, idempotency_key: 'bp_old-key' });

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already being processed/);

    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  // Test D — concurrent different keys (MOCKED serialization).
  it('D: concurrent different-key requests result in exactly one provider initiation (mocked serialization)', async () => {
    let chain: Promise<unknown> = Promise.resolve();
    h.withTransaction.mockImplementation((fn: any) => {
      const run = chain.then(() => fn(fakeConn));
      chain = run.catch(() => undefined);
      return run;
    });

    const [a, b] = await Promise.allSettled([
      bookingService.prepareGatewayBooking(PAYLOAD as any, 42),
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-0002' } as any, 42),
    ]);

    const fulfilled = [a, b].filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.attempts).toHaveLength(1);
  });

  // Test G — paid blocks.
  it('G: a paid operation receives no new intention', async () => {
    h.attempts.push({ id: 902, payment_status: 'paid', gateway_reference: 'gref_902', idempotency_key: 'bp_old-key' });

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already completed/);

    expect(h.reserveGatewayOperation).not.toHaveBeenCalled();
    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  // Test H — definitive failure policy.
  it('H: a definitive failure without a provider reference allows a fresh attempt', async () => {
    h.attempts.push({ id: 903, payment_status: 'failed', gateway_reference: null, idempotency_key: 'bp_old-key' });

    await bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42);

    expect(h.reserveGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
  });

  it('H: a failed attempt WITH a provider reference stays blocked (ambiguous/legacy)', async () => {
    h.attempts.push({ id: 904, payment_status: 'failed', gateway_reference: 'gref_904', idempotency_key: 'bp_old-key' });

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already being processed/);
    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  it('H: an expired attempt with an uncertain provider outcome stays blocked', async () => {
    h.attempts.push({ id: 905, payment_status: 'expired', gateway_reference: 'gref_905', idempotency_key: 'bp_old-key' });

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already being processed/);
    expect(h.executeReservedGatewayOperation).not.toHaveBeenCalled();
  });

  // Test I — unknown outcome survives marker expiry; nothing is cancelled/expired.
  it('I: an unknown operation remains protected after the marker expires, with no destructive compensation', async () => {
    h.executeReservedGatewayOperation.mockResolvedValueOnce({
      success: false, unknown: true, status: 'processing', paymentId: 500, errorMessage: 'network reset',
    });

    await expect(bookingService.prepareGatewayBooking(PAYLOAD as any, 42)).rejects.toThrow(/still being processed/);
    h.attempts[0].payment_status = 'processing';
    h.attempts[0].gateway_reference = 'gref_500';

    // Marker + session are gone (TTL), and the slot lock would be free.
    h.store.clear();

    await expect(
      bookingService.prepareGatewayBooking({ ...PAYLOAD, idempotencyKey: 'client-key-NEW' } as any, 42),
    ).rejects.toThrow(/already being processed/);

    expect(h.executeReservedGatewayOperation).toHaveBeenCalledTimes(1);
    expect(h.expirePayment).not.toHaveBeenCalled();
    // No booking cancellation/command was attempted by prepare.
    expect(h.cancelCommand).not.toHaveBeenCalled();
  });
});
