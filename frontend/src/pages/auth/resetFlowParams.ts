/**
 * PLF-01 helpers for password-reset navigation.
 *
 * Reset credentials and emails are carried in the URL fragment (`#token=...`,
 * `#email=...`) so they are never transmitted to the server or written into
 * access logs. Legacy query-string links remain readable for compatibility.
 */

function readParam(hash: string, search: string, key: string): string {
  const rawHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const fromHash = new URLSearchParams(rawHash).get(key);
  if (fromHash) return fromHash;
  return new URLSearchParams(search).get(key) || '';
}

export function readResetToken(hash: string, search: string): string {
  return readParam(hash, search, 'token');
}

export function readResetEmail(hash: string, search: string): string {
  return readParam(hash, search, 'email');
}

export function resetPasswordPath(token: string): string {
  return `/reset-password#token=${encodeURIComponent(token)}`;
}

export function temporaryResetPath(email: string): string {
  return `/temporary-reset-password#email=${encodeURIComponent(email)}`;
}
