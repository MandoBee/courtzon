import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Mobile P7-03 Wave A batch 7 — presentation/repository parity.
 * SAFETY: getPool is mocked; no database, Docker or Live access.
 */
const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  recordAudit: vi.fn(),
  savePushToken: vi.fn(),
  removePushToken: vi.fn(),
  listPushTokens: vi.fn(),
  findPushToken: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute: mocks.execute, query: mocks.query }),
}));
vi.mock('../../audit-log/index.js', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('../../notifications/application/device.service.js', () => ({
  savePushToken: mocks.savePushToken,
  removePushToken: mocks.removePushToken,
  listPushTokens: mocks.listPushTokens,
  findPushToken: mocks.findPushToken,
}));

import {
  getLatestVersionHandler,
  createAppVersionHandler,
  updateAppVersionHandler,
  getAppConfigHandler,
  getPushLogHandler,
  getMobileDashboardHandler,
} from '../presentation/mobile.controller.js';

function req(overrides: any = {}): any {
  return { query: {}, params: {}, body: {}, userId: 9, ip: '127.0.0.1', headers: {}, ...overrides };
}

function res(): any {
  const out: any = { statusCode: 200, sent: undefined };
  return {
    out,
    status(code: number) { out.statusCode = code; return this; },
    send(payload: any) { out.sent = payload; return this; },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.execute.mockResolvedValue([[]]);
  mocks.query.mockResolvedValue([[]]);
});

describe('mobile presentation has zero direct database access', () => {
  it('mobile.controller.ts contains no pool/connection calls or row types', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../presentation/mobile.controller.ts', import.meta.url)), 'utf8',
    );
    for (const forbidden of [
      'getPool(', 'pool.execute', 'pool.query', 'getConnection(', 'conn.execute', 'conn.query',
      'RowDataPacket', 'mysql2', 'SELECT ', 'INSERT ', 'UPDATE ', 'DELETE ',
    ]) {
      expect(source, forbidden).not.toContain(forbidden);
    }
    expect(source).toContain('mobilePresentationRepository');
  });
});

describe('app versions', () => {
  it('adds the platform predicate and returns null for no active version', async () => {
    const reply = res();
    await getLatestVersionHandler(req({ query: { platform: 'ios' } }), reply);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('FROM app_versions WHERE is_active = 1 AND platform = ?');
    expect(String(mocks.execute.mock.calls[0][0])).toContain('ORDER BY created_at DESC LIMIT 1');
    expect(mocks.execute.mock.calls[0][1]).toEqual(['ios']);
    expect(reply.out.sent).toEqual({ data: null });
  });

  it('returns the first row unchanged for a version hit', async () => {
    const row = { id: 4, version: '1.2.0', build_number: 12 };
    mocks.execute.mockResolvedValueOnce([[row]]);
    const reply = res();
    await getLatestVersionHandler(req(), reply);
    expect(mocks.execute.mock.calls[0][1]).toEqual([]);
    expect(reply.out.sent).toEqual({ data: row });
  });

  it('creates a version with the original parameter coercion and audit shape', async () => {
    mocks.execute.mockResolvedValueOnce([{ insertId: 77 }]);
    const reply = res();
    await createAppVersionHandler(req({ body: {
      version: '2.0.0', buildNumber: 0, platform: 'android', minVersion: '1.0.0',
      isForced: true, releaseNotes: '', downloadUrl: 'https://example.test/app.apk',
    } }), reply);
    expect(mocks.execute.mock.calls[0][1]).toEqual([
      '2.0.0', null, 'android', '1.0.0', 1, 1, null, 'https://example.test/app.apk',
    ]);
    expect(reply.out.statusCode).toBe(201);
    expect(reply.out.sent).toEqual({ data: { id: 77 } });
    expect(mocks.recordAudit.mock.calls[0][0]).toMatchObject({
      action: 'MOBILE.VERSION.CREATE', entityId: 77,
    });
  });

  it('keeps APP_VERSION_NOT_FOUND and SQL/audit semantics on update', async () => {
    const missing = res();
    await expect(updateAppVersionHandler(req({ params: { id: '5' }, body: {} }), missing))
      .rejects.toMatchObject({ name: 'NotFoundError', statusCode: 404, code: 'APP_VERSION_NOT_FOUND' });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.execute.mock.calls[0][1]).toEqual([5]);

    mocks.execute.mockResolvedValueOnce([[{ id: 5, version: '1.0.0' }]]).mockResolvedValueOnce([[]]);
    const updated = res();
    await updateAppVersionHandler(req({ params: { id: '5' }, body: { version: '1.1.0', isForced: false } }), updated);
    expect(String(mocks.execute.mock.calls[2][0])).toContain('UPDATE app_versions SET version = COALESCE(?, version)');
    expect(mocks.execute.mock.calls[2][1]).toEqual([
      '1.1.0', null, null, null, false, null, null, null, 5,
    ]);
    expect(updated.out.sent).toEqual({ data: { id: 5 } });
    expect(mocks.recordAudit.mock.calls[0][0]).toMatchObject({
      action: 'MOBILE.VERSION.UPDATE', beforeState: { version: '1.0.0' },
    });
  });
});

describe('config, push log and dashboard', () => {
  it('maps active config rows into the legacy key/value object', async () => {
    mocks.execute.mockResolvedValueOnce([[
      { config_key: 'maintenance', config_value: 'false' },
      { config_key: 'support_email', config_value: 'help@example.test' },
    ]]);
    const reply = res();
    await getAppConfigHandler(req({ query: { platform: 'android' } }), reply);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('AND (platform = ? OR platform IS NULL)');
    expect(mocks.execute.mock.calls[0][1]).toEqual(['android']);
    expect(reply.out.sent).toEqual({
      data: { maintenance: 'false', support_email: 'help@example.test' },
    });
  });

  it('binds push-log filters, clamps pagination and computes totalPages', async () => {
    mocks.execute.mockResolvedValueOnce([[{ total: 8 }]]);
    mocks.query.mockResolvedValueOnce([[{ id: 1, status: 'sent' }]]);
    const reply = res();
    await getPushLogHandler(req({ query: {
      status: 'sent', platform: 'ios', from: '2026-11-01', to: '2026-11-30', page: '2', limit: '5',
    } }), reply);
    expect(mocks.execute.mock.calls[0][1]).toEqual(['sent', 'ios', '2026-11-01', '2026-11-30']);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('SELECT COUNT(*) AS total FROM push_log pl');
    expect(mocks.query.mock.calls[0][1]).toEqual(['sent', 'ios', '2026-11-01', '2026-11-30', 5, 5]);
    expect(reply.out.sent).toEqual({
      data: [{ id: 1, status: 'sent' }],
      pagination: { page: 2, limit: 5, total: 8, totalPages: 2 },
    });
  });

  it('propagates push-log query errors without responding', async () => {
    const error = new Error('db down');
    mocks.execute.mockResolvedValueOnce([[{ total: 0 }]]);
    mocks.query.mockRejectedValueOnce(error);
    const reply = res();
    await expect(getPushLogHandler(req(), reply)).rejects.toBe(error);
    expect(reply.out.sent).toBeUndefined();
  });

  it('preserves the dashboard shape including zero-valued push stats', async () => {
    mocks.execute
      .mockResolvedValueOnce([[{ total: '7' }]])
      .mockResolvedValueOnce([[{ platform: 'ios', count: '3' }]])
      .mockResolvedValueOnce([[{ sent: null, delivered: null, failed: '1' }]])
      .mockResolvedValueOnce([[{ total: '2' }]]);
    const reply = res();
    await getMobileDashboardHandler(req(), reply);
    expect(mocks.execute).toHaveBeenCalledTimes(4);
    expect(String(mocks.execute.mock.calls[0][0])).toContain('FROM push_tokens WHERE is_active = 1');
    expect(String(mocks.execute.mock.calls[2][0])).toContain('FROM push_log WHERE DATE(created_at) = CURDATE()');
    expect(reply.out.sent).toEqual({
      data: {
        totalPushTokens: '7',
        platformBreakdown: [{ platform: 'ios', count: '3' }],
        pushToday: { sent: 0, delivered: 0, failed: '1' },
        totalAppVersions: '2',
      },
    });
  });
});
