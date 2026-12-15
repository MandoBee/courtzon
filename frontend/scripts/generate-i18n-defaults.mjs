#!/usr/bin/env node
/**
 * Generates the compact runtime translation-defaults module from the canonical
 * translation-keys registry.
 *
 * Why: frontend/src/i18n/index.ts only needs key -> defaultValue strings at
 * runtime. Importing the full `translationKeysRegistry` array (key,
 * defaultValue, moduleSlug, elementType, elementLabel, componentPath for
 * ~2,900 entries) pulled the entire registry metadata (~440 KB chunk) into
 * every page's initial JS. The generated module keeps the same EN defaults and
 * AR overrides without the metadata.
 *
 * The canonical registry remains unchanged — backend/scripts/sync-translation-keys.js
 * and registry tests still read it.
 *
 * Usage:
 *   node scripts/generate-i18n-defaults.mjs          # write generated module
 *   node scripts/generate-i18n-defaults.mjs --check  # verify it is up to date
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REGISTRY_PATH = join(__dirname, '..', 'src', 'i18n', 'translation-keys.registry.ts');
const OUTPUT_PATH = join(__dirname, '..', 'src', 'i18n', 'translation-defaults.generated.ts');

const source = readFileSync(REGISTRY_PATH, 'utf8');
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: 'translation-keys.registry.ts',
}).outputText;

if (!transpiled || !transpiled.includes('getRegistryDefaultsMap')) {
  throw new Error('translation-keys.registry.ts transpile did not produce getRegistryDefaultsMap');
}

const mod = await import(
  `data:text/javascript;base64,${Buffer.from(transpiled, 'utf8').toString('base64')}`
);
if (typeof mod.getRegistryDefaultsMap !== 'function') {
  throw new Error('translation-keys.registry.ts does not export getRegistryDefaultsMap');
}

const en = mod.getRegistryDefaultsMap('en');
const ar = mod.getRegistryDefaultsMap('ar');
const overrides = {};
for (const [key, value] of Object.entries(ar)) {
  if (en[key] !== value) overrides[key] = value;
}

const generated = `// AUTO-GENERATED FILE - do not edit by hand.
// Source: frontend/src/i18n/translation-keys.registry.ts
// Regenerate: cd frontend && npm run i18n:defaults
//
// Compact runtime translation defaults (key -> English defaultValue and Arabic
// overrides). The full registry (with moduleSlug/elementType/elementLabel and
// componentPath metadata) stays the canonical source for sync/tests but is not
// bundled into the initial runtime chunk.

export const EN_TRANSLATION_DEFAULTS: Record<string, string> = ${JSON.stringify(en)};

export const AR_TRANSLATION_OVERRIDES: Record<string, string> = ${JSON.stringify(overrides)};

/** Locale defaults matching getRegistryDefaultsMap(locale) in the registry module. */
export function getGeneratedLocaleDefaults(locale = 'en'): Record<string, string> {
  const useArabic = locale.toLowerCase().startsWith('ar');
  if (!useArabic) return EN_TRANSLATION_DEFAULTS;
  return { ...EN_TRANSLATION_DEFAULTS, ...AR_TRANSLATION_OVERRIDES };
}
`;

if (process.argv.includes('--check')) {
  const current = existsSync(OUTPUT_PATH) ? readFileSync(OUTPUT_PATH, 'utf8') : '';
  if (current !== generated) {
    console.error('translation-defaults.generated.ts is out of date; run `npm run i18n:defaults`');
    process.exit(1);
  }
  console.log(
    `OK generated defaults match registry (${Object.keys(en).length} keys, ${Object.keys(overrides).length} Arabic overrides)`,
  );
} else {
  writeFileSync(OUTPUT_PATH, generated, 'utf8');
  console.log(
    `Wrote ${OUTPUT_PATH} (${Object.keys(en).length} keys, ${Object.keys(overrides).length} Arabic overrides, ${generated.length} bytes)`,
  );
}
