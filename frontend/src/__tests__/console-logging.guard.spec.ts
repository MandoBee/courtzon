import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PLF-03 regression guard: runtime frontend source must not ship debug
 * console logging of client payloads, profile PII, payment secrets, or traces.
 */

const here = dirname(fileURLToPath(import.meta.url));
const frontendSrc = resolve(here, '..');

const SENSITIVE_MARKERS = [
  '[Confirm&Pay]',
  '[TRACE][SocketClient]',
  '[TRACE][React]',
  '[profile] submitting form',
  '[profile] update success',
  '[paymob]',
  '[PaymobPixel] init error',
  'ErrorBoundary caught',
  '[FLOW] ▶ PaymobPixelCard',
] as const;

function collectRuntimeSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules' || entry === 'dist') continue;
      out.push(...collectRuntimeSources(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

describe('PLF-03 — frontend runtime console logging is production-safe', () => {
  const sources = collectRuntimeSources(frontendSrc);

  it('contains no runtime console.log/info/debug/warn/error calls', () => {
    const offenders: string[] = [];
    const callPattern = /\bconsole\.(log|info|debug|warn|error)\s*\(/;
    for (const file of sources) {
      const src = readFileSync(file, 'utf8');
      if (callPattern.test(src)) offenders.push(file);
    }
    expect(offenders, `console calls remain: ${offenders.join(', ')}`).toEqual([]);
  });

  it('contains none of the previously shipped sensitive debug markers', () => {
    const offenders: string[] = [];
    for (const file of sources) {
      const src = readFileSync(file, 'utf8');
      for (const marker of SENSITIVE_MARKERS) {
        if (src.includes(marker)) offenders.push(`${file} (${marker})`);
      }
    }
    expect(offenders, `sensitive markers remain: ${offenders.join(', ')}`).toEqual([]);
  });
});
