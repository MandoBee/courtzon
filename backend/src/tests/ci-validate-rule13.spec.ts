// Regression coverage for scripts/ci-validate.js Rule 13 guard-key parsing.
// SAFETY: no DB, network, Docker, Git or Live access. The validator module is
// imported with console output and process.exit neutralised so its own run
// cannot terminate the Vitest worker.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface GuardParser {
  extractGuardKeysFromSource: (source: string) => Set<string>;
  stripJsComments: (source: string) => string;
}

let parser: GuardParser;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  parser = (await import('../../../scripts/ci-validate.js')) as GuardParser;
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe('ci-validate Rule 13 guard-key parser', () => {
  it('ignores requirePermission examples inside line and block comments', () => {
    const source = [
      '// `requirePermission([a, b])` is OR semantics, so',
      '/* requirePermission(["block.fake"]) */',
      "app.get('/x', { preHandler: [requirePermission(['real.key'])] }, h);",
    ].join('\n');

    expect([...parser.extractGuardKeysFromSource(source)].sort()).toEqual(['real.key']);
  });

  it('extracts only quoted string literals as permission keys', () => {
    const source = "requirePermission([a, b, 'one.key', \"two.key\"]);";

    expect([...parser.extractGuardKeysFromSource(source)].sort()).toEqual([
      'one.key',
      'two.key',
    ]);
  });

  it('supports multiline requirePermission arrays', () => {
    const source = [
      'requirePermission([',
      "  'multi.one',",
      "  'multi.two',",
      ']);',
    ].join('\n');

    expect([...parser.extractGuardKeysFromSource(source)].sort()).toEqual([
      'multi.one',
      'multi.two',
    ]);
  });

  it('preserves dispatchByPermission string argument extraction', () => {
    const source = [
      "dispatchByPermission('permission.key');",
      "dispatchByPermission('permission.with.args', { eventName, categorySlug, data });",
    ].join('\n');

    expect([...parser.extractGuardKeysFromSource(source)].sort()).toEqual([
      'permission.key',
      'permission.with.args',
    ]);
  });

  it('tolerates trailing commas without producing extra keys', () => {
    const source = "requirePermission(['tail.one', 'tail.two',]);";

    expect([...parser.extractGuardKeysFromSource(source)].sort()).toEqual([
      'tail.one',
      'tail.two',
    ]);
  });

  it('keeps every real permission key in the accounting routes file', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../modules/accounting/presentation/accounting.routes.ts', import.meta.url)),
      'utf-8',
    );
    const keys = parser.extractGuardKeysFromSource(source);
    const expected = [
      'accounting.dashboard',
      'accounting.coa.view',
      'accounting.coa.manage',
      'accounting.templates.view',
      'accounting.templates.manage',
      'accounting.periods.view',
      'accounting.periods.manage',
      'accounting.year-close.view',
      'accounting.year-close.manage',
      'accounting.year-close.reopen',
      'accounting.tax-report.view',
      'accounting.gl.view',
      'accounting.journal.create',
      'accounting.journal.view',
    ];

    for (const key of expected) expect(keys.has(key)).toBe(true);
    expect(keys.has('a')).toBe(false);
    expect(keys.has('b')).toBe(false);
    expect(keys.size).toBeGreaterThanOrEqual(expected.length);
  });
});
