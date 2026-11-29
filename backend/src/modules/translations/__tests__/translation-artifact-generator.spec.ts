// CZ-LIVE-09 — the build-time registry artifact must decode `\uXXXX` escapes.
// The generation script is exercised in an isolated temp directory: no database,
// Docker container, Live environment or committed artifact is touched.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const generator = resolve(here, '../../../../scripts/generate-translation-artifact.js');

const REGISTRY_FIXTURE = String.raw`export const translationKeysRegistry = [
  { key: 'profile.appearance.open_settings', defaultValue: 'Open appearance settings \u2192', moduleSlug: 'profile', elementType: 'link', elementLabel: 'Appearance link' },
];
`;

describe('CZ-LIVE-09 — translation artifact generator', () => {
  it('writes decoded Unicode characters instead of literal escape text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cz-live09-generator-'));
    try {
      const scriptsDir = join(dir, 'scripts');
      mkdirSync(scriptsDir);
      copyFileSync(generator, join(scriptsDir, 'generate-translation-artifact.js'));
      writeFileSync(join(dir, 'registry.ts'), REGISTRY_FIXTURE, 'utf8');

      const stdout = execFileSync(
        process.execPath,
        [join(scriptsDir, 'generate-translation-artifact.js')],
        { cwd: dir, encoding: 'utf8' },
      );
      expect(stdout).toMatch(/with 1 translation keys/);

      const entries = JSON.parse(
        readFileSync(join(dir, 'generated', 'translation-keys.json'), 'utf8'),
      ) as Array<{ key: string; defaultValue: string }>;
      expect(entries).toHaveLength(1);
      expect(entries[0].key).toBe('profile.appearance.open_settings');
      expect(entries[0].defaultValue).toBe('Open appearance settings →');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
