#!/bin/bash
# CourtZon Backup Cron Script
# Run on the Hostinger VPS via crontab
# 
# Crontab entry (daily at 1 AM):
#   0 1 * * * /opt/courtzon/scripts/backup-cron.sh >> /var/log/courtzon-backup.log 2>&1
#
# This script:
#   1. Runs mysqldump (the app also does this via BullMQ, this is a backup)
#   2. Syncs uploads/ to S3/R2
#   3. Cleans up old local backups

set -e

# CZ-035-B (F-M4-6): this prologue must not fork. While a pending secret
# descriptor is open the only process allowed to inherit it is the secret
# reader; POSIX sh cannot set close-on-exec, so no command substitution or
# helper is started until the descriptor has been consumed and closed.
_cz_self_path=${BASH_SOURCE[0]:-$0}
case "$_cz_self_path" in
  */*) _cz_self_dir=${_cz_self_path%/*} ;;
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
cd "$_cz_resume_dir" 2>/dev/null || exit 1
unset _cz_self_dir _cz_self_path _cz_resume_dir
COURTZON_DIR="${COURTZON_DIR:-/opt/courtzon}"
MYSQL_CRED_LIB="$SCRIPT_DIR/../backend/scripts/mysql-credentials.sh"
if [ ! -r "$MYSQL_CRED_LIB" ]; then
  MYSQL_CRED_LIB="$COURTZON_DIR/backend/scripts/mysql-credentials.sh"
fi
if [ ! -r "$MYSQL_CRED_LIB" ]; then
  echo "ERROR: mysql credential library not found: $MYSQL_CRED_LIB" >&2
  exit 1
fi
. "$MYSQL_CRED_LIB"
# CZ-035-B (F-M4-4/F-M4-6): register the inherited descriptor as pending only in
# required mode - the only mode in which the reader consumes it. In local mode
# every inherited descriptor is closed by the isolation step below.
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ]; then
  cz_mysql_credentials_pending_secret DB_BACKUP_PASSWORD
fi
# CZ-035-B (F-M4-5): keep the password in this shell only and CLOSE every
# inherited secret descriptor this workflow does not load, before any helper
# process starts. Only the pending descriptor stays open.
cz_mysql_credentials_hold_secrets DB_BACKUP_PASSWORD DB_PASSWORD

# Load environment (local mode only; required mode must not read .env)
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" != "1" ]; then
  source "$COURTZON_DIR/.env" 2>/dev/null || true
fi
# CZ-035-B (F-M4-3): an .env file may contain explicit `export` lines.
cz_mysql_credentials_hold_secrets DB_BACKUP_PASSWORD DB_PASSWORD

# CZ-035-B: this cron runs outside the backend entrypoint. Load the dedicated
# backup password from the same file-secret loader when the secret root exists.
SECRET_LOADER="$COURTZON_DIR/backend/scripts/load-file-secrets.sh"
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
  : "${DB_BACKUP_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/backend/db_backup_password}"
  # CZ-035-B (F-M4-5): consume the pending descriptor before the first helper
  # process exists, so no unrelated process can inherit it.
  cz_load_file_secret DB_BACKUP_PASSWORD
fi
# CZ-035-B (F-M4-5): close the consumed descriptor (or the unused one in local
# mode), forget the registration, and drop the export the loader created.
cz_mysql_credentials_close_pending_secret DB_BACKUP_PASSWORD
cz_mysql_credentials_hold_secrets DB_BACKUP_PASSWORD DB_PASSWORD

CZ_MYSQL_CLI="$(dirname "$MYSQL_CRED_LIB")/mysql-option-file-cli.js"
BACKUP_DIR="$COURTZON_DIR/backups"
UPLOADS_DIR="$COURTZON_DIR/backend/uploads"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
RETENTION_DAYS=30

DB_HOST=${DB_HOST:-127.0.0.1}
DB_PORT=${DB_PORT:-3306}
DB_USER=${DB_USER:-courtzon_app}
DB_PASSWORD=${DB_BACKUP_PASSWORD:-${DB_PASSWORD:-}}
DB_NAME=${DB_NAME:-courtzon_v3}

mkdir -p "$BACKUP_DIR"

# CZ-035-B (F-M4): authenticate through a protected option file, never MYSQL_PWD.
if [ -n "$DB_PASSWORD" ]; then
  if ! cz_mysql_credentials_init_from_var DB_PASSWORD; then
    echo "ERROR: cannot establish secure MySQL credentials" >&2
    exit 1
  fi
  trap 'cz_mysql_credentials_cleanup' EXIT
  trap 'cz_mysql_credentials_cleanup; exit 130' INT
  trap 'cz_mysql_credentials_cleanup; exit 143' TERM HUP
fi
cz_mysql_credentials_unset_source

echo "[$(date)] Starting backup..."

# 1. Database backup
DB_FILE="$BACKUP_DIR/db_${TIMESTAMP}.sql.gz"
mysqldump_cmd() {
  if [ -n "${CZ_MYSQL_OPTION_FILE:-}" ]; then
    cz_mysql_client mysqldump --defaults-extra-file="$CZ_MYSQL_OPTION_FILE" "$@"
  else
    cz_mysql_client mysqldump "$@"
  fi
}
mysqldump_cmd --single-transaction --routines --triggers --events \
  --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
  "$DB_NAME" | gzip > "$DB_FILE"
echo "[$(date)] DB backup: $DB_FILE ($(du -h "$DB_FILE" | cut -f1))"

# 2. Uploads backup to S3/R2 (if aws-cli installed and configured)
if command -v aws &>/dev/null && [ -n "$S3_BUCKET" ]; then
  if [ -d "$UPLOADS_DIR" ]; then
    aws s3 sync "$UPLOADS_DIR" "s3://$S3_BUCKET/uploads/" \
      --endpoint-url "$S3_ENDPOINT" \
      --quiet 2>/dev/null || true
    echo "[$(date)] Uploads synced to S3"
  fi
fi

# 3. Alternative: rclone for Cloudflare R2
if command -v rclone &>/dev/null; then
  if [ -d "$UPLOADS_DIR" ]; then
    rclone sync "$UPLOADS_DIR" "r2:courtzon-uploads/uploads/" --quiet 2>/dev/null || true
    echo "[$(date)] Uploads synced via rclone"
  fi
fi

# 4. Cleanup old local backups
find "$BACKUP_DIR" -name "db_*.sql.gz" -mtime +$RETENTION_DAYS -delete 2>/dev/null || true
echo "[$(date)] Cleaned up backups older than $RETENTION_DAYS days"

echo "[$(date)] Backup complete."
