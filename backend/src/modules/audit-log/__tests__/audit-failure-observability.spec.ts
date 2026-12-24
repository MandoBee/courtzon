import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CZ-023B regression evidence — audit-log persistence failures are no longer
 * silent. These tests are DB-free/network-free: the repository and logger are
 * mocked, and only the in-process Prometheus counter is inspected.
 */

const mocks = vi.hoisted(() => ({
  create: vi.fn<() => Promise<void>>(),
  error: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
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

vi.mock('../infrastructure/audit-log.repository.js', () => ({
  auditLogRepository: {
    create: mocks.create,
    findRecent: vi.fn(),
    findByUser: vi.fn(),
    findByAction: vi.fn(),
    findByFilters: vi.fn(),
  },
}));

import { recordAudit } from '../application/audit-log.service.js';
import { recordAuditHandler } from '../commands/record-audit.command.js';
import {
  AUDIT_PERSISTENCE_FAILED_EVENT,
  auditPersistenceFailuresTotal,
  type AuditFailureSource,
} from '../infrastructure/audit-failure.observability.js';
import type { Command } from '../../../shared/command/command-base.js';

const ENTRY = {
  actorId: 7,
  action: 'TEST.STATE_CHANGE',
  entityType: 'test_entity',
  entityId: 42,
  beforeState: { token: 'secret-before-token', body: 'full request body' },
  afterState: { password: 'secret-after-password' },
  reason: 'secret reason',
  ipAddress: '203.0.113.9',
  userAgent: 'secret-user-agent',
};

async function failureCount(source: AuditFailureSource): Promise<number> {
  const metric = await auditPersistenceFailuresTotal.get();
  return metric.values
    .filter((value) => value.labels.source === source)
    .reduce((sum, value) => sum + value.value, 0);
}

function makeCommand(): Command {
  return {
    commandId: 'cmd-cz023b-1',
    commandType: 'RecordAudit',
    aggregateType: 'audit',
    aggregateId: '0',
    correlationId: 'corr-cz023b-1',
    payload: { ...ENTRY },
  } as Command;
}

function expectStableFailureLog(source: AuditFailureSource, action: string): void {
  expect(mocks.error).toHaveBeenCalledTimes(1);
  const [context, message] = mocks.error.mock.calls[0] as [Record<string, unknown>, string];

  expect(message).toBe(AUDIT_PERSISTENCE_FAILED_EVENT);
  expect(context).toMatchObject({
    event: AUDIT_PERSISTENCE_FAILED_EVENT,
    source,
    action,
    entityType: 'test_entity',
    entityId: 42,
    errorName: 'Error',
    outcome: 'ignored_best_effort',
  });

  // No raw error, SQL, request body, token, IP or user-agent may reach logs.
  expect(context).not.toHaveProperty('err');
  expect(context).not.toHaveProperty('beforeState');
  expect(context).not.toHaveProperty('afterState');
  expect(context).not.toHaveProperty('ipAddress');
  expect(context).not.toHaveProperty('userAgent');
  const serialised = JSON.stringify(context);
  for (const secret of [
    'secret-before-token',
    'secret-after-password',
    'full request body',
    'secret reason',
    '203.0.113.9',
    'secret-user-agent',
  ]) {
    expect(serialised).not.toContain(secret);
  }
}

beforeEach(() => {
  mocks.create.mockReset();
  mocks.error.mockClear();
  mocks.debug.mockClear();
  mocks.info.mockClear();
  mocks.warn.mockClear();
  auditPersistenceFailuresTotal.reset();
});

describe('CZ-023B — recordAudit (application service)', () => {
  it('successful persistence emits no error log and does not increment the failure counter', async () => {
    mocks.create.mockResolvedValue(undefined);

    await expect(recordAudit(ENTRY)).resolves.toBeUndefined();

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.error).not.toHaveBeenCalled();
    expect(await failureCount('audit_log')).toBe(0);
  });

  it('persistence failure is structured and counted while the business call resolves (existing best-effort policy)', async () => {
    mocks.create.mockRejectedValue(new Error('audit table unavailable'));

    await expect(recordAudit(ENTRY)).resolves.toBeUndefined();

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expectStableFailureLog('audit_log', ENTRY.action);
    expect(await failureCount('audit_log')).toBe(1);
  });

  it('propagates failure when a transaction connection is supplied so the caller can roll back', async () => {
    const connection = { execute: vi.fn() } as never;
    mocks.create.mockRejectedValue(new Error('transactional audit insert failed'));

    await expect(recordAudit(ENTRY, connection)).rejects.toThrow('transactional audit insert failed');

    expect(mocks.create).toHaveBeenCalledWith(ENTRY, connection);
    expect(mocks.error).not.toHaveBeenCalled();
    expect(await failureCount('audit_log')).toBe(0);
  });
});

describe('CZ-023B — RecordAudit command handler', () => {
  it('successful persistence returns recorded:true with no error log or metric', async () => {
    mocks.create.mockResolvedValue(undefined);

    const result = await recordAuditHandler.execute!(makeCommand(), {} as never);

    expect(result).toEqual({ recorded: true });
    expect(mocks.error).not.toHaveBeenCalled();
    expect(await failureCount('audit_command')).toBe(0);
  });

  it('persistence failure returns recorded:false (never throws) and is structured/counted', async () => {
    mocks.create.mockRejectedValue(new Error('audit insert failed'));

    const result = await recordAuditHandler.execute!(makeCommand(), {} as never);

    expect(result).toEqual({ recorded: false });
    expectStableFailureLog('audit_command', ENTRY.action);
    expect(await failureCount('audit_command')).toBe(1);
  });
});
