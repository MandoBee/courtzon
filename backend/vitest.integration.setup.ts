/**
 * Minimal env so modules that import config/env.ts can load before the DB-heavy
 * integration specs run. Defaults point at the shared LOCAL Docker MySQL
 * (127.0.0.1:3307 / courtzon_v3) — the approved test database (Amendment A1).
 * Suites that use an ephemeral Testcontainers DB override these in their own
 * beforeAll, which is safe because that DB is disposable by construction.
 */
import { existsSync, readFileSync } from 'node:fs';
import { assertApprovedTestTarget } from '../e2e/helpers/cleanup-guard.js';

process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.PORT = process.env.PORT || '3000';
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.DB_PORT || '3307';
process.env.DB_USER = process.env.DB_USER || 'root';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'courtzon2026';
process.env.DB_NAME = process.env.DB_NAME || 'courtzon_v3';
process.env.REDIS_HOST = process.env.REDIS_HOST || '127.0.0.1';
process.env.REDIS_PORT = process.env.REDIS_PORT || '6379';
process.env.REDIS_DB = process.env.REDIS_DB || '0';

// CZ-035-B: the local Docker Redis now requires a password. Vitest does not
// load .env, so read ONLY the REDIS_PASSWORD key from it (never other values,
// and never override the approved test-database target above). CI runs a
// passwordless Redis service container and has no .env file, so this is a
// no-op there. Testcontainers-based suites clear the password themselves in
// tests/helpers/integration-setup.ts.
if (!process.env.REDIS_PASSWORD && existsSync('.env')) {
  const match = readFileSync('.env', 'utf8')
    .match(/^[ \t]*(?:export[ \t]+)?REDIS_PASSWORD[ \t]*=[ \t]*(.*)$/m);
  if (match) {
    process.env.REDIS_PASSWORD = match[1].trim().replace(/^["']|["']$/g, '');
  }
}

// Fail closed: integration tests must only ever write to the approved local
// test database (courtzon_v3 on 127.0.0.1:3307). This also blocks accidental
// env overrides that point at XAMPP (3306), production, or another database.
assertApprovedTestTarget({
  host: String(process.env.DB_HOST),
  port: Number(process.env.DB_PORT),
  database: String(process.env.DB_NAME),
});
