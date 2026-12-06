import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * B38-R2-F2/H1 + H2 — reference-lock lifecycle hardening.
 *
 * Real `paymentRepository` + real `PaymentService`, in-memory MySQL stand-in.
 * Covers:
 *  - RELEASE_LOCK result validation (1 / 0 / NULL / throw);
 *  - owned-connection destruction on failed release, caller-owned preservation;
 *  - primary-error preservation when release also fails;
 *  - bounded connection acquisition failure and GET_LOCK timeout fail closed;
 *  - successful reservation and different-key behaviour unchanged.
 *
 * No DB, Redis or Paymob connection is used.
 */

const h = vi.hoisted(() => {
  const state = {
    rows: [] as any[],
    nextId: 9000,
    calls: [] as { sql: string; params?: any[] }[],
    getLockResult: 1 as number | null,
    releaseResult: 1 as number | null,
    releaseThrows: false,
    releaseFnThrows: false,
    destroyFnThrows: false,
    acquireError: null as Error | null,
    insertError: null as Error | null,
    guardError: null as Error | null,
    connections: [] as any[],
  };

  const normalize = (sql: string) => String(sql).replace(/\s+/g, ' ').trim();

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
      return [[{ acquired: state.getLockResult }], []];
    }

    if (upper.startsWith('SELECT RELEASE_LOCK')) {
      if (state.releaseThrows) throw new Error('release query failed');
      return [[{ released: state.releaseResult }], []];
    }

    if (upper.startsWith('SELECT ID, PAYMENT_STATUS, GATEWAY_REFERENCE, IDEMPOTENCY_KEY')) {
      if (state.guardError) throw state.guardError;
      const [referenceType, value] = params;
      const rows = state.rows.filter(
        (row) => row.reference_type === referenceType
          && Number(row.reference_id) === Number(value)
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
      if (state.insertError) throw state.insertError;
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

  function makeConnection(id: number) {
    const conn: any = {
      id,
      execute,
      query: execute,
      released: 0,
      destroyed: 0,
    };
    conn.release = () => {
      conn.released += 1;
      if (state.releaseFnThrows) throw new Error('release cleanup failed');
    };
    conn.destroy = () => {
      conn.destroyed += 1;
      if (state.destroyFnThrows) throw new Error('destroy cleanup failed');
    };
    state.connections.push(conn);
    return conn;
  }

  async function acquire() {
    if (state.acquireError) throw state.acquireError;
    return makeConnection(state.connections.length + 1);
  }

  return { state, execute, makeConnection, acquire };
});

const mocks = vi.hoisted(() => ({
  gatewayCharge: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({
    execute: h.execute,
    query: h.execute,
    getConnection: async () => h.makeConnection(h.state.connections.length + 1),
  }),
  acquireConnection: async () => h.acquire(),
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

import { paymentRepository } from '../infrastructure/repositories/payment.repository.js';
import { PaymentService } from '../application/payment.service.js';
import { ConflictError } from '../../../shared/errors/app-error.js';

const reserveData = (overrides: Record<string, any> = {}) => ({
  userId: 1,
  idempotencyKey: 'lock-key-1',
  referenceType: 'academy',
  referenceId: 11,
  paymentMethod: 'card',
  gatewayProvider: 'paymob',
  amount: 200,
  currency: 'EGP',
  traceId: 'trace-lock-1',
  ...overrides,
});

const chargeInput = (overrides: Record<string, any> = {}) => ({
  referenceType: 'academy',
  referenceId: 11,
  amount: 200,
  currency: 'EGP',
  paymentMethod: 'card',
  idempotencyKey: 'service-key-1',
  ...overrides,
});

const lastConnection = () => h.state.connections[h.state.connections.length - 1];

beforeEach(() => {
  h.state.rows.length = 0;
  h.state.calls.length = 0;
  h.state.connections.length = 0;
  h.state.nextId = 9000;
  h.state.getLockResult = 1;
  h.state.releaseResult = 1;
  h.state.releaseThrows = false;
  h.state.releaseFnThrows = false;
  h.state.destroyFnThrows = false;
  h.state.acquireError = null;
  h.state.insertError = null;
  h.state.guardError = null;
  vi.clearAllMocks();
  mocks.gatewayCharge.mockResolvedValue({
    success: true,
    gatewayReference: 'gref-lifecycle',
    status: 'pending',
    clientSecret: 'cs-lifecycle',
    intentionId: 'intent-lifecycle',
    rawResponse: { id: 'gref-lifecycle' },
  });
});

describe('B38-R2-F2/H1 — RELEASE_LOCK result validation', () => {
  it('treats result 1 as a successful release and returns the connection to the pool', async () => {
    const result = await paymentRepository.reservePayment(reserveData());
    const conn = lastConnection();

    expect(result.created).toBe(true);
    expect(conn.released).toBe(1);
    expect(conn.destroyed).toBe(0);
  });

  it.each([
    ['0', 0],
    ['NULL', null],
  ])('treats result %s as a failed release and destroys the owned connection', async (_label, value) => {
    h.state.releaseResult = value as any;

    const result = await paymentRepository.reservePayment(reserveData());
    const conn = lastConnection();

    expect(result.created).toBe(true);
    expect(conn.destroyed).toBe(1);
    expect(conn.released).toBe(0);
  });

  it('treats a thrown RELEASE_LOCK query as a failed release and destroys the owned connection', async () => {
    h.state.releaseThrows = true;

    const result = await paymentRepository.reservePayment(reserveData());
    const conn = lastConnection();

    expect(result.created).toBe(true);
    expect(conn.destroyed).toBe(1);
    expect(conn.released).toBe(0);
  });

  it('never returns an owned connection whose release failed (destroy only)', async () => {
    h.state.releaseResult = 0;

    await paymentRepository.reservePayment(reserveData());
    const conn = lastConnection();

    expect(conn.destroyed).toBe(1);
    expect(conn.released).toBe(0);
  });
});

describe('B38-R2-F2/H1 — error precedence and connection ownership', () => {
  it('preserves the main reservation error when release also fails (owned)', async () => {
    h.state.insertError = new Error('insert exploded');
    h.state.releaseResult = 0;

    await expect(paymentRepository.reservePayment(reserveData()))
      .rejects.toThrow('insert exploded');

    const conn = lastConnection();
    expect(conn.destroyed).toBe(1);
    expect(conn.released).toBe(0);
  });

  it('preserves the main error even when the destroy cleanup itself throws', async () => {
    h.state.insertError = new Error('insert exploded');
    h.state.releaseResult = 0;
    h.state.destroyFnThrows = true;

    await expect(paymentRepository.reservePayment(reserveData()))
      .rejects.toThrow('insert exploded');
  });

  it('never destroys or releases a caller-owned connection, and fails clearly on release failure', async () => {
    const callerConn = h.makeConnection(77);
    h.state.releaseResult = 0;

    await expect(paymentRepository.reservePayment(reserveData(), callerConn))
      .rejects.toBeInstanceOf(ConflictError);

    expect(callerConn.destroyed).toBe(0);
    expect(callerConn.released).toBe(0);
  });

  it('preserves the main reservation error on a caller-owned connection when release also fails', async () => {
    const callerConn = h.makeConnection(78);
    h.state.insertError = new Error('insert exploded');
    h.state.releaseResult = 0;

    await expect(paymentRepository.reservePayment(reserveData(), callerConn))
      .rejects.toThrow('insert exploded');

    expect(callerConn.destroyed).toBe(0);
    expect(callerConn.released).toBe(0);
  });
});

describe('B38-R2-F2/H2 — bounded acquisition and lock timeout', () => {
  it('a connection acquisition timeout causes no reservation and no gateway call', async () => {
    h.state.acquireError = new Error('Database pool acquire timeout after 10000ms (connectionLimit=10)');

    await expect(new PaymentService().charge(1, chargeInput()))
      .rejects.toThrow(/acquire timeout/);

    expect(h.state.rows).toHaveLength(0);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });

  it('a GET_LOCK timeout fails closed before reservation and before the gateway', async () => {
    h.state.getLockResult = 0;

    await expect(paymentRepository.reservePayment(reserveData()))
      .rejects.toBeInstanceOf(ConflictError);

    expect(h.state.rows).toHaveLength(0);
    expect(h.state.calls.some((c) => c.sql.startsWith('INSERT INTO payment_transactions'))).toBe(false);

    const conn = lastConnection();
    expect(conn.released).toBe(1);
    expect(conn.destroyed).toBe(0);

    await expect(new PaymentService().charge(1, chargeInput({ idempotencyKey: 'service-key-2' })))
      .rejects.toBeInstanceOf(ConflictError);
    expect(mocks.gatewayCharge).not.toHaveBeenCalled();
  });
});

describe('B38-R2-F2 — successful reservation behaviour unchanged', () => {
  it('reserves successfully and then blocks a different key for the same reference', async () => {
    const first = await paymentRepository.reservePayment(reserveData());
    expect(first.created).toBe(true);
    expect(h.state.rows).toHaveLength(1);

    await expect(paymentRepository.reservePayment(reserveData({ idempotencyKey: 'lock-key-2' })))
      .rejects.toBeInstanceOf(ConflictError);

    expect(h.state.rows).toHaveLength(1);
    expect(h.state.calls.some((c) => c.sql.startsWith('INSERT INTO payment_transactions'))).toBe(true);
  });
});
