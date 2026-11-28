import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Request-log URL redaction.
 *
 * Fastify's built-in "incoming request" log serializes `request.url`, and the
 * production onResponse hook logs the same URL. A query-string token must never
 * reach either path. This module is the single sanitizer used by both.
 *
 * Only `token` is treated as credential-bearing here: it is the query key used
 * by the docs/health/metrics guards and the password-reset flow. No request
 * headers (including Authorization) are logged or serialized by this module.
 */

const SENSITIVE_QUERY_KEYS = new Set(['token']);
const REDACTED_QUERY_VALUE = '[REDACTED]';

/**
 * Reject malformed percent escapes, control characters, whitespace, backslashes
 * and fragments. These cannot be parsed reliably, so the full query is dropped
 * instead of risking a raw credential being written to the log.
 */
const MALFORMED_URL_PATTERN = /%(?![0-9A-Fa-f]{2})|[\u0000-\u0020\u007F\\#]/;

function normalizeQueryKey(key: string): string {
  let normalized = key.trim().toLowerCase();

  // URLSearchParams already decodes once. A second/third pass catches
  // double-encoded keys such as `%2574oken` without accepting them as auth.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(normalized);
    } catch {
      break;
    }
    if (decoded === normalized) break;
    normalized = decoded.trim().toLowerCase();
  }

  return normalized;
}

function isSensitiveQueryKey(key: string): boolean {
  return SENSITIVE_QUERY_KEYS.has(normalizeQueryKey(key));
}

export function sanitizeRequestUrl(url: unknown): string {
  if (typeof url !== 'string' || url.length === 0) return '[invalid-url]';

  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) {
    return MALFORMED_URL_PATTERN.test(url) ? '[invalid-url]' : url;
  }

  const path = url.slice(0, queryIndex);
  const rawQuery = url.slice(queryIndex + 1);

  // Fail closed: never emit a raw query string we cannot parse safely.
  if (MALFORMED_URL_PATTERN.test(url)) {
    return `${path}?${REDACTED_QUERY_VALUE}`;
  }

  try {
    // `;` is a legacy separator that URLSearchParams does not split. Treat it
    // as `&` so a token after it is still recognized and redacted.
    const normalizedQuery = rawQuery.replace(/;/g, '&');
    const params = new URLSearchParams(normalizedQuery);
    let redacted = false;

    for (const key of new Set(params.keys())) {
      if (!isSensitiveQueryKey(key)) continue;
      // set() replaces every repeated value for this decoded key.
      params.set(key, REDACTED_QUERY_VALUE);
      redacted = true;
    }

    if (!redacted) return url;
    return `${path}?${params.toString()}`;
  } catch {
    return `${path}?${REDACTED_QUERY_VALUE}`;
  }
}

/** Default Fastify `req` fields, with only the URL sanitized. */
export function redactRequestSerializer(request: FastifyRequest): Record<string, unknown> {
  return {
    method: request.method,
    url: sanitizeRequestUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
  };
}

export const requestLogSerializers = {
  req: redactRequestSerializer,
};

/**
 * Production "request completed" hook, extracted verbatim from app.ts except
 * that the logged URL passes through the shared sanitizer.
 */
export async function requestCompletedHook(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (process.env.NODE_ENV !== 'production') return;

  request.log.info({
    requestId: request.id,
    userId: (request as any).userId,
    method: request.method,
    url: sanitizeRequestUrl(request.url),
    statusCode: reply.statusCode,
    responseTime: reply.elapsedTime,
  }, 'request completed');
}
