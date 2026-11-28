import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * P7-03 Wave A / batch 4 — notifications presentation architecture regression.
 *
 * The four notification presentation controllers must own zero SQL and zero
 * connection lifecycle calls. These tests mock getPool (never a real DB) and
 * assert SQL/parameter parity, empty results, error propagation and response
 * shapes for the named repository methods that replaced the inline queries.
 */

const { execute, query, getUserAuditTrail, getReconnectQueue } = vi.hoisted(() => ({
  execute: vi.fn(),
  query: vi.fn(),
  getUserAuditTrail: vi.fn(),
  getReconnectQueue: vi.fn(),
}));

vi.mock('../../../database/mysql.js', () => ({
  getPool: () => ({ execute, query }),
}));
vi.mock('../application/audit.service.js', () => ({ getUserAuditTrail }));
vi.mock('../application/notification.service.js', () => ({
  notificationService: { softDelete: vi.fn() },
}));
vi.mock('../infrastructure/notification-platform.impl.js', () => ({
  notificationPlatform: {
    list: vi.fn(),
    getUnreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    archive: vi.fn(),
    archiveAll: vi.fn(),
    getFilters: vi.fn(),
    getPreferences: vi.fn(),
    updatePreferences: vi.fn(),
  },
}));
vi.mock('../application/presence.service.js', () => ({ getReconnectQueue }));

const enterpriseAdmin = await import('../presentation/enterprise-admin.controller.js');
const monitoring = await import('../presentation/monitoring.controller.js');
const notification = await import('../presentation/notification.controller.js');
const notificationConfig = await import('../presentation/notification-config.controller.js');

function makeReply() {
  const sent: any = { body: undefined, code: null };
  return {
    send: (body: any) => { sent.body = body; return sent; },
    status: (code: number) => ({
      send: (body: any) => { sent.body = body; sent.code = code; return sent; },
    }),
    __sent: sent,
  };
}

const makeRequest = (extra: any = {}) => ({
  query: {}, params: {}, body: {}, userId: 1, headers: {}, ip: '127.0.0.1', ...extra,
} as any);

const sqlOf = (call: any[]) => String(call[0]).replace(/\s+/g, ' ').trim();

beforeEach(() => {
  vi.clearAllMocks();
  execute.mockReset();
  query.mockReset();
  getUserAuditTrail.mockReset();
  getReconnectQueue.mockReset();
  execute.mockResolvedValue([[]]);
});

describe('enterprise-admin controller — templates, webhooks, preferences, audit', () => {
  it('getTemplates delegates to the repository and preserves the active-template SQL and envelope', async () => {
    const rows = [{ id: 1, event_name: 'booking_confirmed', locale: 'en' }];
    execute.mockResolvedValueOnce([rows]);
    const reply = makeReply();

    await enterpriseAdmin.getTemplatesHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_templates WHERE is_active = TRUE ORDER BY event_name, locale',
    );
    expect(execute.mock.calls[0]).toHaveLength(1);
    expect(reply.__sent.body).toEqual({ data: rows });
  });

  it('getWebhooks coerces organisation_id to a number and returns an empty list unchanged', async () => {
    execute.mockResolvedValueOnce([[]]);
    const reply = makeReply();

    await enterpriseAdmin.getWebhooksHandler(
      makeRequest({ query: { organisation_id: '7' } }), reply as any,
    );

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_webhooks WHERE organisation_id = ? ORDER BY created_at DESC',
    );
    expect(execute.mock.calls[0][1]).toEqual([7]);
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('getWebhooks omits the WHERE clause when no organisation filter is present', async () => {
    const reply = makeReply();

    await enterpriseAdmin.getWebhooksHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_webhooks ORDER BY created_at DESC',
    );
    expect(execute.mock.calls[0][1]).toEqual([]);
  });

  it('createWebhook keeps generated secret, JSON coercion, insert param order and response', async () => {
    execute.mockResolvedValueOnce([{ insertId: 42 }]);
    const reply = makeReply();

    await enterpriseAdmin.createWebhookHandler(makeRequest({
      body: {
        organisationId: 3,
        url: 'https://example.test/hook',
        events: ['notification:read'],
        headers: { 'X-Test': '1' },
      },
    }), reply as any);

    const [sql, params] = execute.mock.calls[0];
    expect(sqlOf([sql])).toContain('INSERT INTO notification_webhooks');
    expect(params[2]).toMatch(/^[0-9a-f]{64}$/);
    expect(params).toEqual([
      3,
      'https://example.test/hook',
      params[2],
      '{"events":["notification:read"]}',
      '{"X-Test":"1"}',
      1,
    ]);
    expect(reply.__sent.body).toEqual({ success: true, id: 42, secret: params[2] });
  });

  it('updateWebhook builds the same ordered SET clauses and coerces booleans', async () => {
    const reply = makeReply();

    await enterpriseAdmin.updateWebhookHandler(makeRequest({
      params: { id: '9' },
      body: { url: 'u', events: ['a'], isActive: false },
    }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'UPDATE notification_webhooks SET url = ?, events = ?, is_active = ? WHERE id = ?',
    );
    expect(execute.mock.calls[0][1]).toEqual(['u', '{"events":["a"]}', 0, 9]);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('updateWebhook performs no query for an empty patch', async () => {
    const reply = makeReply();

    await enterpriseAdmin.updateWebhookHandler(makeRequest({ params: { id: '9' } }), reply as any);

    expect(execute).not.toHaveBeenCalled();
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('deleteWebhook deletes by numeric id', async () => {
    const reply = makeReply();

    await enterpriseAdmin.deleteWebhookHandler(makeRequest({ params: { id: '5' } }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe('DELETE FROM notification_webhooks WHERE id = ?');
    expect(execute.mock.calls[0][1]).toEqual([5]);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('getChannelPreferences reads rows by actor id ordered by category', async () => {
    const rows = [{ category_slug: 'booking', channels: '["in_app"]' }];
    execute.mockResolvedValueOnce([rows]);
    const reply = makeReply();

    await enterpriseAdmin.getChannelPreferencesHandler(makeRequest({ userId: 12 }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM user_channel_preferences WHERE user_id = ? ORDER BY category_slug',
    );
    expect(execute.mock.calls[0][1]).toEqual([12]);
    expect(reply.__sent.body).toEqual({ data: rows });
  });

  it('updateChannelPreferences preserves upsert SQL, defaults and failover coercion', async () => {
    const reply = makeReply();

    await enterpriseAdmin.updateChannelPreferencesHandler(makeRequest({
      userId: 12,
      body: { categorySlug: 'booking' },
    }), reply as any);

    const [sql, params] = execute.mock.calls[0];
    expect(sqlOf([sql])).toContain('INSERT INTO user_channel_preferences');
    expect(sqlOf([sql])).toContain('ON DUPLICATE KEY UPDATE channels = VALUES(channels)');
    expect(params).toEqual([12, 'booking', '["in_app"]', 0, null]);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('getAuditTrail lists the latest 100 events when no user is specified', async () => {
    const reply = makeReply();

    await enterpriseAdmin.getAuditTrailHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_audit_trail ORDER BY created_at DESC LIMIT 100',
    );
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('getAuditTrail delegates user-scoped reads to the application service', async () => {
    const trail = [{ id: 1, event: 'created' }];
    getUserAuditTrail.mockResolvedValueOnce(trail);
    const reply = makeReply();

    await enterpriseAdmin.getAuditTrailHandler(makeRequest({ query: { user_id: '4' } }), reply as any);

    expect(getUserAuditTrail).toHaveBeenCalledWith(4);
    expect(execute).not.toHaveBeenCalled();
    expect(reply.__sent.body).toEqual({ data: trail });
  });

  it('propagates database errors instead of sending a success response', async () => {
    execute.mockRejectedValueOnce(new Error('db down'));
    const reply = makeReply();

    await expect(enterpriseAdmin.getTemplatesHandler(makeRequest(), reply as any))
      .rejects.toThrow('db down');
    expect(reply.__sent.body).toBeUndefined();
  });
});

describe('monitoring controller — client errors and web vitals', () => {
  it('reportClientError inserts all ten fields in original order and returns received:true', async () => {
    const reply = makeReply();

    await monitoring.reportClientError(makeRequest({
      userId: 5,
      headers: { 'user-agent': 'UA' },
      body: {
        errorType: 'TypeError',
        errorMessage: 'boom',
        stackTrace: 'stack',
        componentStack: 'component',
        pageUrl: '/court',
        metadata: { a: 1 },
      },
    }), reply as any);

    const [sql, params] = execute.mock.calls[0];
    expect(sqlOf([sql])).toContain('INSERT INTO client_error_reports');
    expect(params).toEqual([
      5, 'TypeError', 'boom', 'stack', 'component', '/court', 'UA', null, null, '{"a":1}',
    ]);
    expect(reply.__sent.body).toEqual({ received: true });
  });

  it('reportClientError applies unknown/userless defaults', async () => {
    await monitoring.reportClientError(makeRequest({ userId: null, body: {} }), makeReply() as any);

    expect(execute.mock.calls[0][1]).toEqual([
      null, 'unknown', '', null, null, null, null, null, null, null,
    ]);
  });

  it('reportWebVitals skips invalid metrics but counts the original array', async () => {
    const reply = makeReply();

    await monitoring.reportWebVitals(makeRequest({
      userId: 5,
      body: {
        pageUrl: '/court',
        metrics: [
          { name: 'LCP', value: 2.5, rating: 'good' },
          { name: '', value: 1 },
          { name: 'CLS', value: null },
          { name: 'FCP', value: 10 },
        ],
      },
    }), reply as any);

    expect(execute).toHaveBeenCalledTimes(2);
    expect(sqlOf(execute.mock.calls[0])).toContain('INSERT INTO web_vitals_metrics');
    expect(execute.mock.calls[0][1]).toEqual(['LCP', 2.5, 'good', '/court', 5]);
    expect(execute.mock.calls[1][1]).toEqual(['FCP', 10, null, '/court', 5]);
    expect(reply.__sent.body).toEqual({ received: true, count: 4 });
  });

  it('reportWebVitals propagates insert failures', async () => {
    execute.mockRejectedValueOnce(new Error('vitals down'));
    const reply = makeReply();

    await expect(monitoring.reportWebVitals(makeRequest({
      body: { metrics: [{ name: 'LCP', value: 1 }] },
    }), reply as any)).rejects.toThrow('vitals down');
    expect(reply.__sent.body).toBeUndefined();
  });
});

describe('notification controller — websocket reconnect snapshot', () => {
  it('returns no notifications and issues no query for an empty reconnect queue', async () => {
    getReconnectQueue.mockResolvedValueOnce([]);
    const reply = makeReply();

    await notification.reconnectQueueHandler(makeRequest(), reply as any);

    expect(execute).not.toHaveBeenCalled();
    expect(reply.__sent.body).toEqual({ notifications: [] });
  });

  it('uses one placeholder per queue id and excludes soft-deleted notifications', async () => {
    getReconnectQueue.mockResolvedValueOnce([3, 7]);
    const rows = [{ id: 3 }, { id: 7 }];
    execute.mockResolvedValueOnce([rows]);
    const reply = makeReply();

    await notification.reconnectQueueHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notifications WHERE id IN (?,?) AND deleted_at IS NULL',
    );
    expect(execute.mock.calls[0][1]).toEqual([3, 7]);
    expect(reply.__sent.body).toEqual({ notifications: rows });
  });
});

describe('notification-config controller — settings, policies, rules, providers', () => {
  it('getGlobalSettings lists all settings ordered by key', async () => {
    const reply = makeReply();

    await notificationConfig.getGlobalSettingsHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_global_settings ORDER BY setting_key',
    );
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('updateGlobalSetting validates the value before writing and stringifies it', async () => {
    const badReply = makeReply();
    await notificationConfig.updateGlobalSettingHandler(makeRequest({
      params: { key: 'rate' }, body: {},
    }), badReply as any);
    expect(badReply.__sent.code).toBe(400);
    expect(badReply.__sent.body).toEqual({ error: 'value is required' });
    expect(execute).not.toHaveBeenCalled();

    const reply = makeReply();
    await notificationConfig.updateGlobalSettingHandler(makeRequest({
      params: { key: 'rate' }, body: { value: 0 },
    }), reply as any);
    expect(sqlOf(execute.mock.calls[0])).toContain(
      'INSERT INTO notification_global_settings (setting_key, setting_value) VALUES (?, ?)',
    );
    expect(execute.mock.calls[0][1]).toEqual(['rate', '0']);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('getRetryPolicies lists policies ordered by id', async () => {
    const reply = makeReply();

    await notificationConfig.getRetryPoliciesHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_retry_policies ORDER BY id',
    );
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('updateRetryPolicy maps dynamic columns in declaration order and coerces the id', async () => {
    const reply = makeReply();

    await notificationConfig.updateRetryPolicyHandler(makeRequest({
      params: { id: '12' },
      body: { isActive: false, maxRetries: 0, policyKey: 'p' },
    }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'UPDATE notification_retry_policies SET policy_key = ?, max_retries = ?, is_active = ? WHERE id = ?',
    );
    expect(execute.mock.calls[0][1]).toEqual(['p', 0, false, 12]);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('updateRetryPolicy skips the write for an empty patch', async () => {
    const reply = makeReply();

    await notificationConfig.updateRetryPolicyHandler(makeRequest({ params: { id: '12' } }), reply as any);

    expect(execute).not.toHaveBeenCalled();
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('createRetryPolicy preserves defaults and returns 201 with the insert id', async () => {
    execute.mockResolvedValueOnce([{ insertId: 8 }]);
    const reply = makeReply();

    await notificationConfig.createRetryPolicyHandler(makeRequest({ body: { policyKey: 'p' } }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toContain('INSERT INTO notification_retry_policies');
    expect(execute.mock.calls[0][1]).toEqual(['p', null, 3, 30000, 1, 300000, 1]);
    expect(reply.__sent.code).toBe(201);
    expect(reply.__sent.body).toEqual({ id: 8 });
  });

  it('deleteRetryPolicy deletes by numeric id and returns 204', async () => {
    const reply = makeReply();

    await notificationConfig.deleteRetryPolicyHandler(makeRequest({ params: { id: '4' } }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe('DELETE FROM notification_retry_policies WHERE id = ?');
    expect(execute.mock.calls[0][1]).toEqual([4]);
    expect(reply.__sent.code).toBe(204);
    expect(reply.__sent.body).toBeUndefined();
  });

  it('getRules keeps the JSON_ARRAYAGG conditions subquery and priority ordering', async () => {
    const reply = makeReply();

    await notificationConfig.getRulesHandler(makeRequest(), reply as any);

    const sql = sqlOf(execute.mock.calls[0]);
    expect(sql).toContain('JSON_ARRAYAGG(JSON_OBJECT');
    expect(sql).toContain('FROM notification_rule_conditions c WHERE c.rule_id = r.id');
    expect(sql).toContain('ORDER BY r.priority, r.id');
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('updateRule writes dynamic columns then replaces conditions in order', async () => {
    const reply = makeReply();

    await notificationConfig.updateRuleHandler(makeRequest({
      params: { id: '3' },
      body: {
        actionData: { a: 1 },
        priority: 5,
        name: 'n',
        conditions: [{ field: 'f', operator: 'eq', value: 'v' }],
      },
    }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'UPDATE notification_rules SET name = ?, priority = ?, action_data = ? WHERE id = ?',
    );
    expect(execute.mock.calls[0][1]).toEqual(['n', 5, '{"a":1}', 3]);
    expect(sqlOf(execute.mock.calls[1])).toBe(
      'DELETE FROM notification_rule_conditions WHERE rule_id = ?',
    );
    expect(execute.mock.calls[1][1]).toEqual([3]);
    expect(sqlOf(execute.mock.calls[2])).toContain(
      'INSERT INTO notification_rule_conditions (rule_id, field, operator, value)',
    );
    expect(execute.mock.calls[2][1]).toEqual([3, 'f', 'eq', 'v']);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('updateRule performs no write for an empty patch', async () => {
    const reply = makeReply();

    await notificationConfig.updateRuleHandler(makeRequest({ params: { id: '3' } }), reply as any);

    expect(execute).not.toHaveBeenCalled();
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('createRule inserts conditions using the generated rule id and returns 201', async () => {
    execute.mockResolvedValueOnce([{ insertId: 21 }]);
    const reply = makeReply();

    await notificationConfig.createRuleHandler(makeRequest({
      body: {
        name: 'n',
        actionData: { x: 1 },
        conditions: [{ field: 'type', operator: 'in', value: 'info' }],
      },
    }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toContain('INSERT INTO notification_rules');
    expect(execute.mock.calls[0][1]).toEqual([
      'n', null, null, null, 1, 100, undefined, '{"x":1}',
    ]);
    expect(execute.mock.calls[1][1]).toEqual([21, 'type', 'in', 'info']);
    expect(reply.__sent.code).toBe(201);
    expect(reply.__sent.body).toEqual({ id: 21 });
  });

  it('deleteRule deletes by numeric id and returns 204', async () => {
    const reply = makeReply();

    await notificationConfig.deleteRuleHandler(makeRequest({ params: { id: '6' } }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe('DELETE FROM notification_rules WHERE id = ?');
    expect(execute.mock.calls[0][1]).toEqual([6]);
    expect(reply.__sent.code).toBe(204);
  });

  it('getProviders lists providers ordered by priority then slug', async () => {
    const reply = makeReply();

    await notificationConfig.getProvidersHandler(makeRequest(), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'SELECT * FROM notification_providers ORDER BY priority, slug',
    );
    expect(reply.__sent.body).toEqual({ data: [] });
  });

  it('updateProvider stringifies object config and coerces booleans and id', async () => {
    const reply = makeReply();

    await notificationConfig.updateProviderHandler(makeRequest({
      params: { id: '2' },
      body: { config: { k: 'v' }, isEnabled: false },
    }), reply as any);

    expect(sqlOf(execute.mock.calls[0])).toBe(
      'UPDATE notification_providers SET is_enabled = ?, config = ? WHERE id = ?',
    );
    expect(execute.mock.calls[0][1]).toEqual([false, '{"k":"v"}', 2]);
    expect(reply.__sent.body).toEqual({ success: true });
  });

  it('propagates repository failures from config reads', async () => {
    execute.mockRejectedValueOnce(new Error('settings unavailable'));
    const reply = makeReply();

    await expect(notificationConfig.getProvidersHandler(makeRequest(), reply as any))
      .rejects.toThrow('settings unavailable');
    expect(reply.__sent.body).toBeUndefined();
  });
});
