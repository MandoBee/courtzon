import { describe, expect, it } from 'vitest';
import { isProhibitedBrandLogoHost, resolveBrandLogoSrc } from './brandLogo';
import { resolveUploadUrl } from './media';

/**
 * CZ-017 — brand logos must never request third-party placeholder assets.
 * Only self-hosted `/uploads/...` logos resolve to an `img` src; everything
 * else resolves to '' so EntityImage renders the local letter fallback.
 */
describe('CZ-017 brand logo origin policy', () => {
  it('preserves a relative self-hosted upload', () => {
    expect(resolveBrandLogoSrc('/uploads/brands/nike.png')).toBe(resolveUploadUrl('/uploads/brands/nike.png'));
    expect(resolveBrandLogoSrc('uploads/brands/nike.png')).toBe(resolveUploadUrl('/uploads/brands/nike.png'));
  });

  it('preserves an absolute upload served by the current origin', () => {
    const url = `${window.location.protocol}//${window.location.host}/uploads/brands/nike.png`;
    expect(resolveBrandLogoSrc(url)).toBe(url);
  });

  it('returns empty src for missing or blank logos', () => {
    expect(resolveBrandLogoSrc(null)).toBe('');
    expect(resolveBrandLogoSrc(undefined)).toBe('');
    expect(resolveBrandLogoSrc('   ')).toBe('');
  });

  it('rejects the prohibited placeholder host (exact match only)', () => {
    expect(resolveBrandLogoSrc('https://placehold.co/200x80/eee/333?text=Nike')).toBe('');
    expect(resolveBrandLogoSrc('http://www.placehold.co/200x80/eee/333')).toBe('');
    expect(isProhibitedBrandLogoHost('https://placehold.co/x.png?text=A')).toBe(true);
    expect(isProhibitedBrandLogoHost('https://www.placehold.co/x.png')).toBe(true);
  });

  it('never mistakes a deceptive hostname for the prohibited host', () => {
    const deceptive = 'https://placehold.co.attacker.example/uploads/logo.png';
    expect(isProhibitedBrandLogoHost(deceptive)).toBe(false);
    expect(resolveBrandLogoSrc(deceptive)).toBe('');
  });

  it('rejects other third-party absolute URLs, including upload paths on foreign hosts', () => {
    expect(resolveBrandLogoSrc('https://cdn.example.com/acme.png')).toBe('');
    expect(resolveBrandLogoSrc('https://evil.example/uploads/acme.png')).toBe('');
  });

  it('rejects malformed URLs and non-upload paths safely', () => {
    expect(resolveBrandLogoSrc('https://::not-a-url')).toBe('');
    expect(resolveBrandLogoSrc('/images/brand.png')).toBe('');
    expect(resolveBrandLogoSrc('data:image/svg+xml;base64,AAAA')).toBe('');
  });
});
