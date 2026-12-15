// Validator: EventBus Architecture
// Ensures domain events are only emitted through EventBus, not via direct Socket.IO
// or other side-channel communication.

import { Validator } from './lib/reporter.js';
import { collectFiles, readFile, shortPath, ROOT } from './lib/fs-utils.js';

const BACKEND_SRC = ROOT + '/backend/src';

const SOCKET_IO_IMPORT = /(?:from\s+|require\()\s*['"](?:socket\.io|socket\.io-client)['"]/;

/**
 * True direct Socket.IO calls. Deliberately does NOT match a domain object's
 * `this.emit(...)` method: several services expose a local `emit` helper that
 * forwards to EventBusV2, and the previous validator incorrectly treated every
 * `.emit(` occurrence as a Socket.IO emit.
 */
const DIRECT_SOCKET_PATTERNS = [
  /\b(?:io|socketIo)\s*\.\s*(?:to|emit|in|of)\s*\(/,
  /\bsocket\s*\.\s*(?:to|emit|in|of)\s*\(/,
  /\b(?:server|namespace|nsp)\s*\.\s*to\s*\(/,
];

const EVENT_BUS_IMPORT = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;

/** Pure source scanner, exported for regression tests. */
export function scanEventBusSource(relativePath, content) {
  const normalized = String(relativePath).replace(/\\/g, '/');
  const warnings = [];
  const errors = [];
  const isRealtimeModule = normalized.includes('/realtime/') || normalized.includes('/socket-');
  const isEventBusModule = normalized.includes('/shared/event-bus/');

  if (!isRealtimeModule && !isEventBusModule) {
    if (SOCKET_IO_IMPORT.test(content)) {
      errors.push('Direct Socket.IO import outside the realtime module');
    }

    const lines = content.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      if (line.includes('eventBusV2')) continue;
      if (!DIRECT_SOCKET_PATTERNS.some((pattern) => pattern.test(line))) continue;
      warnings.push('Possible direct Socket.IO usage outside realtime module');
      break;
    }
  }

  if (content.includes('eventBusV2.emit(') && !isEventBusModule) {
    const importSpecifiers = [...content.matchAll(EVENT_BUS_IMPORT)]
      .map((match) => match[1])
      .filter((specifier) => specifier.includes('event-bus') || specifier.includes('@courtzon/shared'));
    if (importSpecifiers.length === 0) {
      warnings.push('eventBusV2 used but no shared event-bus import was found');
    }
  }

  return { warnings, errors };
}

export async function validate() {
  const v = new Validator('EventBus Architecture');

  const files = collectFiles(BACKEND_SRC, (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'));
  for (const file of files) {
    const result = scanEventBusSource(shortPath(file), readFile(file));
    for (const message of result.errors) v.fail(message, shortPath(file));
    for (const message of result.warnings) v.warn(message, shortPath(file));
  }

  // Notification engine must subscribe via eventBusV2.on().
  const notificationFiles = collectFiles(
    BACKEND_SRC + '/modules/notifications',
    (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'),
  );
  const notificationUsesEventBus = notificationFiles.some((file) =>
    readFile(file).includes('eventBusV2.on('),
  );
  if (!notificationUsesEventBus) {
    v.fail('Notification engine does not subscribe via eventBusV2.on()');
  }

  return v;
}
