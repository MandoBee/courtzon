import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave B / Module 1 — repository extraction regression (data services).
 * Every application service below is exercised through a mocked getPool; no
 * real database is opened. SQL ownership belongs to the repositories while the
 * services keep bucketing, defaults, mapping and best-effort semantics.
 */
const db = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({ getPool: () => db }));

import { registerDevice, getUserDevices } from '../application/device.service.js';
import { selectVariant, getAbTestResults } from '../application/ab-testing.service.js';
import { templateManagementService } from '../application/template-management.service.js';
import { publishTemplateVersion } from '../application/template-versioning.service.js';
import { communicationPreferenceService } from '../application/communication-preference.service.js';
import { isInQuietHours, getQuietHours } from '../application/quiet-hours.service.js';
import { getTemplate, clearTemplateCache } from '../application/template.service.js';
import { runCleanupPolicies } from '../application/cleanup.service.js';
import { getChannelPreferences } from '../application/failover.service.js';
import { getAllFeatureFlags } from '../application/feature-flags.service.js';
import { getAuditTrail } from '../application/audit.service.js';

let responder: (sql: string, params: any[]) => any;

beforeEach(() => {
  db.execute.mockReset();
  db.query.mockReset();
  responder = () => [{ insertId: 1, affectedRows: 1 }];
  db.execute.mockImplementation(async (sql: string, params: any[]) => responder(String(sql), params));
  db.query.mockImplementation(async (sql: string, params: any[]) => responder(String(sql), params));
  clearTemplateCache();
});

describe('Rule 10 extraction — data services', () => {
  it('device.service: reuses an existing device via repository SQL', async () => {
    responder = (sql) => sql.includes('SELECT id FROM user_devices') ? [[{ id: 42 }]] : [[], {}];
    await expect(registerDevice(7, 'fp-1', { deviceName: 'Pixel' })).resolves.toBe(42);
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('SELECT id FROM user_devices'),
      [7, 'fp-1'],
    );
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE user_devices SET last_seen_at'),
      expect.arrayContaining([42]),
    );
  });

  it('device.service: maps user device rows in the service', async () => {
    responder = () => [[{ id: 3, user_id: 7, device_fingerprint: 'fp', is_active: 1 }]];
    const devices = await getUserDevices(7);
    expect(devices[0]).toMatchObject({ id: 3, userId: 7, deviceFingerprint: 'fp', isActive: true });
  });

  it('ab-testing.service: keeps deterministic bucketing and aggregation', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_ab_tests')) return [[{ id: 9, traffic_split: 50, template_id_a: 101, template_id_b: 102 }]];
      if (sql.includes('FROM notification_ab_results')) return [[{ variant: 'B', action: 'clicked', cnt: 4 }]];
      return [{}];
    };
    await expect(selectVariant('booking:confirmed', 'bookings', 71)).resolves.toEqual({ templateId: 102, variant: 'B', testId: 9 });
    await expect(getAbTestResults(9)).resolves.toEqual({
      variantA: { sent: 0, opened: 0, clicked: 0 },
      variantB: { sent: 0, opened: 0, clicked: 4 },
    });
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('FROM notification_ab_tests'), ['booking:confirmed', 'bookings']);
  });

  it('template-management.service: list keeps filters, count and pagination', async () => {
    responder = (sql) => sql.includes('COUNT(*)') ? [[{ total: 11 }]] : [[{ id: 1, code: 'T1' }]];
    const result = await templateManagementService.list({ q: 'book', page: 2, limit: 10 });
    expect(result).toMatchObject({ total: 11, page: 2, limit: 10 });
    expect(result.data).toHaveLength(1);
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('LEFT JOIN notification_types nt'),
      ['%book%', '%book%', '%book%', '10', '10'],
    );
  });

  it('template-versioning.service: publishes an incremented version through repository writes', async () => {
    responder = (sql) => sql.includes('FROM notification_templates WHERE id = ?') ? [[{ id: 5, version: 2 }]] : [[], {}];
    await publishTemplateVersion(5, 8, 'copy update');
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO notification_template_versions'),
      expect.arrayContaining([5, 3, 8, 'copy update']),
    );
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE notification_templates SET version = ?'),
      [3, 5],
    );
  });

  it('communication-preference.service: applies type defaults and channel overrides', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_types')) return [[{ id: 1, code: 'C', event_key: 'booking.created', name: 'Booking', category: 'bookings', priority: 'normal', default_channels: JSON.stringify(['email']) }]];
      if (sql.includes('FROM user_channel_preferences')) return [[{ category_slug: 'bookings', channels: JSON.stringify(['push']) }]];
      return [[], {}];
    };
    const result = await communicationPreferenceService.get(7);
    expect(result.preferences[0]).toMatchObject({ channels: ['push'], is_allowed: true, push_enabled: false, email_enabled: true });
  });

  it('quiet-hours.service: reads windows via repository without local SQL', async () => {
    responder = (sql) => sql.includes('ORDER BY FIELD(weekday')
      ? [[{ id: 1, weekday: 'fri', start_time: '10:00:00', end_time: '12:00:00' }]]
      : [[{ id: 1, weekday: 'fri', start_time: '10:00:00', end_time: '12:00:00', timezone: 'UTC', is_active: 1 }]];
    const rows = await getQuietHours(7);
    expect(rows).toHaveLength(1);
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('ORDER BY FIELD(weekday'), [7]);
    await expect(isInQuietHours(7)).resolves.toBeDefined();
  });

  it('template.service: maps repository rows into the template shape', async () => {
    responder = () => [[{
      id: 10, event_name: 'booking:confirmed', locale: 'en', category_slug: 'bookings',
      type: 'success', priority: 'high', title_template: 'Confirmed', body_template: 'Booking {{id}}',
      action_key: 'view', route_pattern: '/bookings/:id', image_url: null, actions: '[]', version: 3,
    }]];
    const template = await getTemplate('booking:confirmed');
    expect(template).toMatchObject({ id: 10, eventName: 'booking:confirmed', categorySlug: 'bookings', version: 3, actions: [] });
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('WHERE event_name = ? AND locale = ?'), ['booking:confirmed', 'en']);
  });

  it('cleanup.service: deletes expired rows and records policy runs', async () => {
    responder = (sql) => {
      if (sql.includes('FROM notification_cleanup_policies') && sql.includes('is_enabled')) return [[{ id: 1, policy_key: 'audit', entity_table: 'notification_audit_trail', retention_days: 7 }]];
      if (sql.startsWith('DELETE FROM')) return [{ affectedRows: 4 }];
      return [{}];
    };
    await expect(runCleanupPolicies()).resolves.toEqual({ policies: 1, totalDeleted: 4 });
    expect(db.execute).toHaveBeenCalledWith('DELETE FROM notification_audit_trail WHERE created_at < ?', expect.any(Array));
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE notification_cleanup_policies SET last_run_at'),
      [4, 1],
    );
  });

  it('failover.service: defaults to in_app when no preference row exists', async () => {
    responder = () => [[]];
    const prefs = await getChannelPreferences(7, 'bookings');
    expect(prefs).toEqual({ channels: ['in_app'], failoverEnabled: false, failoverChain: null });
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('FROM user_channel_preferences'),
      [7, 'bookings'],
    );
  });

  it('feature-flags.service: loads cached flags from the repository', async () => {
    responder = () => [[{ flag_key: 'NOTIFICATION_V2_DISPATCH', is_enabled: 1 }]];
    await expect(getAllFeatureFlags()).resolves.toEqual({ NOTIFICATION_V2_DISPATCH: true });
    expect(db.execute).toHaveBeenCalledWith('SELECT flag_key, is_enabled FROM notification_feature_flags');
  });

  it('audit.service: reads lifecycle rows through the audit repository', async () => {
    responder = () => [[{ id: 1, lifecycle_event: 'created' }]];
    const rows = await getAuditTrail(11);
    expect(rows).toEqual([{ id: 1, lifecycle_event: 'created' }]);
    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('FROM notification_audit_trail'),
      [11],
    );
  });
});
