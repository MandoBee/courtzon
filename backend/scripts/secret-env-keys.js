/**
 * CZ-035-B — shared secret-environment contract for CLI wrappers.
 *
 * The Node wrappers resolve secrets through `applyCliSecrets()` and then spawn a
 * POSIX shell engine (`scripts/migrate.sh`, `scripts/seed.sh`). The shell loader
 * rejects any direct secret value in required mode, and the value the wrapper
 * just resolved IS such a direct value. Propagating it would make the delegated
 * engine fail closed, so the handoff contract is:
 *
 * - the wrapper keeps the resolved value in its own process environment for its
 *   own connection, and
 * - the child receives only the non-secret configuration plus the inherited
 *   descriptor variables (`CZ_SECRET_FD_<KEY>`) exported by the trusted
 *   entrypoint; the shell loader reads the descriptor instead of the value.
 *
 * The key list must stay in sync with `cz_reject_direct_secret_environment` in
 * backend/scripts/load-file-secrets.sh. A test asserts both lists match.
 */
export const MANAGED_SECRET_KEYS = Object.freeze([
  'SESSION_SECRET',
  'DB_PASSWORD',
  'REDIS_PASSWORD',
  'PAYMOB_API_KEY',
  'PAYMOB_SECRET',
  'PAYMOB_HMAC_SECRET',
  'METRICS_TOKEN',
  'S3_SECRET_KEY',
  'BACKUP_ENCRYPTION_KEY',
  'DB_BACKUP_PASSWORD',
  'DB_MIGRATION_PASSWORD',
  'API_DOCS_TOKEN',
  'MAIL_PASS',
  'MYSQL_ROOT_PASSWORD',
  'MYSQL_PASSWORD',
  'MYSQL_PWD',
  'GRAFANA_PASSWORD',
  'SUPER_ADMIN_PASSWORD',
  'JWT_SECRET',
  'SECRET_KEY',
]);

/**
 * Build the environment for a delegated shell engine.
 *
 * In required mode every direct secret value is removed so the shell loader's
 * direct-secret guard keeps rejecting untrusted input while the inherited
 * descriptor remains available. In local mode the environment is passed through
 * unchanged (legacy direct-value fallback).
 */
export function buildCliChildEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  if (env.CZ_REQUIRE_FILE_SECRETS === '1') {
    for (const key of MANAGED_SECRET_KEYS) {
      delete env[key];
    }
  }
  return env;
}
