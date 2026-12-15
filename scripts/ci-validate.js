// CI Pre-Build Validation Script
// Run before every build to catch regressions early.
// Usage: node scripts/ci-validate.js

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const extract = (regex, source) => { const m = source.match(regex); return m ? m[1] : null; };

let errors = 0;
let warnings = 0;

function fail(msg) { console.error(`  FAIL  ${msg}`); errors++; }
function warn(msg) { console.warn(`  WARN  ${msg}`); warnings++; }
function pass(msg) { console.log(`  PASS  ${msg}`); }

// ─── 1. Verify AppLayout wraps all mobile pages ───
console.log('\n1. Mobile Layout Architecture');
const appTsx = readFileSync(join(root, 'frontend', 'src', 'App.tsx'), 'utf-8');

// React Router v6 layout routes are declared as
// `<Route element={<AppLayout />}>…</Route>`, not as a wrapping
// `<AppLayout>…</AppLayout>` JSX pair. Counting Route open/close tags is the
// only way to establish containment; the previous check compared against a
// non-existent `<AppLayout>` string and always passed.
export function findAppLayoutRouteLines(source) {
  const lines = source.split(/\r?\n/);
  const startIndex = lines.findIndex((line) =>
    /<Route\s+element=\{\s*<AppLayout\s*\/>\s*\}\s*>/.test(line),
  );
  if (startIndex < 0) return null;

  function countRouteTags(line) {
    let opens = 0;
    let closes = 0;
    let selfClosing = 0;
    let pos = 0;
    while (pos < line.length) {
      const openIdx = line.indexOf('<Route', pos);
      const closeIdx = line.indexOf('</Route>', pos);
      if (closeIdx !== -1 && (openIdx === -1 || closeIdx < openIdx)) {
        closes++;
        pos = closeIdx + '</Route>'.length;
        continue;
      }
      if (openIdx === -1) break;
      const after = line[openIdx + '<Route'.length];
      const before = line[openIdx - 1] ?? ' ';
      if (/\w/.test(after ?? '') || !/[^\w]/.test(before)) {
        pos = openIdx + '<Route'.length;
        continue;
      }
      let i = openIdx + '<Route'.length;
      let braces = 0;
      let quote = null;
      for (; i < line.length; i++) {
        const c = line[i];
        if (quote) {
          if (c === '\\') { i++; continue; }
          if (c === quote) quote = null;
          continue;
        }
        if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
        if (c === '{') { braces++; continue; }
        if (c === '}') { braces = Math.max(0, braces - 1); continue; }
        if (c === '>' && braces === 0) break;
      }
      const tag = line.slice(openIdx, i + 1);
      opens++;
      if (/\/>\s*$/.test(tag)) selfClosing++;
      pos = i + 1;
    }
    return { opens, closes, selfClosing };
  }

  let depth = 1; // the AppLayout layout route itself
  for (let i = startIndex + 1; i < lines.length; i++) {
    const { opens, closes, selfClosing } = countRouteTags(lines[i]);
    depth += opens - selfClosing - closes;
    if (depth === 0) return { start: startIndex + 1, end: i + 1 };
    if (depth < 0) return null;
  }
  return null;
}

export function findRoutePathLines(source, path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`path=["']${escaped}["']`);
  return source.split(/\r?\n/).flatMap((line, i) => (re.test(line) ? [i + 1] : []));
}

const pagesInside = [
  '/app', '/bookings', '/marketplace', '/matches', '/marketplace/cart',
  '/marketplace/orders', '/profile', '/notifications', '/coaches',
  '/tournaments', '/academies', '/messages',
];
const layoutRange = findAppLayoutRouteLines(appTsx);
for (const path of pagesInside) {
  const declaredLines = findRoutePathLines(appTsx, path);
  if (declaredLines.length === 0) {
    warn(`Route ${path} not found`);
    continue;
  }
  const inside = layoutRange !== null && declaredLines.some((n) => n > layoutRange.start && n < layoutRange.end);
  if (inside) pass(`Route ${path} is inside AppLayout`);
  else fail(`Route ${path} is declared outside the AppLayout route tree`);
}
if (layoutRange) pass(`AppLayout wraps consumer routes (lines ${layoutRange.start}-${layoutRange.end})`);
else fail('AppLayout layout route (<Route element={<AppLayout />}>) not found in frontend/src/App.tsx');

// ─── 2. Verify BottomNav is always rendered ───
console.log('\n2. BottomNav Presence');
const bottomNavTsx = existsSync(join(root, 'frontend', 'src', 'components', 'layout', 'BottomNav.tsx'));
if (bottomNavTsx) {
  pass('BottomNav.tsx exists');
  const bottomNavCode = readFileSync(join(root, 'frontend', 'src', 'components', 'layout', 'BottomNav.tsx'), 'utf-8');
  if (bottomNavCode.includes('z-[60]')) pass('BottomNav has z-[60]');
  else fail('BottomNav missing z-[60]');
} else {
  fail('BottomNav.tsx missing');
}

// ─── 3. Verify notification templates ───
console.log('\n3. Notification Templates');
const tplService = readFileSync(join(root, 'backend', 'src', 'modules', 'notifications', 'application', 'template.service.ts'), 'utf-8');
const requiredTemplates = [
  'match:invitation', 'booking:created', 'payment:completed',
  'system:announcement', 'system:digest', 'security:suspicious-login',
];
for (const tpl of requiredTemplates) {
  if (tplService.includes(`eventName: '${tpl}'`)) pass(`Template ${tpl} exists`);
  else fail(`Template ${tpl} MISSING`);
}

// ─── 4. Verify translation keys exist ───
console.log('\n4. Translation Registry');
const reg = readFileSync(join(root, 'frontend', 'src', 'i18n', 'translation-keys.registry.ts'), 'utf-8');
const criticalKeys = [
  'common.pageNotFound', 'common.backHome', 'landing.contact_email',
  'cart.add_address', 'cart.no_addresses', 'cart.item_unavailable',
  'cart.shipping_info', 'cart.checking_shipping', 'cart.free_shipping',
  'cart.cannot_ship', 'cart.shipping', 'cart.unavailable_sellers_warning',
  'landing.mobile.close_menu', 'landing.mobile.open_menu',
];
for (const key of criticalKeys) {
  if (reg.includes(`'${key}'`)) pass(`Key ${key} registered`);
  else fail(`Key ${key} MISSING from registry`);
}

// ─── 5. Verify eventBus import in booking.service ───
console.log('\n5. Booking Service Event Bus');
const bookingSvc = readFileSync(join(root, 'backend', 'src', 'modules', 'booking', 'application', 'booking.service.ts'), 'utf-8');
// The canonical bus is eventBusV2 (the legacy eventBus import is banned by
// rule 11), so accept that as the emitted-events signal.
if (bookingSvc.includes('eventBusV2')) pass('eventBusV2 imported');
else fail('eventBusV2 not imported in booking.service.ts');

// ─── 6. Verify DB migrations exist ───
console.log('\n6. Database Migrations');
const migrationsDir = join(root, 'database', 'migrations');
const requiredMigrations = [
  '013_notifications_enterprise.sql',
  '014_notification_broadcasts.sql',
  '015_notification_enterprise_platform.sql',
  '016_monitoring_alerts.sql',
];
for (const file of requiredMigrations) {
  if (existsSync(join(migrationsDir, file))) pass(`Migration ${file} exists`);
  else fail(`Migration ${file} MISSING`);
}

// ─── 7. Verify Safe Area Utilities ───
console.log('\n7. Safe Area Handling');
const indexCss = readFileSync(join(root, 'frontend', 'src', 'index.css'), 'utf-8');
if (indexCss.includes('cz-pb-safe')) pass('cz-pb-safe defined');
else fail('cz-pb-safe missing');
if (appTsx.includes('cz-pb-safe')) pass('AppLayout uses cz-pb-safe');
else warn('AppLayout may need cz-pb-safe on main');

// ─── 8. Verify Platform layer has zero SQL and zero infrastructure imports ───
console.log('\n8. Platform Layer Purity');
function walkDir(dir) {
  let results = [];
  const list = readdirSync(dir);
  for (const file of list) {
    const full = join(dir, file);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (!file.startsWith('__tests__') && !file.startsWith('.')) results = results.concat(walkDir(full));
    } else if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
      results.push(full);
    }
  }
  return results;
}
const platformDir = join(root, 'backend', 'src', 'platform');
const platformFiles = existsSync(platformDir) ? walkDir(platformDir) : [];
let platformOk = true;
for (const file of platformFiles) {
  const content = readFileSync(file, 'utf-8');
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.match(/\b(SELECT|INSERT |UPDATE |DELETE |CREATE |ALTER |DROP |TRUNCATE)\b/i)) {
      fail(`Platform SQL detected: ${file.replace(root, '')}:${i + 1}`);
      platformOk = false;
    }
    if (line.match(/from.*['"]\.\.\/database\//) || line.match(/from.*['"]\.\.\/\.\.\/database\//)) {
      fail(`Platform database import: ${file.replace(root, '')}:${i + 1}`);
      platformOk = false;
    }
    if (line.match(/from.*\/(mysql|prisma)['"]/)) {
      fail(`Platform mysql/prisma import: ${file.replace(root, '')}:${i + 1}`);
      platformOk = false;
    }
  }
}
if (platformOk) pass('Platform layer contains zero SQL, zero database imports, zero mysql/prisma');

// ─── 9. Verify Platform depends only on contracts for persistence ───
console.log('\n9. Platform Contract Dependency');
let contractOk = true;
for (const file of platformFiles) {
  const content = readFileSync(file, 'utf-8');
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.match(/from.*modules\//)) {
      fail(`Platform imports module: ${file.replace(root, '')}:${i + 1}`);
      contractOk = false;
    }
    if (line.match(/\.execute\(/) || line.match(/\.query\(/)) {
      fail(`Platform direct DB call: ${file.replace(root, '')}:${i + 1}`);
      contractOk = false;
    }
  }
}
if (contractOk) pass('Platform depends only on contracts (zero module imports, zero direct DB calls)');

// ─── 10. Architecture: No pool.execute outside repositories ───
console.log('\n10. Architecture: SQL must be in repositories only');
const backendSrc = join(root, 'backend', 'src');
const appAndPresFiles = [];
for (const modDir of ['modules']) {
  const p = join(backendSrc, modDir);
  if (!existsSync(p)) continue;
  const allFiles = walkDir(p);
  for (const f of allFiles) {
    if (f.includes('__tests__') || f.includes('.integration.') || f.includes('/repositories/') || f.includes('\\repositories\\') || f.includes('/infrastructure/') || f.includes('\\infrastructure\\')) continue;
    if (f.endsWith('.ts') && !f.endsWith('.d.ts') && (f.includes('/application/') || f.includes('\\application\\') || f.includes('/presentation/') || f.includes('\\presentation\\'))) {
      appAndPresFiles.push(f);
    }
  }
}
// mysql2 calls are frequently generic in TypeScript:
// `pool.query<RowData>(...)`, `this.pool.execute<ResultSetHeader>(...)`.
// Matching only `pool.execute(` / `pool.query(` silently skipped those calls.
export function findDirectSqlCalls(source) {
  const re = /\bpool\s*\.\s*(?:execute|query)\s*(?:<[^<>()]*>)?\s*\(/g;
  const lines = [];
  source.split(/\r?\n/).forEach((line, i) => {
    re.lastIndex = 0;
    if (re.test(line)) lines.push(i + 1);
  });
  return lines;
}

let sqlOK = true;
for (const file of appAndPresFiles) {
  const rel = file.replace(root, '');
  const content = readFileSync(file, 'utf-8');
  for (const lineNo of findDirectSqlCalls(content)) {
    fail(`SQL outside repository: ${rel}:${lineNo}`);
    sqlOK = false;
  }
}
if (sqlOK) pass('All SQL is confined to repositories');

// ─── 11. Architecture: No eventBus imports from modules (use eventBusV2) ───
console.log('\n11. Architecture: Modules must use eventBusV2, not legacy eventBus');
const moduleDirs = walkDir(join(backendSrc, 'modules')).filter(
  f => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.includes('__tests__') && !f.includes('.integration.')
);
let eventBusOK = true;
for (const file of moduleDirs) {
  const content = readFileSync(file, 'utf-8');
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.match(/import.*eventBus.*from.*event-bus\/index/) && !line.includes('eventBusV2')) {
      fail(`Legacy eventBus import: ${file.replace(root, '')}:${i + 1}`);
      eventBusOK = false;
    }
  }
}
if (eventBusOK) pass('All modules use eventBusV2');

// ─── 12. Architecture: No pool.execute in controllers/presentation ───
console.log('\n12. Architecture: Presentation layer must not access DB directly');
const presentationDirs = moduleDirs.filter(f => f.includes('/presentation/') || f.includes('\\presentation\\'));
let presOK = true;
for (const file of presentationDirs) {
  const content = readFileSync(file, 'utf-8');
  if (content.includes('getPool()') || content.includes('pool.execute') || content.includes('pool.query')) {
    fail(`Presentation layer DB access: ${file.replace(root, '')}`);
    presOK = false;
  }
}
if (presOK) pass('Presentation layer has zero DB access');

// ─── 13. Permission keys referenced in backend guards must be registered ───
console.log('\n13. RBAC Guard Key Consistency (backend guards ↔ UI registry)');

// Strip JS/TS comments while preserving string literals and line positions.
// Regex-only scans of raw source otherwise match examples written in comments.
export function stripJsComments(source) {
  let out = '';
  let i = 0;
  let state = 'code';
  while (i < source.length) {
    const c = source[i];
    const n = source[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { out += '  '; i += 2; state = 'line'; continue; }
      if (c === '/' && n === '*') { out += '  '; i += 2; state = 'block'; continue; }
      if (c === "'" || c === '"' || c === '`') { out += c; i++; state = c; continue; }
      out += c; i++; continue;
    }
    if (state === 'line') {
      if (c === '\n' || c === '\r') { out += c; i++; state = 'code'; }
      else { out += ' '; i++; }
      continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { out += '  '; i += 2; state = 'code'; }
      else { out += (c === '\n' || c === '\r') ? c : ' '; i++; }
      continue;
    }
    if (c === '\\') { out += c + (n === undefined ? '' : n); i += 2; continue; }
    if (c === state) { out += c; i++; state = 'code'; continue; }
    out += c; i++;
  }
  return out;
}

// Extract permission keys from real guard calls only: quoted string literals
// inside requirePermission arrays (including multiline/trailing commas) and
// dispatchByPermission string arguments. Comments are ignored.
export function extractGuardKeysFromSource(source) {
  const clean = stripJsComments(source);
  const keys = new Set();
  const arrayRe = /requirePermission\(\[([\s\S]*?)\]\)/g;
  const literalRe = /'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"/g;
  // Keep the original permissive shape: dispatchByPermission('key', { ... })
  // has additional arguments, so do not require a closing parenthesis here.
  const dispatchRe = /dispatchByPermission\(\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = arrayRe.exec(clean)) !== null) {
    literalRe.lastIndex = 0;
    let lm;
    while ((lm = literalRe.exec(m[1])) !== null) {
      const k = (lm[1] ?? lm[2]).trim();
      if (k && /^[\w.-]+$/.test(k)) keys.add(k);
    }
  }
  while ((m = dispatchRe.exec(clean)) !== null) keys.add(m[1]);
  return keys;
}

const registryTs = readFileSync(join(root, 'frontend', 'src', 'permissions', 'registry.ts'), 'utf-8');
const registeredKeys = new Set();
{
  const entryRe = /permissionKey:\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = entryRe.exec(registryTs)) !== null) registeredKeys.add(m[1]);
}
const backendModuleFiles = walkDir(join(root, 'backend', 'src', 'modules')).filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && !f.includes('__tests__') && !f.includes('.integration.'),
);
const guardKeys = new Set();
for (const file of backendModuleFiles) {
  const content = readFileSync(file, 'utf-8');
  for (const k of extractGuardKeysFromSource(content)) guardKeys.add(k);
}
let guardOK = true;
const missingGuardKeys = [...guardKeys].filter((k) => !registeredKeys.has(k)).sort();
if (missingGuardKeys.length === 0) {
  pass(`All ${guardKeys.size} backend guard keys are registered in the UI registry`);
} else {
  for (const k of missingGuardKeys) {
    fail(`Backend guard key "${k}" is NOT registered in frontend/src/permissions/registry.ts`);
    guardOK = false;
  }
}

// ─── 14. Role Template Parity (.ts vs .mjs) ───
console.log('\n14. Role Template Parity (rbac .ts ↔ scripts .mjs)');

// `file://${windowsPath}` is not a valid file URL (it produces
// `file://C:\…` and emits a Vite SSR warning). Convert via the URL helper.
// `pathToFileURL` is platform-specific: on Linux it treats `C:\repo\x` as a
// RELATIVE path and produces `file:///<cwd>/C:%5Crepo%5Cx`, which is invalid for
// a caller (or CI leg) that passes a Windows absolute path. Normalise an
// absolute Windows drive path explicitly so the helper is platform-independent.
export function moduleFileUrl(filePath) {
  if (/^[A-Za-z]:[\\/]/.test(filePath)) {
    const normalized = filePath.replace(/\\/g, '/');
    return `file:///${encodeURI(normalized).replace(/\?/g, '%3F').replace(/#/g, '%23')}`;
  }
  return pathToFileURL(filePath).href;
}

try {
  const mjsPath = join(root, 'backend', 'scripts', 'role-permission-templates.mjs');
  let tsSlugs, mjsSlugs;
  const mjsMod = await import(moduleFileUrl(mjsPath));
  mjsSlugs = mjsMod.TEMPLATE_SLUGS || [];

  // Use dynamic import for .ts via vitest-compatible path, or read .ts content
  const tsContent = readFileSync(join(root, 'backend', 'src', 'modules', 'rbac', 'application', 'role-permission-templates.ts'), 'utf-8');
  // Extract TEMPLATE_SLUGS array entries
  const slugMatch = tsContent.match(/TEMPLATE_SLUGS\s*=\s*\[([\s\S]*?)\];/);
  if (slugMatch) {
    tsSlugs = [...slugMatch[1].matchAll(/'([\w-]+)'/g)].map(m => m[1]);
  } else {
    tsSlugs = [];
  }

  if (tsSlugs.length !== mjsSlugs.length) {
    fail(`TEMPLATE_SLUGS count mismatch: ts=${tsSlugs.length}, mjs=${mjsSlugs.length}`);
  } else if (tsSlugs.sort().join() !== [...mjsSlugs].sort().join()) {
    fail('TEMPLATE_SLUGS entries differ between .ts and .mjs');
    console.log('  ts:', tsSlugs.sort().join(', '));
    console.log('  mjs:', [...mjsSlugs].sort().join(', '));
  } else {
    pass(`TEMPLATE_SLUGS parity: ${tsSlugs.length} slugs match across .ts and .mjs`);
  }

  // Verify critical patterns exist in .ts
  const tsMustHave = ['PLAYER_DENY_KEYS', 'REFEREE_PATTERNS', 'RECEPTIONIST_PATTERNS', 'MASTER_ADMIN_PATTERNS', 'AUDITOR_PATTERNS', 'READ_ONLY_ADMIN_PATTERNS'];
  for (const pattern of tsMustHave) {
    if (!tsContent.includes(pattern)) fail(`.ts file missing required pattern: ${pattern}`);
  }
  if (tsMustHave.every(p => tsContent.includes(p))) pass('All critical template patterns present in .ts');

  // Verify coach lifecycle verbs in coach patterns
  const lifecycleVerbs = ['complete_session', 'confirm_session', 'no_show', 'respond_request', 'start_session'];
  const coachPatternMatch = tsContent.match(/COACH_PATTERNS\s*=\s*\[([\s\S]*?)\];/);
  const coachBlock = coachPatternMatch ? coachPatternMatch[1] : '';
  const hasAllLifecycle = lifecycleVerbs.every(v => coachBlock.includes(v));
  if (!hasAllLifecycle) fail('.ts COACH_PATTERNS missing lifecycle verbs');
  else pass('Coach lifecycle verbs present in .ts COACH_PATTERNS');

  // Verify referee.* NOT in coach patterns
  if (coachBlock.includes('referee')) fail('.ts COACH_PATTERNS still contains referee');
  else pass('referee.* removed from .ts COACH_PATTERNS');

} catch (e) {
  fail(`Template parity check failed: ${e.message}`);
}

// ─── 15. @courtzon/shared governance ───
console.log('\n15. @courtzon/shared Governance');
const sharedRoot = join(root, 'packages', 'shared', 'src');
let sharedOK = true;

// 15a. No framework imports
const frameworkPatterns = [
  "from 'react'", 'from "react"', "from 'fastify'", 'from "fastify"',
  "from 'express'", 'from "express"', "from 'prisma'", 'from "prisma"',
  "from 'socket.io'", 'from "socket.io"', "from 'ioredis'", 'from "ioredis"',
  "from 'mysql'", 'from "mysql"', "from 'pino'", 'from "pino"',
];
function collectTsFiles(dir) {
  const result = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectTsFiles(full));
    else if (entry.isFile() && extname(entry.name) === '.ts') result.push(full);
  }
  return result;
}
const sharedFiles = collectTsFiles(sharedRoot);
for (const file of sharedFiles) {
  const content = readFileSync(file, 'utf-8');
  for (const pattern of frameworkPatterns) {
    if (content.includes(pattern)) {
      fail(`@courtzon/shared: forbidden import ${pattern} in ${file.replace(root, '')}`);
      sharedOK = false;
    }
  }
}
if (sharedOK) pass('@courtzon/shared has zero framework imports');

// 15b. No imports from backend/frontend
let crossOK = true;
for (const file of sharedFiles) {
  const content = readFileSync(file, 'utf-8');
  if (content.includes("from '../backend") || content.includes('from "../backend') ||
      content.includes("from '../frontend") || content.includes('from "../frontend')) {
    fail(`@courtzon/shared: cross-application import in ${file.replace(root, '')}`);
    crossOK = false;
  }
}
if (crossOK) pass('@courtzon/shared has zero cross-application imports');

// 15c. package.json has zero dependencies
const sharedPkg = JSON.parse(readFileSync(join(root, 'packages', 'shared', 'package.json'), 'utf-8'));
const deps = Object.keys(sharedPkg.dependencies || {}).length;
const devDeps = Object.keys(sharedPkg.devDependencies || {}).length;
if (deps > 0 || devDeps > 0) {
  fail(`@courtzon/shared: package.json has ${deps} deps + ${devDeps} devDeps (expected 0)`);
  sharedOK = false;
} else {
  pass('@courtzon/shared package.json has zero dependencies');
}

// ─── Summary ───
console.log(`\n${'='.repeat(50)}`);
console.log(`Validation complete: ${errors} errors, ${warnings} warnings`);
if (errors > 0) {
  console.log('BUILD BLOCKED - fix errors above');
  process.exit(1);
}
console.log('All checks passed');
