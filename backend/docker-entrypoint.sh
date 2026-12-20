#!/bin/sh
set -e

# CZ-035-B: exporting validated secrets as inherited descriptors needs bash
# dynamic fd allocation. Re-exec under bash when it is available (the backend
# image installs it). Without bash the export is a no-op and unprivileged CLI
# consumers fail closed instead of receiving an unproven value.
if [ -z "${BASH_VERSION:-}" ] && command -v bash >/dev/null 2>&1; then
  exec bash "$0" "$@"
fi

# ── CZ-022 explicit no-database diagnostic mode ─────────────────────
# Only the exact value 1 activates this mode. The branch is placed before
# EVERY database-dependent operation: migration/TLS shell libraries, MySQL
# and Redis waits, information_schema table-count, baseline/seed imports,
# migration stamping, migration execution and permission synchronisation.
# The diagnostic server has no database import in its module graph.
if [ "${COURTZON_NO_DB_MODE:-0}" = "1" ]; then
  echo "COURTZON_NO_DB_MODE=1 - diagnostic startup; database access disabled."
  echo "Starting diagnostic backend as appuser..."
  # Use the dispatcher (same target as CMD): it selects the diagnostic runtime
  # and actually starts the HTTP listener. Executing the diagnostic module
  # directly would only define functions and exit silently with code 0.
  exec su-exec appuser:appgroup node /app/dist/server.js
fi

# CZ-035-B: load file-based secrets before migrations and before dropping
# privileges. The loader never prints values; it fails closed in production.
# shellcheck source=./load-file-secrets.sh
. /app/scripts/load-file-secrets.sh
cz_load_file_secrets

# ── Load the shared startup DB-sync policy ──────────────────────────
# Single source of truth for COURTZON_SKIP_STARTUP_DB_SYNC. The application
# bootstrap uses the equivalent TypeScript helper in
# src/config/startup-db-sync.ts; both are contract-locked by tests.
# shellcheck source=./startup-db-sync.sh
. /app/scripts/startup-db-sync.sh

# ── Load the shared migration environment guard ──────────────────────
# Single source of truth for the LOCAL_DOCKER_ONLY vs PRODUCTION_SAFE
# classification used by the automatic migration loop below (and by the
# manual runner scripts/migrate.sh). If the guard is missing the container
# fails to start — fail-closed: migrations never run without the policy.
# shellcheck source=./migration-guard.sh
. /app/scripts/migration-guard.sh

# ── Load the shared database TLS policy ──────────────────────────────
# Single source of truth (DB_TLS_MODE: disable | require | verify-ca) for how
# every path in this container negotiates TLS: this entrypoint's CLI queries,
# the canonical migration runner (scripts/migrate.sh), and the Node/mysql2
# connections (backend/scripts/db-tls.js). An unresolvable or invalid policy
# fails closed here — the container never connects with an implicit TLS mode.
# shellcheck source=./db-tls.sh
. /app/scripts/db-tls.sh
if ! db_tls_resolve; then
  exit 1
fi
if [ -n "$DB_TLS_WARNINGS" ]; then
  echo "$DB_TLS_WARNINGS" >&2
fi
echo "Database TLS policy: $(db_tls_describe)"

# ── Fix bind-mounted uploads directory permissions ──────────────────
# Docker creates bind mount source dirs as root:root with mode 0755.
# The container runs as root during entrypoint, so we fix ownership
# BEFORE dropping privileges to appuser.
# Dirs: 775 (rwxrwxr-x) — owner+group can traverse and create files.
# Files: 664 (rw-rw-r--) — owner+group can read/write, others read-only.
UP="/app/uploads"
if [ -d "$UP" ]; then
  chown -R appuser:appgroup "$UP" 2>/dev/null || true
  find "$UP" -type d -exec chmod 775 {} \; 2>/dev/null || true
  find "$UP" -type f -exec chmod 664 {} \; 2>/dev/null || true
  echo "Uploads permissions fixed for $UP (dirs:775, files:664)"
else
  mkdir -p "$UP"
  chown appuser:appgroup "$UP"
  chmod 775 "$UP"
fi

# ── Fix the backup volume directory ownership ──────────────────────
# The backend_backups named volume is mounted at /app/backups. Docker
# initializes a volume mountpoint owned by root:root, so the non-root appuser
# cannot create backups there. This path is a dedicated mount: only the
# directory itself is changed — contents are NOT recursively chowned and file
# modes are NOT touched, so existing backup artifacts keep their 0600 mode.
# Dirs: 750 (owner rwx, group r-x) — no world access to encrypted dumps.
BK="/app/backups"
if [ -d "$BK" ]; then
  if ! chown appuser:appgroup "$BK"; then
    echo "ERROR: cannot set ownership of $BK to appuser:appgroup" >&2
    exit 1
  fi
  if ! chmod 750 "$BK"; then
    echo "ERROR: cannot set permissions of $BK to 750" >&2
    exit 1
  fi
  echo "Backup directory ownership fixed for $BK (dir:750, files untouched)"
else
  mkdir -p "$BK"
  if ! chown appuser:appgroup "$BK"; then
    echo "ERROR: cannot set ownership of $BK to appuser:appgroup" >&2
    exit 1
  fi
  if ! chmod 750 "$BK"; then
    echo "ERROR: cannot set permissions of $BK to 750" >&2
    exit 1
  fi
  echo "Backup directory created: $BK (dir:750)"
fi

echo "Waiting for MySQL..."
until nc -z "$DB_HOST" "$DB_PORT" 2>/dev/null; do
  sleep 1
done
echo "MySQL is ready."

echo "Waiting for Redis..."
until nc -z "$REDIS_HOST" "$REDIS_PORT" 2>/dev/null; do
  sleep 1
done
echo "Redis is ready."

# CZ-STARTUP_DB_SYNC_BEGIN
# One authoritative gate for EVERY startup database write in this entrypoint:
# baseline/seed import, migration-history stamping, canonical migrations and
# role-permission sync. The diagnostic no-DB branch above is even earlier.
if startup_db_sync_skipped; then
  echo "COURTZON_SKIP_STARTUP_DB_SYNC=1 - skipping all startup database synchronization."
else
  echo "Checking database state..."
  # CZ-035: schema bootstrap and provenance stamping require DDL/DML, so they
  # use the dedicated migration account when configured. The application server
  # keeps using the least-privilege application account.
  _MIGRATION_USER="${DB_MIGRATION_USER:-$DB_USER}"
  _MIGRATION_PASS="${DB_MIGRATION_PASSWORD:-$DB_PASSWORD}"
  _MIGRATION_MYSQL() {
    MYSQL_PWD="$_MIGRATION_PASS" "$DB_TLS_CLIENT_BIN" -h "$DB_HOST" -P "$DB_PORT" -u "$_MIGRATION_USER" $DB_TLS_CLI_ARGS "$@"
  }
_TABLE_COUNT=$(_MIGRATION_MYSQL -N -e \
  "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DB_NAME'" 2>/dev/null)
if [ -z "$_TABLE_COUNT" ] || [ "$_TABLE_COUNT" = "0" ]; then
  echo "Database is empty — importing baseline schema..."
  _MIGRATION_MYSQL "$DB_NAME" < /app/database/baseline/001_courtzon_v3.sql
  echo "Baseline schema imported."

  echo "Importing reference seed data..."
  # CZ-FRESH_SEED_BEGIN
  # Empty databases receive reference seeds 001-003 before the approved limited
  # accounting data-migration allowlist. Legacy 004_chart_of_accounts.sql is
  # archived and is not part of this set; 005_accounting_defaults.sql is the
  # canonical seed source for default accounting accounts and event mappings and
  # runs after the allowlist below.
  # This block is inside the empty-DB branch only; populated databases never
  # re-run seeds.
  for _CZ_SEED_REL in \
    001_baseline.sql \
    002_academy_programs.sql \
    003_player_demo.sql
  do
    _CZ_SEED_FILE="/app/database/seeds/$_CZ_SEED_REL"
    if [ ! -f "$_CZ_SEED_FILE" ]; then
      echo "ERROR: required seed artifact missing: $_CZ_SEED_FILE" >&2
      exit 1
    fi
    _MIGRATION_MYSQL "$DB_NAME" < "$_CZ_SEED_FILE"
  done
  # CZ-FRESH_SEED_END
  echo "Reference seed data imported."
  # CZ-022:FRESH_STAMP_BEGIN
  # Baseline provenance + explicit baseline-COVERAGE stamping.
  #
  # Two different facts are recorded, and they must never be confused:
  #   1. `baseline/001_courtzon_v3.sql` / up / content_sha256
  #      -> the exact baseline artifact WAS imported (content fingerprint).
  #   2. `<migration>.sql` / up / baseline_covered / SHA2(filename)
  #      -> the imported baseline ALREADY CONTAINS this migration's schema.
  #         NO migration SQL was executed. The hash is filename-derived and is
  #         never a content-verified, executed-SQL record. (Only
  #         `content_sha256` rows from scripts/migrate.sh mean executed SQL.)
  #
  # The limited fresh-bootstrap allowlist (099, 118, 212) is excluded from this
  # coverage stamping and executed explicitly below with real content hashes.
  #
  # `direction='up'` is retained on coverage rows only so the canonical runner's
  # latest_history_direction() skips them; replaying the additive 001-211 chain
  # over a baseline-hydrated DB is destructive (061 renames academy_enrollments,
  # 138 drops the mislabeled legacy copy). `baseline_covered` fits the existing
  # VARCHAR(32) hash_kind column and is handled by the generic branch of
  # classify_applied_checksum(): the SHA2(filename) value is recognised as the
  # legacy filename marker, so no false CONTENT_DRIFT is reported. No schema,
  # status or new database field is introduced.
  _CZ_BASELINE_FILE=/app/database/baseline/001_courtzon_v3.sql
  _CZ_BASELINE_NAME='baseline/001_courtzon_v3.sql'
  _CZ_BASELINE_KIND='content_sha256'
  _CZ_COVERAGE_KIND='baseline_covered'

  # Fail closed: provenance cannot be established without the artifact and a
  # working SHA-256 tool. Never substitute a filename hash for the baseline.
  if [ ! -f "$_CZ_BASELINE_FILE" ]; then
    echo "ERROR: baseline artifact missing: $_CZ_BASELINE_FILE" >&2
    exit 1
  fi
  if ! command -v sha256sum >/dev/null 2>&1; then
    echo "ERROR: sha256sum unavailable; cannot establish baseline provenance" >&2
    exit 1
  fi
  _CZ_BASELINE_HASH=$(sha256sum "$_CZ_BASELINE_FILE" | awk '{print $1}')
  case "$_CZ_BASELINE_HASH" in
    *[!0-9a-fA-F]*) _CZ_BASELINE_HASH='' ;;
  esac
  if [ "${#_CZ_BASELINE_HASH}" -ne 64 ]; then
    echo "ERROR: baseline content hash could not be verified" >&2
    exit 1
  fi

  _MIGRATION_MYSQL "$DB_NAME" -e \
    "CREATE TABLE IF NOT EXISTS migration_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      filename VARCHAR(255) NOT NULL,
      direction ENUM('up', 'down', 'failed') NOT NULL DEFAULT 'up',
      hash VARCHAR(64) NOT NULL,
      hash_kind VARCHAR(32) NOT NULL DEFAULT 'unknown',
      execution_ms INT NOT NULL DEFAULT 0,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_mh_filename_id (filename, id),
      KEY idx_mh_direction (direction)
    )"

  _cz_history_count() {
    _MIGRATION_MYSQL "$DB_NAME" -N -B -e \
      "SELECT COUNT(*) FROM migration_history WHERE filename='$1';"
  }

  # Preserve any existing provenance/history row verbatim — never rewrite or
  # reinterpret historical records. (The fresh branch normally has none.)
  _CZ_ROWS=$(_cz_history_count "$_CZ_BASELINE_NAME")
  case "$_CZ_ROWS" in
    ''|*[!0-9]*)
      echo "ERROR: cannot verify migration_history state for baseline provenance" >&2
      exit 1
      ;;
    0)
      _MIGRATION_MYSQL "$DB_NAME" -e \
        "INSERT IGNORE INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ('$_CZ_BASELINE_NAME', 'up', '$_CZ_BASELINE_HASH', '$_CZ_BASELINE_KIND', 0)"
      ;;
    *)
      echo "Baseline provenance already recorded; preserving existing history."
      ;;
  esac

  # Prove the database actually stored the fingerprint we computed.
  _CZ_PROVENANCE=$(_MIGRATION_MYSQL "$DB_NAME" -N -B -e \
    "SELECT CONCAT(hash, '|', hash_kind) FROM migration_history WHERE filename='$_CZ_BASELINE_NAME' AND direction='up' ORDER BY id DESC LIMIT 1;")
  if [ "$_CZ_PROVENANCE" != "$_CZ_BASELINE_HASH|$_CZ_BASELINE_KIND" ]; then
    echo "ERROR: baseline provenance could not be verified in migration_history" >&2
    exit 1
  fi

  echo "Stamping migration_history for the imported baseline..."
  for f in /app/database/migrations/*.sql; do
    [ -f "$f" ] || continue
    fname=$(basename "$f")
    case "$fname" in
      *[!A-Za-z0-9_.-]*)
        echo "ERROR: unsafe migration filename '$fname'; refusing to stamp" >&2
        exit 1
        ;;
      099_coa_hierarchy.sql|118_l4_default_catalog.sql|212_restore_general_expense_account.sql)
        # Executed explicitly below; never marked baseline_covered.
        continue
        ;;
    esac
    # Unchanged guard policy: skipped files are neither stamped nor executed.
    if courtzon_migration_should_run "$f"; then
      _CZ_ROWS=$(_cz_history_count "$fname")
      case "$_CZ_ROWS" in
        ''|*[!0-9]*)
          echo "ERROR: cannot verify migration_history state for $fname" >&2
          exit 1
          ;;
        0)
          _MIGRATION_MYSQL "$DB_NAME" -e \
            "INSERT IGNORE INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ('$fname', 'up', SHA2('$fname', 256), '$_CZ_COVERAGE_KIND', 0)"
          ;;
      esac
    fi
  done
  echo "Baseline schema stamped into migration_history."
  # CZ-022:FRESH_STAMP_END

  echo "Executing limited fresh-bootstrap data migrations..."
  # CZ-FRESH_DATA_MIGRATIONS_BEGIN
  # Approved limited scope only: 099 -> 118 -> 212. These files are DML-only;
  # this does not claim full L4 Fresh Bootstrap equivalence.
  for _CZ_MIG_REL in \
    099_coa_hierarchy.sql \
    118_l4_default_catalog.sql \
    212_restore_general_expense_account.sql
  do
    _CZ_MIG_FILE="/app/database/migrations/$_CZ_MIG_REL"
    if [ ! -f "$_CZ_MIG_FILE" ]; then
      echo "ERROR: required fresh data migration missing: $_CZ_MIG_FILE" >&2
      exit 1
    fi
    case "$_CZ_MIG_REL" in
      *[!A-Za-z0-9_.-]*)
        echo "ERROR: unsafe fresh data migration filename '$_CZ_MIG_REL'; refusing to execute" >&2
        exit 1
        ;;
    esac
    _CZ_MIG_CLASS=$(courtzon_migration_classify "$_CZ_MIG_FILE")
    if [ "$_CZ_MIG_CLASS" != "PRODUCTION_SAFE" ]; then
      echo "ERROR: fresh data migration '$_CZ_MIG_REL' classification '$_CZ_MIG_CLASS' is not PRODUCTION_SAFE; refusing to execute" >&2
      exit 1
    fi
    _CZ_MIG_HASH=$(sha256sum "$_CZ_MIG_FILE" | awk '{print $1}')
    case "$_CZ_MIG_HASH" in
      *[!0-9a-fA-F]*) _CZ_MIG_HASH='' ;;
    esac
    if [ "${#_CZ_MIG_HASH}" -ne 64 ]; then
      echo "ERROR: cannot verify content SHA-256 for fresh data migration '$_CZ_MIG_REL'" >&2
      exit 1
    fi
    if ! _MIGRATION_MYSQL "$DB_NAME" -e "INSERT INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ('$_CZ_MIG_REL', 'failed', '$_CZ_MIG_HASH', 'attempt_started', 0)"; then
      echo "ERROR: could not record pre-execution attempt marker for '$_CZ_MIG_REL'; refusing to execute it (fail-closed). No SQL was run." >&2
      exit 1
    fi
    _CZ_MIG_START=$(date +%s)
    set +e
    _MIGRATION_MYSQL "$DB_NAME" < "$_CZ_MIG_FILE"
    _CZ_MIG_EXIT=$?
    set -e
    _CZ_MIG_END=$(date +%s)
    _CZ_MIG_MS=$(( (_CZ_MIG_END - _CZ_MIG_START) * 1000 ))
    if [ "$_CZ_MIG_EXIT" -eq 0 ]; then
      if ! _MIGRATION_MYSQL "$DB_NAME" -e "INSERT INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ('$_CZ_MIG_REL', 'up', '$_CZ_MIG_HASH', 'content_sha256', $_CZ_MIG_MS)"; then
        echo "ERROR: fresh data migration '$_CZ_MIG_REL' applied successfully but the up event could not be recorded. Pre-execution attempt marker remains the latest history state, so the next run will STOP instead of re-executing it. Reconcile migration_history manually before continuing." >&2
        exit 1
      fi
      echo "Applied fresh data migration: $_CZ_MIG_REL"
    else
      if _MIGRATION_MYSQL "$DB_NAME" -e "INSERT INTO migration_history (filename, direction, hash, hash_kind, execution_ms) VALUES ('$_CZ_MIG_REL', 'failed', '$_CZ_MIG_HASH', 'content_sha256', $_CZ_MIG_MS)"; then
        echo "ERROR: fresh data migration failed: $_CZ_MIG_REL (SQL exit $_CZ_MIG_EXIT); failed event recorded; automatic retry disabled" >&2
      else
        echo "ERROR: fresh data migration failed: $_CZ_MIG_REL (SQL exit $_CZ_MIG_EXIT); failed event could not be appended, but the pre-execution attempt marker remains the latest history state, so the next run will STOP instead of retrying. Manual recovery required." >&2
      fi
      exit 1
    fi
  done
  # CZ-FRESH_DATA_MIGRATIONS_END
  echo "Limited fresh-bootstrap data migrations completed."

  echo "Importing accounting seed data..."
  # CZ-FRESH_ACCOUNTING_SEEDS_BEGIN
  # Accounting seeds run after the limited allowlist so 5200/5270 exist before
  # 005_accounting_defaults.sql establishes the remaining default mappings.
  for _CZ_SEED_REL in \
    005_accounting_defaults.sql \
    006_account_templates.sql
  do
    _CZ_SEED_FILE="/app/database/seeds/$_CZ_SEED_REL"
    if [ ! -f "$_CZ_SEED_FILE" ]; then
      echo "ERROR: required seed artifact missing: $_CZ_SEED_FILE" >&2
      exit 1
    fi
    _MIGRATION_MYSQL "$DB_NAME" < "$_CZ_SEED_FILE"
  done
  # CZ-FRESH_ACCOUNTING_SEEDS_END
  echo "Accounting seed data imported."
else
  echo "Database has $_TABLE_COUNT tables — skipping baseline re-import."

    # Canonical migration execution path. The Node runner holds the MySQL advisory
    # lock and delegates file execution to scripts/migrate.sh (mysql CLI).
    echo "Applying pending migrations via canonical runner..."
    node /app/scripts/migrate.js
    echo "Migrations complete."

    # Role-template permission synchronization is OPT-IN and DISABLED by default.
    # It grants every permission in the current template set to every global role,
    # so enabling it implicitly would let an ordinary restart apply grants that
    # were never reviewed (the reason the P1 Inventory matrix was scoped manually).
    # Enable it only for an explicitly approved full sync:
    #   COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP=1
    # The script itself is add-only (no --prune), never touches organisation-scoped
    # roles, and fails closed without all three target-confirmation flags.
    # Migrations above are unaffected: they remain governed solely by
    # COURTZON_SKIP_STARTUP_DB_SYNC.
    if [ "${COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP:-0}" = "1" ]; then
      echo "Syncing role permissions from templates (opt-in)..."
      DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_USER="$DB_USER" DB_PASSWORD="$DB_PASSWORD" DB_NAME="$DB_NAME" \
        node /app/scripts/sync-role-permissions.mjs \
          --confirm-host="$DB_HOST" --confirm-port="$DB_PORT" --confirm-db="$DB_NAME" \
        || {
          _sync_exit=$?
          case "$_sync_exit" in
            2)
              echo "  ERROR: Permission sync refused the target confirmation (exit 2) — startup continues; permissions may be stale" >&2
              ;;
            *)
              echo "  ERROR: Permission sync failed (exit $_sync_exit) — startup continues; permissions may be stale" >&2
              ;;
          esac
        }
    else
      echo "Role permission sync skipped (opt-in only: set COURTZON_ROLE_PERMISSION_SYNC_ON_STARTUP=1 for an approved full sync)."
    fi
  fi # end empty/populated database branch
fi # end single startup DB-sync gate
# CZ-STARTUP_DB_SYNC_END

# CZ-035: the migration account is used only by the migration runner. Never
# pass its value, descriptor, or file path to the application server. Deliberate
# CLI invocations keep the normal G4 descriptor handoff below.
unset _MIGRATION_PASS
if cz_command_is_long_running_server "$@"; then
  unset DB_MIGRATION_USER
  unset DB_MIGRATION_PASSWORD
  unset DB_MIGRATION_PASSWORD_FILE
  unset CZ_SECRET_FD_DB_MIGRATION_PASSWORD
fi

# CZ-035-B: hand the descriptors of already-validated secrets to the command
# that is about to run as appuser, so a CLI does not reopen root-only files.
# Required mode only; no-op without bash. See load-file-secrets.sh for the
# trust model (descriptor possession, not an environment marker).
cz_export_secret_fds "$@"

echo "Starting backend as appuser..."
exec su-exec appuser:appgroup "$@"
