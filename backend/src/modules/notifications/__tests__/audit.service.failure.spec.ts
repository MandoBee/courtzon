import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-023B regression evidence for notification_audit_trail persistence.
 * No DB/network: getPool and the logger are mocked; only the in-process
 * Prometheus counter is read.
 */

const mocks = vi.hoisted(() => ({
  execute: vi.fn<() => Promise<unknown>>(),
  error: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute }),
}));

vi.mock('../../../shared/utils/logger.js', () => ({
  createModuleLogger: () => ({
    error: mocks.error,
    debug: mocks.debug,
    info: mocks.info,
    warn: mocks.warn,
  }),
  logger: {
    error: mocks.error,
    debug: mocks.debug,
    info: mocks.info,
    warn: mocks.warn,
  },
}));

import { recordAuditEvent } from '../application/audit.service.js';
import {
  AUDIT_PERSISTENCE_FAILED_EVENT,
  auditPersistenceFailuresTotal,
} from '../../audit-log/infrastructure/audit-failure.observability.js';

async function failureCount(): Promise<number> {
  const metric = await auditPersistenceFailuresTotal.get();
  return metric.values
    .filter((value) => value.labels.source === 'notification_audit_trail')
    .reduce((sum, value) => sum + value.value, 0);
}

beforeEach(() => {
  mocks.execute.mockReset();
  mocks.error.mockClear();
  mocks.debug.mockClear();
  mocks.info.mockClear();
  mocks.warn.mockClear();
  auditPersistenceFailuresTotal.reset();
});

describe('CZ-023B — notification audit service', () => {
  it('successful insert emits no error log and does not increment the failure counter', async () => {
    mocks.execute.mockResolvedValue([{}]);

    await expect(recordAuditEvent(11, 5, 'delivered', {
      channel: 'email',
      metadata: { token: 'secret-metadata-token' },
      ipAddress: '203.0.113.9',
      userAgent: 'secret-user-agent',
    })).resolves.toBeUndefined();

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.error).not.toHaveBeenCalled();
    expect(await failureCount()).toBe(0);
  });

  it('insert failure is structured/counted while delivery flow is unaffected (resolves, never throws)', async () => {
    mocks.execute.mockRejectedValue(new Error('notification audit table unavailable'));

    await expect(recordAuditEvent(11, 5, 'delivery_failed', {
      metadata: { token: 'secret-metadata-token' },
      ipAddress: '203.0.113.9',
      userAgent: 'secret-user-agent',
    })).resolves.toBeUndefined();

    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.error).toHaveBeenCalledTimes(1);
    const [context, message] = mocks.error.mock.calls[0] as [Record<string, unknown>, string];
    expect(message).toBe(AUDIT_PERSISTENCE_FAILED_EVENT);
    expect(context).toMatchObject({
      event: AUDIT_PERSISTENCE_FAILED_EVENT,
      source: 'notification_audit_trail',
      action: 'delivery_failed',
      entityType: 'notification',
      entityId: 11,
      errorName: 'Error',
      outcome: 'ignored_best_effort',
    });
    const serialised = JSON.stringify(context);
    expect(serialised).not.toContain('secret-metadata-token');
    expect(serialised).not.toContain('203.0.113.9');
    expect(serialised).not.toContain('secret-user-agent');
    expect(await failureCount()).toBe(1);
  });
});
