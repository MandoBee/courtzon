/**
 * Regression tests for the Notification Architecture validator.
 *
 * The validator must not report the two intentionally exempt event groups
 * (`system:announcement`, `notification:broadcast`) and must still catch a real
 * dispatch that has neither `route` nor `action`.
 *
 * Run with: node --test scripts/architecture/__tests__/validate-notification-architecture.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { scanNotificationEngineSource } from '../validate-notification-architecture.js';

test('system:announcement dispatch calls are exempt', () => {
  const source = `
    {
      events: ['system:announcement'],
      handler: async () => {
        await dispatchByRole('admin', { eventName: 'system:announcement', data: {} });
        await dispatchToAll({ eventName: 'system:announcement', data: {} });
      },
    }
  `;
  assert.deepEqual(scanNotificationEngineSource(source).warnings, []);
});

test('notification:broadcast dispatch calls are exempt even when action is in a local options object', () => {
  const source = `
    {
      events: ['notification:broadcast'],
      handler: async () => {
        const options = { eventName: 'system:announcement', action: data.payload.action };
        switch (data.target.scope) {
          case 'all': await dispatchToAll(options); break;
          case 'role': await dispatchByRole(data.target.roleSlug, options); break;
        }
      },
    }
  `;
  assert.deepEqual(scanNotificationEngineSource(source).warnings, []);
});

test('a normal dispatch with route is accepted', () => {
  const source = `
    {
      events: ['booking:created'],
      handler: async () => {
        await dispatchToUser({ userId: 1, route: '/bookings/1' });
      },
    }
  `;
  assert.deepEqual(scanNotificationEngineSource(source).warnings, []);
});

test('a normal dispatch with neither route nor action is warned', () => {
  const source = `
    {
      events: ['booking:created'],
      handler: async () => {
        await dispatchToUser({ userId: 1, eventName: 'booking:created' });
      },
    }
  `;
  const warnings = scanNotificationEngineSource(source).warnings;
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /without route\/action/);
});
