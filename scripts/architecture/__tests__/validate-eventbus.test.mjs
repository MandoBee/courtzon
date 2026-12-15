/**
 * Regression tests for the EventBus validator.
 *
 * The validator must distinguish a domain service's local `this.emit(...)`
 * helper (which forwards to EventBusV2) from an actual Socket.IO emit, and it
 * must accept every supported import style (static, dynamic, relative or shared
 * package) without hiding a genuinely missing import.
 *
 * Run with: node --test scripts/architecture/__tests__/validate-eventbus.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { scanEventBusSource } from '../validate-eventbus.js';

test('a domain service using this.emit is not reported as Socket.IO', () => {
  const result = scanEventBusSource(
    'backend/src/modules/tournaments/application/match-schedule.service.ts',
    [
      "import { eventBusV2 } from '../../../shared/event-bus/index.js';",
      'async emit(name, payload) { await this.emit(name, payload); }',
      "await this.emit('tournament:schedule-updated', { id: 1 });",
    ].join('\n'),
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test('a direct Socket.IO import outside realtime fails', () => {
  const result = scanEventBusSource(
    'backend/src/modules/example/application/example.service.ts',
    "import { io } from 'socket.io';",
  );
  assert.match(result.errors.join('\n'), /Direct Socket\.IO import/);
});

test('a direct socket.emit outside realtime is warned', () => {
  const result = scanEventBusSource(
    'backend/src/modules/example/application/example.service.ts',
    "socket.emit('event', { id: 1 });",
  );
  assert.match(result.warnings.join('\n'), /direct Socket\.IO usage/i);
});

test('dynamic import of the shared event bus satisfies the import contract', () => {
  const result = scanEventBusSource(
    'backend/src/modules/academy/application/academy-confirmation.service.ts',
    [
      "const { eventBusV2 } = await import('../../../shared/event-bus/event-bus.v2.js');",
      "eventBusV2.emit('academy:payment-acknowledged', { id: 1 });",
    ].join('\n'),
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test('an eventBusV2 emit without any event-bus import is warned', () => {
  const result = scanEventBusSource(
    'backend/src/modules/example/application/example.service.ts',
    "eventBusV2.emit('event', { id: 1 });",
  );
  assert.match(result.warnings.join('\n'), /no shared event-bus import/);
});

test('the realtime module is exempt from the direct-socket rule', () => {
  const result = scanEventBusSource(
    'backend/src/realtime/index.ts',
    "import { io } from 'socket.io';\nio.emit('event', {});",
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});
