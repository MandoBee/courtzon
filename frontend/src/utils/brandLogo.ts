import { resolveUploadUrl } from './media';

/**
 * CZ-017 — Brands logo origin policy.
 *
 * Brand logos are self-hosted: only `/uploads/...` assets served by the app or
 * its configured API origin are rendered. Placeholder services and any other
 * third-party absolute URL resolve to an empty src so `EntityImage` renders its
 * deterministic letter fallback and issues NO network request.
 */
const PROHIBITED_LOGO_HOSTS = new Set(['placehold.co', 'www.placehold.co']);

function parseAbsolute(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function allowedUploadHosts(): Set<string> {
  const hosts = new Set<string>();
  if (typeof window !== 'undefined' && window.location?.hostname) {
    hosts.add(window.location.hostname.toLowerCase());
  }
  const apiBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (apiBase) {
    try {
      hosts.add(new URL(apiBase).hostname.toLowerCase());
    } catch {
      /* ignore malformed build-time base */
    }
  }
  return hosts;
}

/**
 * True only for an exact prohibited placeholder host. Substring matching is
 * intentionally avoided so `placehold.co.attacker.example` is never treated as
 * the prohibited host (it is rejected separately as a non-uploaded asset).
 */
export function isProhibitedBrandLogoHost(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const parsed = parseAbsolute(trimmed);
  if (!parsed) return false;
  return PROHIBITED_LOGO_HOSTS.has(parsed.hostname.toLowerCase());
}

/**
 * Resolve a brand logo URL to a safe `img` src.
 * - `''` means "use the local fallback" (no network request).
 * - Uploaded assets keep working through the shared upload resolver.
 */
export function resolveBrandLogoSrc(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = parseAbsolute(trimmed);
    if (!parsed) return '';
    const host = parsed.hostname.toLowerCase();
    if (PROHIBITED_LOGO_HOSTS.has(host)) return '';
    if (!parsed.pathname.startsWith('/uploads/')) return '';
    if (!allowedUploadHosts().has(host)) return '';
    return resolveUploadUrl(parsed.toString());
  }

  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!path.startsWith('/uploads/')) return '';
  return resolveUploadUrl(path);
}
