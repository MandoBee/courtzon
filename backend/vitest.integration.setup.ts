/**
 * Minimal env so modules that import config/env.ts can load before the DB-heavy
 * integration specs run.
 *
 * Owner decision 2026-12-16 (OI-09, Amendment A1-R1): integration tests run
 * only against an explicitly authorized DISPOSABLE ISOLATED database/Redis
 * environment (for example a fresh per-run container or Testcontainers). The
 * previous persistent local `courtzon_v3` strategy is superseded for
 * integration runs. Existing specs that pin `127.0.0.1:3307/courtzon_v3` run
 * inside that disposable environment; the explicit opt-in below makes an
 * accidental run against a persistent database fail closed.
 *
 * Required shell environment (no `.env` file is read; production secrets must
 * never be passed into a test container):
 *   COURTZON_INTEGRATION_DISPOSABLE_DB=1
 *   DB_HOST=127.0.0.1 DB_PORT=3307 DB_NAME=courtzon_v3
 *   DB_USER / DB_PASSWORD from the disposable test service
 *   REDIS_HOST / REDIS_PORT / REDIS_DB (passwordless disposable Redis or REDIS_PASSWORD)
 */
import { assertDisposableIntegrationTarget } from '../e2e/helpers/cleanup-guard.js';

const target = {
  host: String(process.env.DB_HOST ?? ''),
  port: Number(process.env.DB_PORT ?? ''),
  database: String(process.env.DB_NAME ?? ''),
};

// Fail closed: require explicit disposable-mode opt-in, reject production
// runtime/migration environments, and keep the exact loopback:3307 address
// allowlist used by existing specs inside the disposable environment.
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
