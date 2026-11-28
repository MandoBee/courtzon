// ============================================================================
// CZ-022 — startup dependency-map contract (STATIC FILE INSPECTION ONLY).
//
// No application import, no database connection, no Docker command. These
// assertions lock the import boundaries that make the zero-DB guarantee real:
// diagnostic mode can only reach a server whose import graph has no DB module.
// ============================================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendSrc = resolve(__dirname, '..');
const read = (relativePath: string): string =>
  readFileSync(resolve(backendSrc, relativePath), 'utf8');
const firstImport = (source: string): string => source.match(/^import\s.+$/m)?.[0] ?? '';

// Extract module specifiers from both single- and multi-line import statements.
const importSpecifiers = (source: string): string[] => {
  const specs: string[] = [];
  const fromRe = /from\s+['"]([^'"]+)['"]/g;
  const bareRe = /import\s+['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = fromRe.exec(source))) specs.push(match[1]);
  while ((match = bareRe.exec(source))) specs.push(match[1]);
  return specs;
};

describe('server.ts — dependency-light dispatcher', () => {
  const source = read('server.ts');

  it('has exactly one static import and it is the pure flag module', () => {
    const imports = source.match(/^import\s.+$/gm) ?? [];
    expect(imports).toHaveLength(1);
    expect(imports[0]).toContain('./config/no-db-mode.js');
  });

  it('checks the flag BEFORE either runtime is dynamically imported', () => {
    const flagIdx = source.indexOf('isNoDbMode()');
    const diagnosticIdx = source.indexOf("import('./diagnostic-server.js')");
    const normalIdx = source.indexOf("import('./normal-server.js')");
    expect(flagIdx).toBeGreaterThanOrEqual(0);
    expect(diagnosticIdx).toBeGreaterThan(flagIdx);
    expect(normalIdx).toBeGreaterThan(diagnosticIdx);
  });

  it('never statically imports the normal application runtime', () => {
    expect(source).not.toMatch(/^import\s.*app\.js/m);
    expect(source).not.toContain('database/mysql');
    expect(source).not.toContain('startup-validator');
    expect(source).not.toContain('outbox-poller');
  });
});

describe('normal-server.ts — normal runtime stays intact but is guarded', () => {
  const source = read('normal-server.ts');

  it('imports the no-DB guard before any other module', () => {
    expect(firstImport(source)).toContain('no-db-mode-app-guard.js');
  });

  it('still contains every previously identified startup DB path', () => {
    for (const marker of [
      'loadFeatureFlags()',
      'validateDatabaseSchema()',
      'translationsService.syncKeysFromRegistry()',
      'startWorker(\'default\')',
      'setupRealtime(app)',
      'seedTemplates()',
      'notificationEngine.start()',
      'new OutboxPoller(',
      'outboxPoller.start()',
      'queueService.add(',
    ]) {
      expect(source, `missing normal startup path: ${marker}`).toContain(marker);
    }
  });

  it('exports the normal bootstrap and no longer self-invokes', () => {
    expect(source).toContain('export async function startNormalServer');
    expect(source).not.toContain('\nbootstrap();');
  });
});

describe('diagnostic-server.ts — minimal import graph', () => {
  const source = read('diagnostic-server.ts');
  const imports = importSpecifiers(source).join('\n');

  it('imports only Fastify, the pure flag module and the pure diagnostic health module', () => {
    expect(imports).toContain('fastify');
    expect(imports).toContain('./config/no-db-mode.js');
    expect(imports).toContain('./infrastructure/health/diagnostic-health.service.js');
  });

  it('contains no database, queue, worker, realtime or business-module import', () => {
    const forbidden = [
      'app.js', 'mysql', 'config/env', 'database', 'queue', 'worker',
      'outbox', 'startup-validator', 'feature-flags', 'translation',
      'template.service', 'realtime', 'notificationEngine', 'getPool',
      'createPool', 'seed', 'migrat',
    ];
    for (const needle of forbidden) {
      expect(imports.toLowerCase(), `forbidden diagnostic import: ${needle}`).not.toContain(needle.toLowerCase());
    }
  });
});

describe('app.ts / health.service.ts / mysql.ts — defense in depth', () => {
  it('app.ts is guarded before its first DB-dependent import', () => {
    expect(firstImport(read('app.ts'))).toContain('no-db-mode-app-guard.js');
  });

  it('readiness does not report ready in diagnostic mode', () => {
    const source = read('infrastructure/health/routes.ts');
    expect(source).toContain('isDiagnosticHealthStatus(result)');
    expect(source).toContain("const ok = result.status !== 'down' && !diagnostic;");
    expect(source).toContain('...(diagnostic ? { mode: result.mode } : {})');
    expect(source).toContain('...(ok ? {} : { ready: false })');
  });

  it('health.service.ts branches before using the pool', () => {
    const source = read('infrastructure/health/health.service.ts');
    expect(source).toContain('return getDiagnosticHealth();');
    expect(source).toContain("status: 'disabled'");
    expect((source.match(/if \(isNoDbMode\(\)\) \{/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('mysql.ts guards pool creation, pool acquisition and connection acquisition', () => {
    const source = read('database/mysql.ts');
    expect(source).toMatch(/export function createPool[\s\S]*?assertNotNoDbMode\('creating a MySQL pool'\)/);
    expect(source).toMatch(/export function getPool[\s\S]*?assertNotNoDbMode\('acquiring the MySQL pool'\)/);
    expect(source).toMatch(/export async function acquireConnection[\s\S]*?assertNotNoDbMode\('acquiring a MySQL connection'\)/);
  });
});

describe('docker-entrypoint.sh — diagnostic dispatch contract', () => {
  const source = read('../docker-entrypoint.sh');
  const dispatcherSource = read('server.ts');
  const diagnosticSource = read('diagnostic-server.ts');
  const flagSource = read('config/no-db-mode.ts');

  const diagnosticBranch = (): string => {
    const start = source.indexOf('if [ "${COURTZON_NO_DB_MODE:-0}" = "1" ]; then');
    expect(start).toBeGreaterThanOrEqual(0);
    const end = source.indexOf('\nfi', start);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  };

  it('invokes /app/dist/server.js from the diagnostic branch', () => {
    expect(diagnosticBranch()).toContain(
      'exec su-exec appuser:appgroup node /app/dist/server.js',
    );
  });

  it('never directly invokes /app/dist/diagnostic-server.js', () => {
    expect(diagnosticBranch()).not.toContain('/app/dist/diagnostic-server.js');
    expect(source).not.toContain('node /app/dist/diagnostic-server.js');
  });

  it('keeps the normal startup branch unchanged', () => {
    expect(source).toContain('echo "Starting backend as appuser..."');
    expect(source).toContain('exec su-exec appuser:appgroup "$@"');
    expect(source.trimEnd().endsWith('exec su-exec appuser:appgroup "$@"')).toBe(true);
  });

  it('leaves dispatch responsibility in the server.js dispatcher', () => {
    expect(dispatcherSource).toContain('if (isNoDbMode())');
    expect(dispatcherSource).toContain("import('./diagnostic-server.js')");
    expect(dispatcherSource).toContain("import('./normal-server.js')");
    expect(diagnosticSource).toContain('export async function startDiagnosticServer');
    // The diagnostic module must export the starter, not call it at load time.
    expect(diagnosticSource).not.toMatch(/^\s*startDiagnosticServer\(\)\s*;/m);
    expect(diagnosticBranch()).toContain('/app/dist/server.js');
  });

  it('preserves the exact-value diagnostic flag contract', () => {
    expect(source).toContain('if [ "${COURTZON_NO_DB_MODE:-0}" = "1" ]; then');
    expect(flagSource).toContain("export const NO_DB_MODE_ENABLED_VALUE = '1';");
    expect(flagSource).toContain('env[NO_DB_MODE_ENV_VAR] === NO_DB_MODE_ENABLED_VALUE');
  });

  it('branches before shell libs, waits, table count, imports, migrations and sync', () => {
    const flagIdx = source.indexOf('COURTZON_NO_DB_MODE');
    expect(flagIdx).toBeGreaterThanOrEqual(0);
    for (const marker of [
      '. /app/scripts/migration-guard.sh',
      '. /app/scripts/db-tls.sh',
      'Waiting for MySQL',
      'nc -z "$DB_HOST" "$DB_PORT"',
      'Checking database state...',
      'information_schema.TABLES',
      'importing baseline schema',
      'node /app/scripts/migrate.js',
      'sync-role-permissions.mjs',
    ]) {
      const idx = source.indexOf(marker);
      expect(idx, `marker missing: ${marker}`).toBeGreaterThanOrEqual(0);
      expect(flagIdx, `flag must precede: ${marker}`).toBeLessThan(idx);
    }
  });
});
