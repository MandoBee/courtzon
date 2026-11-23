import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, ValidationError } from '../../../shared/errors/app-error.js';
import { IdentityVerificationParamsSchema } from './rbac.dto.js';

/**
 * C8-R2 one-time identity verification target guard.
 *
 * Runs only after authentication and strict Platform Admin authorization.
 * Unsupported IDs are rejected here, before any target-user query.
 */
const ALLOWED_TARGET_USER_IDS = new Set(['176', '177', '179']);
const INVALID_REQUEST_MESSAGE = 'Invalid verification request';
const UNAVAILABLE_TARGET_MESSAGE = 'Verification target not available';

function hasRequestBody(request: FastifyRequest): boolean {
  const contentLength = Number(request.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > 0) return true;
  if (request.headers['transfer-encoding']) return true;

  const body = (request as any).body;
  if (typeof body === 'string') return body.length > 0;
  if (body !== undefined && body !== null && typeof body === 'object') {
    return Object.keys(body as Record<string, unknown>).length > 0;
  }
  return body !== undefined && body !== null;
}

export async function requireIdentityVerificationTarget(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  const query = (request.query ?? {}) as Record<string, unknown>;
  if (Object.keys(query).length > 0 || hasRequestBody(request)) {
    throw new ValidationError(INVALID_REQUEST_MESSAGE);
  }

  const parsed = IdentityVerificationParamsSchema.safeParse(request.params);
  if (!parsed.success) {
    throw new ValidationError(INVALID_REQUEST_MESSAGE);
  }

  const rawId = parsed.data.userId;
  if (!ALLOWED_TARGET_USER_IDS.has(rawId)) {
    // Uniform with missing/ambiguous targets: no existence hint for unsupported IDs.
    throw new AppError(UNAVAILABLE_TARGET_MESSAGE, 404, 'NOT_FOUND');
  }
}
