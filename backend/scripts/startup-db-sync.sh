#!/bin/sh
# Single source of truth for the startup database-sync opt-out.
#
# The Docker entrypoint and the backend bootstrap must agree on the exact
# contract: only the literal value "1" skips startup database writes. Every
# other value (unset, empty, "0", "true", "01") preserves standard behaviour.
# This library is sourced by backend/docker-entrypoint.sh; the TypeScript side
# is backend/src/config/startup-db-sync.ts. Their constants are locked together
# by startup-db-sync-skip.spec.ts.

STARTUP_DB_SYNC_SKIP_ENV_VAR='COURTZON_SKIP_STARTUP_DB_SYNC'
STARTUP_DB_SYNC_SKIP_ENABLED_VALUE='1'

startup_db_sync_skipped() {
  [ "${COURTZON_SKIP_STARTUP_DB_SYNC:-0}" = "$STARTUP_DB_SYNC_SKIP_ENABLED_VALUE" ]
}

startup_db_sync_should_run() {
  ! startup_db_sync_skipped
}
