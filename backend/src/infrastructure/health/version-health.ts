import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  getAppVersion,
  getBuildTime,
  getExpectedMigration,
  getGitCommitInfo,
} from '../../shared/utils/build-info.js';
import { getBearerToken, isValidDocsBearerToken } from '../../shared/security/docs-access.js';
import { isStrongProductionToken } from '../../shared/security/token-strength.js';

/**
 * CZ-015 — public /health/version exposes ONLY liveness-style status.
 *
 * Build provenance, migration markers, Node runtime, process identity and
 * storage details are operational diagnostics, not health-check data. They are
 * retained only for clients that present the already-established Bearer
 * API_DOCS_TOKEN (the same timing-safe comparison used by the docs guard).
 * Query-string tokens are rejected. No new token is introduced.
 */
const DIAGNOSTICS_AUTH_ERROR = {
  error: 'AUTHENTICATION_ERROR',
  message: 'Invalid or missing diagnostics token',
} as const;

function hasQueryToken(request: FastifyRequest): boolean {
  return typeof (request.query as any)?.token !== 'undefined';
}

function buildDetailedDiagnostics() {
  const git = getGitCommitInfo();
  return {
    buildTime: getBuildTime(),
    gitCommit: git.commit,
    gitCommitSource: git.source,
    gitCommitConsistent: git.consistent,
    gitCommitMismatch: git.mismatch,
    imageGitCommit: git.imageCommit,
    platformGitCommit: git.platformCommit,
    applicationVersion: getAppVersion(),
    expectedMigration: getExpectedMigration(),
    nodeVersion: process.version,
    user: process.getuid?.() ?? 'unknown',
    pid: process.pid,
    ppid: process.ppid,
    storageProvider: process.env.STORAGE_PROVIDER || 'local',
  };
}

export async function versionHealthHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const bearer = getBearerToken(request);
  const queryTokenPresent = hasQueryToken(request);

  // Unauthenticated callers get the minimal, non-sensitive probe contract.
  if (bearer === undefined && !queryTokenPresent) {
    return reply.send({ status: 'ok' });
  }

  // Fail closed: tokens are accepted only via Authorization: Bearer, never via
  // the query string. Runtime diagnostics enforce the SAME production token
  // strength policy used at startup, independently of ENABLE_API_DOCS.
  const expected = process.env.API_DOCS_TOKEN?.trim() ?? '';
  if (queryTokenPresent || !isValidDocsBearerToken(bearer, expected) || !isStrongProductionToken(expected)) {
    return reply.status(401).send(DIAGNOSTICS_AUTH_ERROR);
  }

  return reply.send({ status: 'ok', ...buildDetailedDiagnostics() });
}
