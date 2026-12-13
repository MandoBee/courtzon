import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR } from '../../../config/automated-paymob-outbound.js';

/**
 * Round 2.10I/J — the scheduled payment cron handlers must not reach the
 * payment service (and therefore Paymob) while automated outbound is disabled.
 * When enabled they pass a dynamically evaluated permission callback so a
 * mid-batch flag change stops the remaining batch.
 */

const mocks = vi.hoisted(() => ({
  sync: vi.fn(),
  expire: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    info: mocks.info,
    error: mocks.error,
    warn: mocks.warn,
  }),
}));

vi.mock('../application/payment.service.js', () => ({
  paymentService: {
    syncPendingPayments: mocks.sync,
    expireStalePayments: mocks.expire,
  },
}));

const { handleSyncPendingPayments, handleExpireStalePayments } = await import(
  '../infrastructure/payment-cron.worker.js'
);

function setFlag(value?: string) {
  if (value === undefined) delete process.env[AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR];
  else process.env[AUTOMATED_PAYMOB_OUTBOUND_DISABLE_ENV_VAR] = value;
}

beforeEach(() => {
  vi.clearAllMocks();
  setFlag(undefined);
  mocks.sync.mockResolvedValue({ synced: 0, total: 0 });
  mocks.expire.mockResolvedValue({ expired: 0, total: 0 });
});

afterEach(() => {
  setFlag(undefined);
});

describe('payment cron workers — automated Paymob outbound isolation', () => {
  it('sync handler does not call the payment service while disabled', async () => {
    setFlag('1');

    await handleSyncPendingPayments({});

    expect(mocks.sync).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED' }),
      expect.stringMatching(/disabled/i),
    );
  });

  it('expire handler does not call the payment service while disabled', async () => {
    setFlag('1');

    await handleExpireStalePayments({ timeoutMinutes: 5 });

    expect(mocks.expire).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'AUTOMATED_PAYMOB_OUTBOUND_DISABLED' }),
      expect.stringMatching(/disabled/i),
    );
  });

  it('sync handler preserves normal behaviour and passes a live permission callback', async () => {
    await handleSyncPendingPayments({});

    expect(mocks.sync).toHaveBeenCalledTimes(1);
    const permission = mocks.sync.mock.calls[0][0];
    expect(typeof permission).toBe('function');

    setFlag('1');
    expect(permission()).toBe(false);
    setFlag('0');
    expect(permission()).toBe(true);
    setFlag('true');
    expect(permission()).toBe(true);
  });

  it('expire handler preserves normal behaviour and passes a live permission callback', async () => {
    await handleExpireStalePayments({ timeoutMinutes: 5 });

    expect(mocks.expire).toHaveBeenCalledTimes(1);
    expect(mocks.expire.mock.calls[0][0]).toBe(5);
    const permission = mocks.expire.mock.calls[0][1];
    expect(typeof permission).toBe('function');

    setFlag('1');
    expect(permission()).toBe(false);
    setFlag(undefined);
    expect(permission()).toBe(true);
  });

  it('non-literal truthy values preserve normal behaviour', async () => {
    setFlag('true');

    await handleSyncPendingPayments({});

    expect(mocks.sync).toHaveBeenCalledTimes(1);
  });
});
