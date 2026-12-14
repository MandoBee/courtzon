#!/usr/bin/env bash
# ============================================================================
# CourtZon database restore — compatibility wrapper.
#
# Delegates to the single Node restore engine:
#   backend/scripts/restore.js
#
# The Node engine supports:
#   - AES-256-GCM  (.sql.gz.enc2, CZBAK2, authenticated)
#   - legacy CBC   (.sql.gz.enc)
#   - plain gzip   (.sql.gz)
#   - plain SQL    (.sql)
#
# This wrapper forwards every argument unchanged and exits with the Node
# process exit code. It deliberately contains no restore logic, no database
# defaults, and never pipes backup data into mysql itself.
#
# Usage:
#   ./scripts/restore.sh --file <backup-file> [options]
#   npm run db:restore -- --file <backup-file> [options]
#
# Required environment for a real restore:
#   DB_USER / DB_PASSWORD (no implicit root), BACKUP_ENCRYPTION_KEY for
#   encrypted backups. See backend/scripts/restore.js --help.
# ============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
RESTORE_JS="$PROJECT_DIR/backend/scripts/restore.js"

if [ ! -f "$RESTORE_JS" ]; then
  printf 'ERROR: restore engine not found: %s\n' "$RESTORE_JS" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  printf 'ERROR: node is required to run the restore engine\n' >&2
  exit 1
fi

# CZ-035-B (F-A3): --help must never require or load secrets. Forward it
# straight to the Node engine, which prints usage before resolving secrets and
# preserves the normal argument-validation behaviour.
for _restore_arg in "$@"; do
  if [ "$_restore_arg" = "--help" ]; then
    exec node "$RESTORE_JS" "$@"
  fi
done
unset _restore_arg

# CZ-035-B: load the same file-secret implementation before handing control to
# the Node restore engine. Only the secrets used by restore are loaded here.
SECRET_LOADER="$PROJECT_DIR/backend/scripts/load-file-secrets.sh"
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ] && [ -z "${COURTZON_SECRET_ROOT:-}" ]; then
  printf 'ERROR: CZ_REQUIRE_FILE_SECRETS=1 requires COURTZON_SECRET_ROOT\n' >&2
  exit 1
fi
if [ -n "${COURTZON_SECRET_ROOT:-}" ]; then
  if [ ! -r "$SECRET_LOADER" ]; then
    printf 'ERROR: secret loader not found: %s\n' "$SECRET_LOADER" >&2
    exit 1
  fi
  . "$SECRET_LOADER"
  : "${DB_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/backend/db_password}"
  : "${BACKUP_ENCRYPTION_KEY_FILE:=$COURTZON_SECRET_ROOT/backend/backup_encryption_key}"
  # CZ-035-B (F-H1): export only the non-secret file PATH variables so the Node
  # engine resolves the exact same files. Secret values are never exported here.
  # Caller-supplied paths are preserved by the ":=" defaults above.
  export DB_PASSWORD_FILE BACKUP_ENCRYPTION_KEY_FILE
  # F-M1: only the database password is loaded here (this also performs the
  # required-mode direct-secret rejection). The Node engine resolves
  # BACKUP_ENCRYPTION_KEY itself, and only for encrypted backup formats, so a
  # plaintext restore no longer needs an encryption-key file.
  cz_load_file_secret DB_PASSWORD
fi

exec node "$RESTORE_JS" "$@"
