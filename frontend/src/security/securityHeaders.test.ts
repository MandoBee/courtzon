import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CZ-017 — CSP asset-origin regression for the frontend image policy.
 * `img-src` must not allow unrestricted https:, must keep the legitimate
 * self-hosted/map origins, and must not allow placehold.co. Other directives
 * must not be weakened.
 */
const conf = readFileSync(resolve(process.cwd(), 'security-headers.conf'), 'utf8');

function directive(name: string): string {
  const csp = conf.match(/Content-Security-Policy "([^"]+)"/i)?.[1] ?? '';
  const part = csp.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name} `));
  expect(part, `directive ${name}`).toBeTruthy();
  return part as string;
}

describe('CZ-017 frontend CSP img-src policy', () => {
  const imgSrc = directive('img-src');
  const tokens = imgSrc.split(/\s+/).slice(1);

  it('does not allow unrestricted https:', () => {
    expect(tokens).not.toContain('https:');
    expect(tokens).not.toContain('http:');
  });

  it('does not allow the placeholder host', () => {
    expect(imgSrc).not.toMatch(/placehold\.co/i);
  });

  it('keeps self, data, blob and the legitimate map-tile origins', () => {
    expect(tokens).toContain("'self'");
    expect(tokens).toContain('data:');
    expect(tokens).toContain('blob:');
    expect(tokens).toContain('https://tile.openstreetmap.org');
    expect(tokens).toContain('https://*.tile.openstreetmap.org');
  });

  it('does not weaken other CSP directives', () => {
    expect(directive('default-src')).toContain("'self'");
    expect(directive('script-src')).toContain("'self'");
    expect(directive('connect-src')).toContain('https://accept.paymob.com');
    expect(directive('frame-src')).toContain('https://accept.paymob.com');
    expect(directive('frame-ancestors')).toContain("'none'");
  });
});
