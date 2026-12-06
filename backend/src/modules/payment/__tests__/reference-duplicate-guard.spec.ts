import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R2-F2 — reference-scoped duplicate payment guard.
 *
 * The REAL payment repository and the REAL PaymentService are exercised against
 * an in-memory MySQL stand-in (no database, no Redis, no Paymob):
 *   - `GET_LOCK` / `RELEASE_LOCK` implement the same serialisation semantics;
 *   - `reservePayment` runs its real guard SQL + INSERT;
 *   - the gateway is mocked, so gateway call counts and emitted events are exact.
 *
 * This proves the guard is enforced for EVERY gateway entry point (all of them
 * reserve through `paymentRepository.reservePayment`) and that two different
 * keys for one reference cannot both initiate a provider operation.
 */

const h = vi.hoisted(() => {
  const state = {
    rows: [] as any[],
    nextId: 1000,
    locks: new Map<string, true>(),
    calls: [] as { sql: string; params?: any[] }[],
    forceLockTimeout: false,
  };

  const normalize = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  function isBlocking(row: any): boolean {
    const status = String(row.payment_status || '');
    if (status === 'failed') {
      return !!String(row.gateway_reference || '').trim();
    }
    if (status === 'refunded') return false;
    return ['created', 'pending', 'processing', 'paid', 'cancelled', 'expired'].includes(status);
  }

  async function execute(sql: string, params: any[] = []): Promise<any> {
    const text = normalize(sql);
    const upper = text.toUpperCase();
    state.calls.push({ sql: text, params });

    if (upper.startsWith('SELECT GET_LOCK')) {
      const [name] = params;
      if (state.forceLockTimeout) return [[{ acquired: 0 }], []];
      const start = Date.now();
      while (state.locks.has(name)) {
        if (Date.now() - start > 3000) return [[{ acquired: 0 }], []];
        await sleep(1);
      }
      state.locks.set(name, true);
      return [[{ acquired: 1 }], []];
    }

    if (upper.startsWith('SELECT RELEASE_LOCK')) {
      const [name] = params;
      state.locks.delete(name);
      return [[{ released: 1 }], []];
    }

    if (upper.startsWith('SELECT ID, PAYMENT_STATUS, GATEWAY_REFERENCE, IDEMPOTENCY_KEY')) {
      const [referenceType, value] = params;
      const column = / AND BOOKING_ID = \?/.test(upper)
        ? 'booking_id'
        : / AND ORDER_ID = \?/.test(upper)
          ? 'order_id'
          : 'reference_id';
      const rows = state.rows.filter(
        (row) => row.reference_type === referenceType
          && Number(row[column]) === Number(value)
          && isBlocking(row),
      );
      return [rows.map((row) => ({
        id: row.id,
        payment_status: row.payment_status,
        gateway_reference: row.gateway_reference,
        idempotency_key: row.idempotency_key,
      })), []];
    }

    if (upper.startsWith('INSERT INTO PAYMENT_TRANSACTIONS')) {
      const [
        userId, bookingId, orderId, referenceId, key, referenceType, method,
        provider, amount, currency, response, traceId,
      ] = params;
      if (state.rows.some((row) => row.idempotency_key === key)) {
        const err: any = new Error('duplicate key');
        err.code = 'ER_DUP_ENTRY';
        throw err;
      }
      const row = {
        id: state.nextId++,
        user_id: userId,
        booking_id: bookingId,
        order_id: orderId,
        reference_id: referenceId,
        idempotency_key: key,
        reference_type: referenceType,
        payment_method: method,
        gateway_provider: provider,
        amount: String(amount),
        currency,
        payment_status: 'created',
        gateway_reference: null,
        gateway_response: response ?? null,
        trace_id: traceId,
        aggregate_version: 1,
      };
      state.rows.push(row);
      return [{ insertId: row.id, affectedRows: 1 }, []];
    }

    if (upper.startsWith('SELECT * FROM PAYMENT_TRANSACTIONS WHERE IDEMPOTENCY_KEY')) {
      const [key] = params;
      const row = state.rows.find((r) => r.idempotency_key === key);
      return [row ? [row] : [], []];
    }

    if (upper.startsWith('UPDATE PAYMENT_TRANSACTIONS') && upper.includes('GATEWAY_REFERENCE = ?')) {
      const [gatewayReference, response, status, id] = params;
      const row = state.rows.find((r) => r.id === Number(id));
      if (!row || !['created', 'processing'].includes(row.payment_status)) return [{ affectedRows: 0 }, []];
      row.gateway_reference = gatewayReference;
      row.gateway_response = response;
      row.payment_status = status;
      return [{ affectedRows: 1 }, []];
    }

    if (upper.startsWith('UPDATE PAYMENT_TRANSACTIONS') && upper.includes("PAYMENT_STATUS = 'FAILED'")) {
      const [, id] = params;
      const row = state.rows.find((r) => r.id === Number(id));
      if (!row || !['created', 'processing'].includes(row.payment_status)) return [{ affectedRows: 0 }, []];
      row.payment_status = 'failed';
      return [{ affectedRows: 1 }, []];
    }

    if (upper.startsWith('UPDATE PAYMENT_TRANSACTIONS') && upper.includes("PAYMENT_STATUS = 'PROCESSING'")) {
      const [id] = params;
      const row = state.rows.find((r) => r.id === Number(id));
      if (!row || row.payment_status !== 'created') return [{ affectedRows: 0 }, []];
      row.payment_status = 'processing';
      return [{ affectedRows: 1 }, []];
    }

    if (upper.startsWith('SELECT * FROM PAYMENT_TRANSACTIONS WHERE ID = ?')) {
      const [id] = params;
      const row = state.rows.find((r) => r.id === Number(id));
      return [row ? [row] : [], []];
    }

    return [[], []];
  }

  const makeConnection = () => ({ execute, query: execute, release: () => {} });

  return { state, execute, makeConnection };
});

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: h.execute,
    query: h.execute,
    getConnection: async () => h.makeConnection(),
  }),
  acquireConnection: async () => h.makeConnection(),
  createPool: vi.fn(),
  closePool: vi.fn(),
}));

vi.mock('../../../database/database.transaction.js', () => ({ withTransaction: vi.fn() }));
vi.mock('../../../infrastructure/redis/redis.client.js', () => ({ getRedisClient: vi.fn() }));
vi.mock('../../wallet/application/wallet.service.js', () => ({ walletService: {} }));
vi.mock('../../wallet/infrastructure/repositories/wallet.repository.js', () => ({ walletRepository: {} }));
vi.mock('../../financial/application/transaction.service.js', () => ({ transactionService: {} }));
vi.mock('../../../shared/event-bus/event-bus.v2.js', () => ({
  eventBusV2: { emit: mocks.emit, on: vi.fn() },
}));
vi.mock('../../../shared/command/command-pipeline.js', () => ({
  commandPipeline: { execute: vi.fn() },
}));
vi.mock('../commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: mocks.gatewayCharge,
    getTransactionStatus: vi.fn(),
  },
}));
vi.mock('../infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: vi.fn(),
    findOutcomeProjection: vi.fn(),
    expireConfirmed: vi.fn(),
  },
}));

import { PaymentService } from '../application/payment.service.js';
import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';
import { ConflictError } from '../../../shared/errors/app-error.js';

let gatewayCounter = 0;

function seed(overrides: Record<string, any> = {}) {
  const id = h.state.nextId++;
  const row = {
    id,
    user_id: 1,
    booking_id: null,
    order_id: null,
    reference_id: null,
    idempotency_key: `seed-key-${id}`,
    reference_type: 'order',
    payment_method: 'card',
    gateway_provider: 'paymob',
    amount: '100.00',
    currency: 'EGP',
    payment_status: 'paid',
    gateway_reference: 'gref-seed',
    gateway_response: null,
    trace_id: `trace-${id}`,
    aggregate_version: 1,
    ...overrides,
  };
  h.state.rows.push(row);
  return row;
}

const card = (overrides: Record<string, any> = {}) => ({
  referenceType: 'order',
  referenceId: 42,
  amount: 100,
  currency: 'EGP',
  paymentMethod: 'card',
  idempotencyKey: 'key-1',
  ...overrides,
});

const emitted = () => mocks.emit.mock.calls.map((call) => call[0]);

beforeEach(() => {
  h.state.rows.length = 0;
  h.state.calls.length = 0;
  h.state.locks.clear();
  h.state.nextId = 1000;
  h.state.forceLockTimeout = false;
  gatewayCounter = 0;
  vi.clearAllMocks();
  mocks.gatewayCharge.mockImplementation(async () => {
    gatewayCounter += 1;
    return {
      success: true,
      gatewayReference: `gref-${gatewayCounter}`,
      status: 'pending' as const,
      clientSecret: `cs-${gatewayCounter}`,
      intentionId: `intent-${gatewayCounter}`,
      rawResponse: { id: `gref-${gatewayCounter}` },
    };
  });
});

describe('B38-R2-F2 — reference-scoped duplicate guard', () => {
  it('A: concurrent different keys for one reference create ONE intention and ONE gateway call', async () => {
    const svc = new PaymentService();

    const settled = await Promise.allSettled([
      svc.charge(1, card({ idempotencyKey: 'key-a' })),
      svc.charge(1, card({ idempotencyKey: 'key-b' })),
    ]);

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(h.state.rows.filter((row) => row.reference_type === 'order' && Number(row.order_id) === 42))
      .toHaveLength(1);
  });

  it('B: an already-paid reference rejects a new key before reservation and before the gateway', async () => {
    seed({ order_id: 42, payment_status: 'paid', idempotency_key: 'old-paid-key' });
    const svc = new PaymentService();

    await expect(svc.charge(1, card({ idempotencyKey: 'fresh-key' })))
      .rejects.toBeInstanceOf(ConflictError);

    expect(h.state.rows).toHaveLength(1);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(emitted()).not.toContain('payment:succeeded');
    expect(emitted()).not.toContain('payment:completed');
  });

  it('C: existing created/pending/processing references reject a new key', async () => {
    const svc = new PaymentService();

    for (const status of ['created', 'pending', 'processing']) {
      h.state.rows.length = 0;
      seed({
        order_id: 42,
        payment_status: status,
        gateway_reference: status === 'created' ? null : 'gref-open',
        idempotency_key: `old-${status}`,
      });

      await expect(svc.charge(1, card({ idempotencyKey: `new-${status}` })))
        .rejects.toBeInstanceOf(ConflictError);
    }

    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('D: an unknown gateway outcome (processing + provider ref) rejects a new key', async () => {
    seed({
      order_id: 42,
      payment_status: 'processing',
      gateway_reference: 'gref-unknown',
      idempotency_key: 'unknown-key',
    });

    await expect(new PaymentService().charge(1, card({ idempotencyKey: 'another-key' })))
      .rejects.toBeInstanceOf(ConflictError);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('E: a definitively failed payment without a provider reference allows a legitimate retry', async () => {
    seed({
      order_id: 42,
      payment_status: 'failed',
      gateway_reference: null,
      idempotency_key: 'failed-key',
    });

    const result: any = await new PaymentService().charge(1, card({ idempotencyKey: 'retry-key' }));

    expect(result.success).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(h.state.rows.filter((row) => Number(row.order_id) === 42)).toHaveLength(2);
  });

  it('F: a failed payment WITH a provider reference is ambiguous and still blocks', async () => {
    seed({
      order_id: 42,
      payment_status: 'failed',
      gateway_reference: 'gref-ambiguous',
      idempotency_key: 'legacy-failed-key',
    });

    await expect(new PaymentService().charge(1, card({ idempotencyKey: 'new-key' })))
      .rejects.toBeInstanceOf(ConflictError);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('G: different references remain independent (both initiate)', async () => {
    const svc = new PaymentService();

    const [a, b] = await Promise.all([
      svc.charge(1, card({ referenceId: 42, idempotencyKey: 'ref-42' })),
      svc.charge(1, card({ referenceId: 43, idempotencyKey: 'ref-43' })),
    ]);

    expect((a as any).success).toBe(true);
    expect((b as any).success).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(2);
    expect(h.state.rows).toHaveLength(2);
  });

  it('H: same-key retry keeps its exact existing in-progress behaviour', async () => {
    const svc = new PaymentService();

    const first: any = await svc.charge(1, card({ idempotencyKey: 'stable-key' }));
    const second: any = await svc.charge(1, card({ idempotencyKey: 'stable-key' }));

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    expect(second.inProgress).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(h.state.rows).toHaveLength(1);
  });

  it('I: booking uses booking_id and order uses order_id for the guard', async () => {
    const svc = new PaymentService();

    await svc.charge(1, card({ referenceType: 'booking', referenceId: 77, idempotencyKey: 'booking-key' }));
    const bookingGuard = h.state.calls.find((c) => c.sql.startsWith('SELECT id, payment_status'));
    expect(bookingGuard?.sql).toContain('AND booking_id = ?');
    expect(bookingGuard?.params).toEqual(['booking', 77]);

    h.state.rows.length = 0;
    h.state.calls.length = 0;

    await svc.charge(1, card({ referenceType: 'order', referenceId: 88, idempotencyKey: 'order-key' }));
    const orderGuard = h.state.calls.find((c) => c.sql.startsWith('SELECT id, payment_status'));
    expect(orderGuard?.sql).toContain('AND order_id = ?');
    expect(orderGuard?.params).toEqual(['order', 88]);
  });

  it('M: the academy reference is guarded across different client-supplied keys (B38-R2-F3)', async () => {
    seed({
      reference_type: 'academy',
      reference_id: 55,
      payment_status: 'created',
      gateway_reference: null,
      idempotency_key: 'academy-client-key-1',
    });

    await expect(new PaymentService().charge(1, card({
      referenceType: 'academy',
      referenceId: 55,
      idempotencyKey: 'academy-client-key-2',
    }))).rejects.toBeInstanceOf(ConflictError);

    const guard = h.state.calls.find((c) => c.sql.startsWith('SELECT id, payment_status'));
    expect(guard?.sql).toContain('AND reference_id = ?');
    expect(guard?.params).toEqual(['academy', 55]);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('J: wallet_topup keeps its own rule and never takes the reference lock', async () => {
    seed({
      reference_type: 'wallet_topup',
      reference_id: 7,
      payment_status: 'pending',
      idempotency_key: 'old-wallet-key',
    });

    const result = await paymentRepository.reservePayment({
      userId: 1,
      idempotencyKey: 'new-wallet-key',
      referenceType: 'wallet_topup',
      referenceId: 7,
      paymentMethod: 'card',
      gatewayProvider: 'paymob',
      amount: 250,
      currency: 'EGP',
      traceId: 'wallet-trace',
    }, h.makeConnection());

    expect(result.created).toBe(true);
    expect(h.state.calls.some((c) => c.sql.startsWith('SELECT GET_LOCK'))).toBe(false);
  });

  it('K: lock acquisition failure fails closed (no row, no gateway)', async () => {
    h.state.forceLockTimeout = true;

    await expect(new PaymentService().charge(1, card({ idempotencyKey: 'locked-key' })))
      .rejects.toBeInstanceOf(ConflictError);

    expect(h.state.rows).toHaveLength(0);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('L: guard SQL is a locking read with the documented state rules, in lock order', async () => {
    await new PaymentService().charge(1, card({ idempotencyKey: 'sql-key' }));

    const lockIdx = h.state.calls.findIndex((c) => c.sql.startsWith('SELECT GET_LOCK'));
    const guardIdx = h.state.calls.findIndex((c) => c.sql.startsWith('SELECT id, payment_status'));
    const insertIdx = h.state.calls.findIndex((c) => c.sql.startsWith('INSERT INTO payment_transactions'));
    const releaseIdx = h.state.calls.findIndex((c) => c.sql.startsWith('SELECT RELEASE_LOCK'));

    expect(lockIdx).toBeGreaterThanOrEqual(0);
    expect(guardIdx).toBeGreaterThan(lockIdx);
    expect(insertIdx).toBeGreaterThan(guardIdx);
    expect(releaseIdx).toBeGreaterThan(insertIdx);

    const guardSql = h.state.calls[guardIdx].sql;
    expect(guardSql).toContain('FOR UPDATE');
    expect(guardSql).toContain("payment_status IN ('created', 'pending', 'processing', 'paid', 'cancelled', 'expired')");
    expect(guardSql).toContain("payment_status = 'failed'");
    expect(guardSql).toContain('gateway_reference IS NOT NULL');
    expect(guardSql).toContain('TRIM(gateway_reference)');

    // No success/failure event is emitted for a pending card intention.
    expect(emitted()).not.toContain('payment:succeeded');
    expect(emitted()).not.toContain('payment:completed');
  });
});
