#!/bin/sh
# CourtZon Database Backup Script
# Creates timestamped, gzip-compressed mysqldump backups
# Retention: 30 days
#
# Usage: ./backend/scripts/backup.sh [output-dir]
# Default output dir: ./backups/

set -e

# CZ-035-B (F-M4-6): this prologue must not fork. While a pending secret
# descriptor is open the only process allowed to inherit it is the secret
# reader; POSIX sh cannot set close-on-exec, so no command substitution or
# helper is started until the descriptor has been consumed and closed.
case "$0" in
  */*) _cz_self_dir=${0%/*} ;;
  *) _cz_self_dir=. ;;
esac
[ -n "$_cz_self_dir" ] || _cz_self_dir=/
case "$_cz_self_dir" in
  /*|.*) ;;
  *) _cz_self_dir=./$_cz_self_dir ;;
esac
if [ -z "${PWD:-}" ]; then
  echo "ERROR: PWD is not set; cannot resolve the script directory" >&2
  exit 1
fi
_cz_resume_dir=$PWD
cd "$_cz_self_dir" 2>/dev/null || exit 1
SCRIPT_DIR=$PWD
cd "$SCRIPT_DIR/../.." 2>/dev/null || exit 1
PROJECT_ROOT=$PWD
cd "$_cz_resume_dir" 2>/dev/null || exit 1
unset _cz_self_dir _cz_resume_dir
MYSQL_CRED_LIB="$SCRIPT_DIR/mysql-credentials.sh"
if [ ! -r "$MYSQL_CRED_LIB" ]; then
  echo "ERROR: mysql credential library not found: $MYSQL_CRED_LIB" >&2
  exit 1
fi
. "$MYSQL_CRED_LIB"
# CZ-035-B (F-M4-4/F-M4-6): register the inherited descriptor as pending only in
# required mode - the only mode in which the reader consumes it. In local mode
# every inherited descriptor is closed by the isolation step below.
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ]; then
  cz_mysql_credentials_pending_secret DB_PASSWORD
fi
# CZ-035-B (F-M4-5): keep the password in this shell only and CLOSE every
# inherited secret descriptor this workflow does not load, before any helper
# process starts. Only the pending descriptor stays open.
cz_mysql_credentials_hold_secrets DB_PASSWORD

# Load .env if present (local mode only; required mode must not read .env).
# CZ-035-B (F-M4-3): no `set -a`, so .env values stay shell variables and are
# not exported into every child process.
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" != "1" ] && [ -f "$PROJECT_ROOT/.env" ]; then
  . "$PROJECT_ROOT/.env"
fi
# An .env file may still contain explicit `export` lines; isolate again.
cz_mysql_credentials_hold_secrets DB_PASSWORD

# CZ-035-B: this script can run outside the main entrypoint. Load the same
# file-secret implementation when a production secret root is configured.
SECRET_LOADER="$SCRIPT_DIR/load-file-secrets.sh"
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ] && [ -z "${COURTZON_SECRET_ROOT:-}" ]; then
  echo "ERROR: CZ_REQUIRE_FILE_SECRETS=1 requires COURTZON_SECRET_ROOT" >&2
  exit 1
fi
if [ -n "${COURTZON_SECRET_ROOT:-}" ]; then
  if [ ! -r "$SECRET_LOADER" ]; then
    echo "ERROR: secret loader not found: $SECRET_LOADER" >&2
    exit 1
  fi
  . "$SECRET_LOADER"
  : "${DB_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/backend/db_password}"
  # CZ-035-B (F-M4-5): consume the pending descriptor before the first helper
  # process exists, so no unrelated process can inherit it.
  cz_load_file_secret DB_PASSWORD
fi
# CZ-035-B (F-M4-5): close the consumed descriptor (or the unused one in local
# mode), forget the registration, and drop the export the loader created.
cz_mysql_credentials_close_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD

CZ_MYSQL_CLI="$(dirname "$MYSQL_CRED_LIB")/mysql-option-file-cli.js"
BACKUP_DIR="${1:-$PROJECT_ROOT/backups}"
TIMESTAMP=$(date +%Y_%m_%d_%H%M%S)
FILENAME="courtzon_${TIMESTAMP}.sql.gz"
FILEPATH="${BACKUP_DIR}/${FILENAME}"

: "${DB_HOST:=localhost}"
: "${DB_PORT:=3306}"
: "${DB_USER:=root}"
: "${DB_PASSWORD:=}"
: "${DB_NAME:=courtzon_v3}"

mkdir -p "$BACKUP_DIR"

# CZ-035-B (F-M4): authenticate through a protected option file, never MYSQL_PWD.
if [ -n "$DB_PASSWORD" ]; then
  if ! cz_mysql_credentials_init_from_var DB_PASSWORD; then
    echo "ERROR: cannot establish secure MySQL credentials" >&2
    exit 1
  fi
  trap 'cz_mysql_credentials_cleanup' 0
  trap 'cz_mysql_credentials_cleanup; exit 130' INT
  trap 'cz_mysql_credentials_cleanup; exit 143' TERM HUP
fi
cz_mysql_credentials_unset_source

echo "Backing up ${DB_NAME}@${DB_HOST}:${DB_PORT} → ${FILEPATH}"

MYSQLDUMP_ARGS="--single-transaction --routines --triggers --events --skip-lock-tables"
MYSQL_ARGS="-h ${DB_HOST} -P ${DB_PORT} -u ${DB_USER}"

mysqldump_cmd() {
  if [ -n "${CZ_MYSQL_OPTION_FILE:-}" ]; then
    cz_mysql_client mysqldump --defaults-extra-file="$CZ_MYSQL_OPTION_FILE" "$@"
  else
    cz_mysql_client mysqldump "$@"
  fi
}

mysqldump_cmd $MYSQLDUMP_ARGS $MYSQL_ARGS "$DB_NAME" 2>/dev/null | sed "/INSERT INTO \`roles\` VALUES/s/,[0-9]\{1,\})/,DEFAULT)/g" | gzip > "$FILEPATH"

# Verify backup integrity
if [ ! -s "$FILEPATH" ]; then
  echo "ERROR: Backup file is empty"
  rm -f "$FILEPATH"
  exit 1
fi

echo "Backup complete: $(du -h "$FILEPATH" | cut -f1)"

# Prune backups older than 30 days
echo "Pruning backups older than 30 days..."
find "$BACKUP_DIR" -name "courtzon_*.sql.gz" -type f -mtime +30 -delete
find "$BACKUP_DIR" -name "courtzon_*.sql.gz.enc" -type f -mtime +30 -delete

echo "Done."
