// Validator: Notification Architecture
// Ensures every notification producer provides a valid action.route destination.

import { Validator } from './lib/reporter.js';
import { readFile, shortPath, ROOT } from './lib/fs-utils.js';

const NOTIFICATION_ENGINE = ROOT + '/backend/src/modules/notifications/application/notification-engine.ts';

const DISPATCH_CALL = /\b(?:dispatchToUser|dispatchByRole|dispatchByOrg|dispatchToAll|dispatchByBranch|dispatchByUserIdsBulk)\s*\(/g;
const EXEMPT_EVENT_BLOCKS = ['system:announcement', 'notification:broadcast'];

/** Scan from `start` (the opening parenthesis) to its matching close, ignoring strings/comments. */
function findCallEnd(source, start) {
  let depth = 0;
  let quote = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (char === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (char === '\\') {
        i += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return source.length - 1;
}

/** Find the nearest preceding `events: [ ... ]` group for a call. */
function findPrecedingEventBlock(source, callIndex) {
  const before = source.slice(0, callIndex);
  const matches = [...before.matchAll(/events\s*:\s*\[/g)];
  if (matches.length === 0) return '';

  const match = matches[matches.length - 1];
  const open = before.indexOf('[', match.index);
  let depth = 0;
  let quote = null;
  for (let i = open; i < before.length; i += 1) {
    const char = before[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '[') depth += 1;
    if (char === ']') {
      depth -= 1;
      if (depth === 0) return before.slice(match.index, i + 1);
    }
  }
  return before.slice(match.index);
}

/** Pure source scanner, exported for regression tests. */
export function scanNotificationEngineSource(source) {
  const warnings = [];

  for (const match of source.matchAll(DISPATCH_CALL)) {
    const open = source.indexOf('(', match.index);
    const end = findCallEnd(source, open);
    const call = source.slice(match.index, end + 1);
    const eventBlock = findPrecedingEventBlock(source, match.index);
    if (EXEMPT_EVENT_BLOCKS.some((eventName) => eventBlock.includes(eventName))) continue;
    if (/\b(?:route|action)\s*:/.test(call)) continue;

    const line = source.slice(0, match.index).split('\n').length;
    warnings.push(`dispatch call without route/action at line ${line}`);
  }

  return { warnings };
}

export async function validate() {
  const v = new Validator('Notification Architecture');
  const content = readFile(NOTIFICATION_ENGINE);
  if (!content) {
    v.fail('Cannot read notification-engine.ts');
    return v;
  }

  const result = scanNotificationEngineSource(content);
  for (const warning of result.warnings) {
    v.warn(warning, shortPath(NOTIFICATION_ENGINE));
  }

  // No hardcoded screen/route maps in frontend.
  const frontendRoutes = ROOT + '/frontend/src/utils/notificationRoutes.ts';
  const routesContent = readFile(frontendRoutes);
  if (routesContent) {
    if (routesContent.includes('SCREEN_MAP') || routesContent.includes('ROUTE_MAP') || routesContent.includes('routeFromEntityType')) {
      v.fail('Frontend still contains routing maps (SCREEN_MAP/ROUTE_MAP/routeFromEntityType)', shortPath(frontendRoutes));
    }
    if (!routesContent.includes('action?.route') && !routesContent.includes('action.route')) {
      v.warn('Frontend getNotificationRoute may not use action.route', shortPath(frontendRoutes));
    }
  }

  return v;
}
