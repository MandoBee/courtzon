/**
 * Minimal env so modules that import config/env.ts can load before the DB-heavy
 * integration specs run.
 *
 * Owner decision 2026-12-16 (OI-09, Amendment A1-R1): integration tests run
 * only against an explicitly authorized DISPOSABLE ISOLATED database/Redis
 * environment. P10-F04 owner-approved remediation adds an explicit external
 * disposable services mode (COURTZON_INTEGRATION_SERVICES=external-disposable)
 * using only COURTZON_INTEGRATION_* settings and a positive run-token marker.
 * No `.env` file is read; production credentials are never accepted.
 */
import {
  assertDisposableIntegrationTarget,
  assertExternalDisposableConfig,
  deriveSharedFixtureDatabaseName,
  resolveIntegrationServicesMode,
} from '../e2e/helpers/cleanup-guard.js';

const mode = resolveIntegrationServicesMode(process.env);

if (mode === 'external-disposable') {
  const external = assertExternalDisposableConfig(process.env);
  process.env.NODE_ENV = 'test';
  process.env.PORT = process.env.PORT || '3000';
  process.env.DB_HOST = external.db.host;
  process.env.DB_PORT = String(external.db.port);
  process.env.DB_USER = external.db.user;
  process.env.DB_PASSWORD = external.db.password;
  process.env.DB_NAME = deriveSharedFixtureDatabaseName(external.runToken);
  process.env.REDIS_HOST = external.redis.host;
  process.env.REDIS_PORT = String(external.redis.port);
  process.env.REDIS_DB = String(external.redis.db);
  process.env.REDIS_PASSWORD = external.redis.password;
} else {
  const target = {
    host: String(process.env.DB_HOST ?? ''),
    port: Number(process.env.DB_PORT ?? ''),
    database: String(process.env.DB_NAME ?? ''),
  };

  // Preserve the existing fail-closed Testcontainers/shared-disposable guard.
  assertDisposableIntegrationTarget(target, process.env);

  process.env.NODE_ENV = 'test';
  process.env.PORT = process.env.PORT || '3000';
  process.env.DB_HOST = target.host;
  process.env.DB_PORT = String(target.port);
  process.env.DB_USER = process.env.DB_USER || 'root';
  process.env.DB_PASSWORD = process.env.DB_PASSWORD ?? '';
  process.env.DB_NAME = target.database;
  process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
  process.env.REDIS_PORT = process.env.REDIS_PORT || '6379';
  process.env.REDIS_DB = process.env.REDIS_DB || '0';
  process.env.REDIS_PASSWORD = process.env.REDIS_PASSWORD ?? '';
}
