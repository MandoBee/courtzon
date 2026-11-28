// Regression coverage for scripts/ci-validate.js Rules 1 and 10.
// SAFETY: no DB, network, Docker, Git or Live access. The validator module is
// imported with console output and process.exit neutralised so its own run
// cannot terminate the Vitest worker.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface ValidatorHelpers {
  findAppLayoutRouteLines: (source: string) => { start: number; end: number } | null;
  findRoutePathLines: (source: string, path: string) => number[];
  findDirectSqlCalls: (source: string) => number[];
  moduleFileUrl: (filePath: string) => string;
}

let validator: ValidatorHelpers;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  validator = (await import('../../../scripts/ci-validate.js')) as ValidatorHelpers;
});

afterAll(() => {
  vi.restoreAllMocks();
});

const layoutSource = [
  '<Routes>',
  '  <Route element={<ProtectedRoute />}>',
  '    <Route element={<AppLayout />}>',
  '      <Route path="/app" element={<App />} />',
  "      <Route path='/messages' element={<FeatureFlagGuard flag=\"x\"><Messages /></FeatureFlagGuard>} />",
  '    </Route>',
  '  </Route>',
  '</Routes>',
].join('\n');

describe('ci-validate Rule 1 — AppLayout route containment', () => {
  it('locates the AppLayout layout route and its matching closing Route', () => {
    expect(validator.findAppLayoutRouteLines(layoutSource)).toEqual({ start: 3, end: 6 });
  });

  it('finds both quoted forms of a route path', () => {
    expect(validator.findRoutePathLines(layoutSource, '/app')).toEqual([4]);
    expect(validator.findRoutePathLines(layoutSource, '/messages')).toEqual([5]);
  });

  it('does not treat a prefix or partial path as a match', () => {
    expect(validator.findRoutePathLines(layoutSource, '/mess')).toEqual([]);
  });

  it('detects a consumer route declared outside the layout route', () => {
    const source = [
      '<Route path="/app" element={<App />} />',
      '<Route element={<AppLayout />}>',
      '  <Route path="/bookings" element={<Bookings />} />',
      '</Route>',
    ].join('\n');
    const range = validator.findAppLayoutRouteLines(source);
    expect(range).toEqual({ start: 2, end: 4 });
    expect(validator.findRoutePathLines(source, '/app').every((line) => line <= range!.start)).toBe(true);
    expect(validator.findRoutePathLines(source, '/bookings').some((line) => line > range!.start && line < range!.end)).toBe(true);
  });

  it('returns null when no React Router AppLayout layout route exists', () => {
    expect(validator.findAppLayoutRouteLines('<AppLayout><Route path="/app" /></AppLayout>')).toBeNull();
  });

  it('keeps every critical consumer route inside the real AppLayout route', () => {
    const app = readFileSync(
      fileURLToPath(new URL('../../../frontend/src/App.tsx', import.meta.url)),
      'utf-8',
    );
    const range = validator.findAppLayoutRouteLines(app);
    expect(range).not.toBeNull();
    const critical = [
      '/app', '/bookings', '/marketplace', '/matches', '/marketplace/cart',
      '/marketplace/orders', '/profile', '/notifications', '/coaches',
      '/tournaments', '/academies', '/messages',
    ];
    for (const path of critical) {
      const lines = validator.findRoutePathLines(app, path);
      expect(lines.length, `route ${path} must be declared`).toBeGreaterThan(0);
      expect(lines.some((line) => line > range!.start && line < range!.end), `route ${path} must be inside AppLayout`).toBe(true);
    }
  });
});

describe('ci-validate Rule 10 — generic-aware direct SQL detection', () => {
  it('detects plain mysql2 calls', () => {
    expect(validator.findDirectSqlCalls('const [rows] = await pool.execute(`SELECT 1`);')).toEqual([1]);
    expect(validator.findDirectSqlCalls('await pool.query("SELECT 1");')).toEqual([1]);
  });

  it('detects TypeScript generic calls that the old regex skipped', () => {
    const source = [
      'const [a] = await pool.query<RowData>(`SELECT 1`);',
      'const [b] = await this.pool.execute<RowDataPacket[]>(`SELECT 2`);',
      'const [c] = await pool.execute<mysql.ResultSetHeader>(`UPDATE t SET x = 1`);',
    ].join('\n');
    expect(validator.findDirectSqlCalls(source)).toEqual([1, 2, 3]);
  });

  it('detects generics separated by whitespace', () => {
    expect(validator.findDirectSqlCalls('await pool.query <RowData> (`SELECT 1`);')).toEqual([1]);
  });

  it('does not match unrelated identifiers', () => {
    expect(validator.findDirectSqlCalls('await otherPool.query(`SELECT 1`);')).toEqual([]);
    expect(validator.findDirectSqlCalls('await repository.find(`SELECT 1`);')).toEqual([]);
  });

  it('confirms the real BI presentation controller has zero direct SQL calls', () => {
    const controller = readFileSync(
      fileURLToPath(new URL('../modules/bi/presentation/bi.controller.ts', import.meta.url)),
      'utf-8',
    );
    expect(validator.findDirectSqlCalls(controller)).toHaveLength(0);
    expect(controller).not.toContain('pool.query<RowData>(');
  });
});

describe('ci-validate Rule 14 — portable dynamic import URL', () => {
  it('builds a valid file URL from a Windows absolute path', () => {
    expect(validator.moduleFileUrl('C:\\repo\\scripts\\role-permission-templates.mjs')).toBe(
      'file:///C:/repo/scripts/role-permission-templates.mjs',
    );
  });

  it('imports the real role template module through the helper', async () => {
    const url = validator.moduleFileUrl(
      fileURLToPath(new URL('../../scripts/role-permission-templates.mjs', import.meta.url)),
    );
    const mod = (await import(/* @vite-ignore */ url)) as { TEMPLATE_SLUGS: string[] };
    expect(Array.isArray(mod.TEMPLATE_SLUGS)).toBe(true);
    expect(mod.TEMPLATE_SLUGS.length).toBeGreaterThan(0);
  });
});
