import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R2-F3 — Academy player payment duplicate-intention regression.
 *
 * The Academy service passes `referenceType='academy'`, `referenceId=enrollmentId`
 * and a client-supplied (or deterministic fallback) idempotency key to the shared
 * payment service. The B38-R2-F2 reference guard therefore keys on the enrollment,
 * not on the key: two different client keys cannot create a second intention
 * while any blocking payment exists for the same enrollment.
 *
 * These tests use the REAL PlayerAcademyPaymentService, the REAL PaymentService
 * and the REAL payment repository against an in-memory MySQL stand-in (no DB,
 * no Redis, no Paymob). Only the Academy repositories/economics and the gateway
 * are mocked.
 */

const h = vi.hoisted(() => {
  const state = {
    rows: [] as any[],
    nextId: 5000,
    locks: new Map<string, true>(),
    calls: [] as { sql: string; params?: any[] }[],
    forceLockTimeout: false,
  };

  const normalize = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  function isBlocking(row: any): boolean {
    const status = String(row.payment_status || '');
    if (status === 'failed') return !!String(row.gateway_reference || '').trim();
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

    if (upper.startsWith('SELECT * FROM PAYMENT_TRANSACTIONS WHERE ID = ?')) {
      const [id] = params;
      const row = state.rows.find((r) => r.id === Number(id));
      return [row ? [row] : [], []];
    }

    return [[], []];
  }

  const makeConnection = () => ({
    execute,
    query: execute,
    release: () => {},
    destroy: () => {},
  });

  return { state, execute, makeConnection };
});

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  emit: vi.fn(),
}));

// ── Shared payment-service infrastructure (real repository, fake MySQL) ──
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
vi.mock('../../payment/commands/process-payment.command.js', () => ({ processPaymentHandler: {} }));
vi.mock('../../../shared/services/gateway/gateway-factory.js', () => ({
  paymentGateway: {
    provider: 'paymob',
    charge: mocks.gatewayCharge,
    getTransactionStatus: vi.fn(),
  },
}));
vi.mock('../../payment/infrastructure/repositories/payment-status.repository.js', () => ({
  paymentStatusRepository: {
    markOutcome: vi.fn(),
    findOutcomeProjection: vi.fn(),
    expireConfirmed: vi.fn(),
  },
}));

// ── Academy-specific dependencies (mocked) ──
const enrollRepo = vi.hoisted(() => ({ getById: vi.fn() }));
vi.mock('../infrastructure/repositories/enrollment.repository.js', () => ({ enrollmentRepository: enrollRepo }));
const progRepo = vi.hoisted(() => ({ getById: vi.fn() }));
vi.mock('../infrastructure/repositories/program.repository.js', () => ({ programRepository: progRepo }));
const payRepo = vi.hoisted(() => ({
  getSnapshotByEnrollment: vi.fn(),
  hasPendingPaymentTransaction: vi.fn(),
}));
vi.mock('../infrastructure/repositories/academy-payment.repository.js', () => ({ academyPaymentRepository: payRepo }));
const academyPaySvc = vi.hoisted(() => ({ resolveEconomics: vi.fn() }));
vi.mock('../application/academy-payment.service.js', () => ({ academyPaymentService: academyPaySvc }));
const groupRepo = vi.hoisted(() => ({ getById: vi.fn() }));
vi.mock('../infrastructure/repositories/group.repository.js', () => ({ groupRepository: groupRepo }));

import { playerAcademyPaymentService } from '../application/player-academy-payment.service.js';
import { ConflictError } from '../../../shared/errors/app-error.js';

const PLAYER = 200;
const ENROLLMENT = 11;

function makeEnrollment(overrides: Record<string, any> = {}) {
  return {
    id: ENROLLMENT,
    player_id: PLAYER,
    program_id: 1,
    group_id: 2,
    status: 'confirmed',
    payment_confirmed_at: null,
    ...overrides,
  };
}

function makeProgram(overrides: Record<string, any> = {}) {
  return {
    id: 1,
    name: 'Tennis Pro',
    price: 200,
    currency: 'EGP',
    price_type: 'FIXED',
    status: 'open',
    lifecycle_state: 'confirmed',
    ...overrides,
  };
}

function seedPayment(overrides: Record<string, any> = {}) {
  const id = h.state.nextId++;
  const row = {
    id,
    user_id: PLAYER,
    booking_id: null,
    order_id: null,
    reference_id: ENROLLMENT,
    idempotency_key: `seed-key-${id}`,
    reference_type: 'academy',
    payment_method: 'card',
    gateway_provider: 'paymob',
    amount: '200.00',
    currency: 'EGP',
    payment_status: 'processing',
    gateway_reference: 'gref-open',
    gateway_response: null,
    trace_id: `trace-${id}`,
    aggregate_version: 1,
    ...overrides,
  };
  h.state.rows.push(row);
  return row;
}

const academyRows = () =>
  h.state.rows.filter((row) => row.reference_type === 'academy');

const emitted = () => mocks.emit.mock.calls.map((call) => call[0]);

let gatewayCounter = 0;

beforeEach(() => {
  h.state.rows.length = 0;
  h.state.calls.length = 0;
  h.state.locks.clear();
  h.state.nextId = 5000;
  h.state.forceLockTimeout = false;
  gatewayCounter = 0;
  vi.clearAllMocks();

  enrollRepo.getById.mockResolvedValue(makeEnrollment());
  progRepo.getById.mockResolvedValue(makeProgram());
  payRepo.getSnapshotByEnrollment.mockResolvedValue(null);
  payRepo.hasPendingPaymentTransaction.mockResolvedValue(false);
  academyPaySvc.resolveEconomics.mockResolvedValue({ gross_amount: 200, currency: 'EGP' });
  groupRepo.getById.mockResolvedValue({ id: 2, name: 'G8 Group' });

  mocks.gatewayCharge.mockImplementation(async () => {
    gatewayCounter += 1;
    return {
      success: true,
      gatewayReference: `gref-academy-${gatewayCounter}`,
      status: 'pending' as const,
      clientSecret: `cs-academy-${gatewayCounter}`,
      intentionId: `intent-academy-${gatewayCounter}`,
      rawResponse: { id: `gref-academy-${gatewayCounter}` },
    };
  });
});

describe('B38-R2-F3 — academy duplicate-intention guard', () => {
  it('same enrollment + different client keys: first accepted, second rejected, one gateway call', async () => {
    const first = await playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_1001');
    expect(first.status).toBe('pending');
    expect(first.clientSecret).toBe('cs-academy-1');

    await expect(
      playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_1002'),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(academyRows()).toHaveLength(1);
    expect(emitted()).not.toContain('payment:succeeded');
    expect(emitted()).not.toContain('payment:completed');
  });

  it('concurrent attempts with different client keys: exactly one intention and one gateway call', async () => {
    const settled = await Promise.allSettled([
      playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_2001'),
      playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_2002'),
    ]);

    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(settled.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((settled.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)
      .toBeInstanceOf(ConflictError);

    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(academyRows()).toHaveLength(1);
  });

  it('an existing pending academy payment blocks a new client key (no second gateway call)', async () => {
    seedPayment({ payment_status: 'processing', gateway_reference: 'gref-academy-open', idempotency_key: 'old-key' });

    await expect(
      playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_3001'),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(academyRows()).toHaveLength(1);
    expect(emitted()).not.toContain('payment:succeeded');
  });

  it('an already-paid enrollment returns already_paid without contacting the gateway', async () => {
    enrollRepo.getById.mockResolvedValue(makeEnrollment({ payment_confirmed_at: '2026-01-01 10:00:00' }));

    const result = await playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_4001');

    expect(result.status).toBe('already_paid');
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(academyRows()).toHaveLength(0);
  });

  it('a paid payment row without enrollment confirmation still blocks a new intention', async () => {
    seedPayment({ payment_status: 'paid', gateway_reference: 'gref-paid', idempotency_key: 'paid-key' });

    await expect(
      playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_5001'),
    ).rejects.toBeInstanceOf(ConflictError);

    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(academyRows()).toHaveLength(1);
    expect(emitted()).not.toContain('payment:succeeded');
    expect(emitted()).not.toContain('payment:completed');
  });

  it('a definitive failure without a provider reference allows the real retry (new client key)', async () => {
    seedPayment({
      payment_status: 'failed',
      gateway_reference: null,
      idempotency_key: 'academy_pay_11_failed_old',
    });

    const result = await playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card', 'academy_pay_11_retry');

    expect(result.status).toBe('pending');
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(1);
    expect(academyRows()).toHaveLength(2);
    expect(academyRows().some((row) => row.payment_status === 'pending')).toBe(true);
  });

  it('without a client key the deterministic key keeps same-key finality (no second gateway call)', async () => {
    seedPayment({
      payment_status: 'failed',
      gateway_reference: null,
      idempotency_key: `academy_enrollment_${ENROLLMENT}`,
    });

    const result = await playerAcademyPaymentService.charge(PLAYER, ENROLLMENT, 'card');

    expect(result.paymentStatus).toBe('failed');
    expect(result.paymentUrl).toBeUndefined();
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
    expect(academyRows()).toHaveLength(1);
  });

  it('different enrollments remain independent', async () => {
    enrollRepo.getById.mockImplementation(async (id: number) => makeEnrollment({ id }));

    const settled = await Promise.allSettled([
      playerAcademyPaymentService.charge(PLAYER, 11, 'card', 'academy_pay_11_7001'),
      playerAcademyPaymentService.charge(PLAYER, 12, 'card', 'academy_pay_12_7002'),
    ]);

    expect(settled.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(mocks.gatewayCharge).toHaveBeenCalledTimes(2);
    expect(academyRows()).toHaveLength(2);
  });
});
