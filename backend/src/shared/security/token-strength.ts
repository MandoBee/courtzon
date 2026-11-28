/**
 * Shared production token-strength policy.
 *
 * Startup environment validation and runtime security gates must enforce the
 * same minimum. Keeping the policy here prevents a strong token from being
 * required at startup but silently accepted as a weak token at runtime.
 */

const KNOWN_INSECURE_TOKEN_PLACEHOLDERS = new Set([
  'your-metrics-token',
  'your_metrics_token',
  'change-me',
  'changeme',
  'replace-me',
  'replace_me',
  'replace-with-strong-metrics-token',
  'your-metrics-token-here',
  'your-api-docs-token',
  'your_api_docs_token',
  'replace-with-strong-api-docs-token',
  'your-api-docs-token-here',
]);

export const MIN_PRODUCTION_TOKEN_LENGTH = 32;

export function isStrongProductionToken(value: string | undefined): boolean {
  const normalized = value?.trim() ?? '';
  if (normalized === '') return false;
  if (KNOWN_INSECURE_TOKEN_PLACEHOLDERS.has(normalized.toLowerCase())) return false;
  return normalized.length >= MIN_PRODUCTION_TOKEN_LENGTH;
}
