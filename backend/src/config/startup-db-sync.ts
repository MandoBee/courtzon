/**
 * Single source of truth for the backend bootstrap side of the startup
 * database-sync opt-out.
 *
 * The Docker entrypoint uses the equivalent POSIX helper in
 * `backend/scripts/startup-db-sync.sh`. Both accept only the literal value
 * `'1'`; every other value preserves standard startup behaviour. The two
 * implementations are contract-locked by `startup-db-sync-skip.spec.ts`.
 */
export const STARTUP_DB_SYNC_SKIP_ENV_VAR = 'COURTZON_SKIP_STARTUP_DB_SYNC';
export const STARTUP_DB_SYNC_SKIP_ENABLED_VALUE = '1';

export function isStartupDbSyncSkipped(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[STARTUP_DB_SYNC_SKIP_ENV_VAR] === STARTUP_DB_SYNC_SKIP_ENABLED_VALUE;
}
