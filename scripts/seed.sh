#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SEEDS_DIR="$PROJECT_ROOT/database/seeds"

LOG_FILE="$PROJECT_ROOT/backups/seed.log"

# CZ-035-B: standalone seed runs use the same file-secret loader as the
# backend entrypoint. Container invocations already have the values loaded.
SECRET_LOADER="$PROJECT_ROOT/backend/scripts/load-file-secrets.sh"
if [ ! -f "$SECRET_LOADER" ]; then
  SECRET_LOADER="$SCRIPT_DIR/load-file-secrets.sh"
fi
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
  cz_load_file_secret DB_PASSWORD
  # CZ-035-B (G4-04): the secret is now held in this shell; close the inherited
  # descriptor before the mysql client or any helper is started.
  cz_close_inherited_secret_fd DB_PASSWORD || exit 1
fi

# CZ-035-B (F1/F8): delegated handoff self-check invoked by
# `seed.js --check-secrets-only`. The loader above has already resolved the
# secret through the same contract used at runtime (inherited descriptor or
# validated file); no database connection is opened.
for _cz_arg in "$@"; do
  if [ "$_cz_arg" = "--check-secrets-only" ]; then
    echo "SECRET_MODE_OK"
    exit 0
  fi
done
unset _cz_arg

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-3307}"
DB_USER="${DB_USER:-root}"
DB_PASSWORD="${DB_PASSWORD:-}"
DB_NAME="${DB_NAME:-courtzon_v3}"

# ── Load the shared database TLS policy ──────────────────────────────────────
# Same single source of truth as the migration paths (DB_TLS_MODE: disable |
# require | verify-ca; DB_TLS_CA_PATH for verify-ca). The policy is sourced, not
# reimplemented, so seeding can never drift from migration TLS behaviour.
# Unresolvable policy = fail-closed before the first connection attempt.
DB_TLS_LIB="$PROJECT_ROOT/backend/scripts/db-tls.sh"
if [ ! -f "$DB_TLS_LIB" ]; then
  # Container layout: backend scripts are mounted at /app/scripts.
  DB_TLS_LIB="$SCRIPT_DIR/db-tls.sh"
fi
if [ ! -f "$DB_TLS_LIB" ]; then
  echo "ERROR: database TLS policy library not found (looked in backend/scripts and $SCRIPT_DIR) — refusing to seed (fail-closed)" >&2
  exit 1
fi
# shellcheck source=../backend/scripts/db-tls.sh
. "$DB_TLS_LIB"

if ! db_tls_resolve; then
  exit 1
fi
if [ -n "$DB_TLS_WARNINGS" ]; then
  echo "$DB_TLS_WARNINGS" >&2
fi
echo "Database TLS policy: $(db_tls_describe)"

MYSQL_BIN="$DB_TLS_CLIENT_BIN"
MYSQL_OPTS="-h $DB_HOST -P $DB_PORT -u $DB_USER $DB_TLS_CLI_ARGS"
MYSQL="$MYSQL_OPTS $DB_NAME"
MYSQL_ADMIN="$MYSQL_OPTS"

mysql() {
  if [ -n "$DB_PASSWORD" ]; then
    MYSQL_PWD="$DB_PASSWORD" "$MYSQL_BIN" "$@"
  else
    "$MYSQL_BIN" "$@"
  fi
}

mkdir -p "$(dirname "$LOG_FILE")"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG_FILE"
}

error() {
  log "ERROR: $*"
  exit 1
}

usage() {
  echo "Usage: $0 [--seed-file <filename>] [--list]"
  echo ""
  echo "  --seed-file <filename>  Run a specific seed file from database/seeds/"
  echo "  --list                  List available seed files"
  echo "  --force                 Run even if users table has existing data"
  echo "  --help                  Show this help"
  echo ""
  echo "Without arguments, runs all seed files in database/seeds/ in order."
  echo ""
  echo "SAFETY: Refuses to run if 'users' table has more than 5 records (seed threshold)."
  echo "        Use --force or --seed-file to bypass."
  exit 0
}

seed_file() {
  local filepath="$1"
  local filename
  filename=$(basename "$filepath")

  log "Seeding: $filename"
  local start_time
  start_time=$(date +%s%N)

  if mysql $MYSQL < "$filepath"; then
    local end_time
    end_time=$(date +%s%N)
    local elapsed_ms=$(( (end_time - start_time) / 1000000 ))
    log "OK $filename (${elapsed_ms}ms)"
    return 0
  else
    log "FAIL $filename"
    return 1
  fi
}

main() {
  local specific_file=""
  local list_only=false

  while [ $# -gt 0 ]; do
    case "$1" in
      --seed-file) shift; specific_file="$1" ;;
      --list) list_only=true ;;
      --help) usage ;;
      *) error "Unknown option: $1" ;;
    esac
    shift
  done

  # Verify DB connection
  local _cz_conn_err=""
  local _cz_conn_status=0
  set +e
  _cz_conn_err=$(mysql $MYSQL_ADMIN -N -e "SELECT 1;" 2>&1 >/dev/null)
  _cz_conn_status=$?
  set -e
  if [ "$_cz_conn_status" -ne 0 ]; then
    log "ERROR: MySQL connection preflight failed with mysql exit code ${_cz_conn_status}."
    if [ -n "$_cz_conn_err" ]; then
      log "ERROR: MySQL client error: ${_cz_conn_err}"
    else
      log "ERROR: MySQL client error: <empty>"
    fi
    log "INFO: Failure occurred before any seed SQL file was executed."
    error "Cannot connect to MySQL"
  fi

  # ── Safety check: never overwrite existing user data ────────────────
  if [ "$specific_file" = "" ] && [ "$list_only" = false ]; then
    local _USER_COUNT
    _USER_COUNT=$(mysql $MYSQL -N -e "SELECT COUNT(*) FROM users" 2>/dev/null || echo "0")
    if [ "$_USER_COUNT" -gt 5 ] 2>/dev/null; then
      log "WARNING: 'users' table has $_USER_COUNT records — refusing to seed."
      log "Use --force to seed anyway (INSERT IGNORE will skip existing rows)."
      log "Seed aborted."
      exit 0
    fi
  fi

  if [ "$list_only" = true ]; then
    echo "Available seed files in $SEEDS_DIR:"
    for f in "$SEEDS_DIR"/*.sql; do
      [ -f "$f" ] || continue
      echo "  $(basename "$f")"
    done
    exit 0
  fi

  if [ -n "$specific_file" ]; then
    local filepath="$SEEDS_DIR/$specific_file"
    [ -f "$filepath" ] || error "Seed file not found: $specific_file"
    seed_file "$filepath"
    log "Seed complete."
    exit 0
  fi

  # Run all seed files in order
  local count=0
  for seed_file in "$SEEDS_DIR"/*.sql; do
    [ -f "$seed_file" ] || continue
    seed_file "$seed_file"
    count=$((count + 1))
  done

  log "$count seed file(s) applied."
  log "Seed complete."
}

if [ "${BASH_SOURCE[0]:-$0}" = "$0" ]; then
  main "$@"
fi
