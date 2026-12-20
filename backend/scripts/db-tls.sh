#!/bin/sh
# ============================================================================
# CourtZon — Unified database TLS policy (shell / MySQL-compatible CLI side)
#
# SINGLE SOURCE OF TRUTH for how MySQL/MariaDB command-line clients negotiate
# TLS. Sourced by BOTH shell execution paths:
#   - backend/docker-entrypoint.sh   (table count, baseline/seed import, stamping)
#   - scripts/migrate.sh             (migration SQL execution)
#
# The Node half of the same policy lives in backend/scripts/db-tls.js. Both
# implement the identical mode table — change them together:
#
#   DB_TLS_MODE=disable    -> --ssl-mode=DISABLED (MySQL 8+ client) or
#                             --skip-ssl (MariaDB client; unknown fails closed)
#   DB_TLS_MODE=require    -> --ssl --skip-ssl-verify-server-cert
#   DB_TLS_MODE=verify-ca  -> --ssl --ssl-ca=$DB_TLS_CA_PATH --ssl-verify-server-cert
#
# Rules:
#   * Unset DB_TLS_MODE defaults to `disable` ONLY for an explicitly classified
#     local environment (COURTZON_MIGRATION_ENV=local, or NODE_ENV=development/
#     test); non-local environments fail fast.
#   * An UNKNOWN environment (both signals unset) is not local: it fails fast
#     unless DB_TLS_MODE is set explicitly.
#   * Every variable is normalised by trimming leading/trailing whitespace and
#     lowercasing; internal whitespace is preserved so `dis able` is rejected.
#   * Unknown values fail fast.
#   * Disable-mode CLI flags are client-aware: MySQL 8+ clients reject
#     --skip-ssl and require --ssl-mode=DISABLED; MariaDB clients use
#     --skip-ssl. Client identity is established from `<client> --version`
#     output only (never a database connection): mysql is probed first, then
#     mariadb. An unidentified or missing client fails closed for disable.
#     `Distrib` alone is NOT a MariaDB marker; MariaDB must be named explicitly.
#   * verify-ca requires a readable, non-empty PEM file at DB_TLS_CA_PATH and
#     never falls back to another mode.
#   * Messages never contain passwords or credentials.
#
# POSIX sh only (the entrypoint is #!/bin/sh): no arrays, no `local`.
# Sets on success:
#   DB_TLS_MODE_RESOLVED   effective mode (disable|require|verify-ca)
#   DB_TLS_ENVIRONMENT     local | non-local | unknown
#   DB_TLS_CLIENT_BIN      exact resolved executable path/name that was probed
#   DB_TLS_CLIENT_KIND     verified client kind (mysql|mariadb)
#   DB_TLS_CLI_ARGS        flags to append to that exact MySQL/MariaDB client
#   DB_TLS_WARNINGS        non-fatal warning text (may be empty)
# ============================================================================

DB_TLS_MODE_RESOLVED=""
DB_TLS_ENVIRONMENT=""
DB_TLS_CLIENT_BIN=""
DB_TLS_CLIENT_KIND="unknown"
DB_TLS_CLI_ARGS=""
DB_TLS_WARNINGS=""

db_tls_supported_modes() {
  printf '%s\n' "disable require verify-ca"
}

# Shared normalisation: trim leading/trailing whitespace, then lowercase.
# Internal whitespace is preserved so `dis able` is rejected — identical to
# normalizeEnvValue() in backend/scripts/db-tls.js.
db_tls_normalize() {
  printf '%s' "${1:-}" \
    | tr '[:upper:]' '[:lower:]' \
    | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

# Classify the deployment environment — mirrors classifyDatabaseEnvironment().
# Precedence: explicit COURTZON_MIGRATION_ENV wins; else NODE_ENV; if both are
# unset/empty the environment is `unknown` (never implicitly local).
db_tls_environment() {
  _db_tls_mig_env=$(db_tls_normalize "${COURTZON_MIGRATION_ENV:-}")
  if [ -n "$_db_tls_mig_env" ]; then
    if [ "$_db_tls_mig_env" = "local" ]; then
      printf '%s' "local"
    else
      printf '%s' "non-local"
    fi
    return 0
  fi

  _db_tls_node_env=$(db_tls_normalize "${NODE_ENV:-}")
  if [ -z "$_db_tls_node_env" ]; then
    printf '%s' "unknown"
    return 0
  fi
  case "$_db_tls_node_env" in
    development|test) printf '%s' "local" ;;
    *) printf '%s' "non-local" ;;
  esac
}

# True only for an explicitly classified local environment.
db_tls_is_local() {
  [ "$(db_tls_environment)" = "local" ]
}

db_tls_fail() {
  echo "FATAL: database TLS policy: $*" >&2
  return 1
}

# Identify the exact database CLI executable and its verified client kind in
# one pass, without opening a database connection. Probe mysql first to match
# scripts/migrate.sh and scripts/seed.sh, then fall back to mariadb if mysql is
# missing, its probe fails, or its output is not identifiable. MariaDB requires
# an explicit "MariaDB" marker; "Distrib" alone is not enough. On success both
# DB_TLS_CLIENT_BIN (exact resolved path/name) and DB_TLS_CLIENT_KIND are set.
# On failure DB_TLS_CLIENT_BIN is empty and DB_TLS_CLIENT_KIND is "unknown".
db_tls_resolve_client() {
  DB_TLS_CLIENT_BIN=""
  DB_TLS_CLIENT_KIND="unknown"
  for _db_tls_client_candidate in mysql mariadb; do
    if ! command -v "$_db_tls_client_candidate" >/dev/null 2>&1; then
      continue
    fi
    _db_tls_client_bin=$(command -v "$_db_tls_client_candidate" 2>/dev/null || true)
    if [ -z "$_db_tls_client_bin" ]; then
      continue
    fi
    # Probe with a minimal allowlisted environment so database credentials
    # (DB_PASSWORD, MYSQL_PWD, secrets, etc.) never reach the client process.
    if ! command -v env >/dev/null 2>&1; then
      continue
    fi
    if ! _db_tls_client_version=$(
      env -i \
        PATH="${PATH:-}" \
        HOME="${HOME:-}" \
        USERPROFILE="${USERPROFILE:-}" \
        SystemRoot="${SystemRoot:-}" \
        SYSTEMROOT="${SYSTEMROOT:-}" \
        ComSpec="${ComSpec:-}" \
        PATHEXT="${PATHEXT:-}" \
        LANG="${LANG:-}" \
        LC_ALL="${LC_ALL:-}" \
        LC_CTYPE="${LC_CTYPE:-}" \
        TMPDIR="${TMPDIR:-}" \
        TEMP="${TEMP:-}" \
        TMP="${TMP:-}" \
        LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}" \
        DYLD_LIBRARY_PATH="${DYLD_LIBRARY_PATH:-}" \
        "$_db_tls_client_bin" --version 2>/dev/null
    ); then
      continue
    fi
    _db_tls_client_version=$(db_tls_normalize "$_db_tls_client_version")
    case "$_db_tls_client_version" in
      *mariadb*)
        DB_TLS_CLIENT_BIN="$_db_tls_client_bin"
        DB_TLS_CLIENT_KIND="mariadb"
        return 0
        ;;
      *mysql*)
        DB_TLS_CLIENT_BIN="$_db_tls_client_bin"
        DB_TLS_CLIENT_KIND="mysql"
        return 0
        ;;
    esac
  done
  return 1
}

# Backward-compatible kind-only query (used by tests/diagnostics).
db_tls_client_kind() {
  db_tls_resolve_client || true
  printf '%s' "$DB_TLS_CLIENT_KIND"
}

# Resolve the effective policy. Returns 1 (and prints to stderr) on failure.
db_tls_resolve() {
  DB_TLS_MODE_RESOLVED=""
  DB_TLS_ENVIRONMENT=""
  DB_TLS_CLIENT_BIN=""
  DB_TLS_CLIENT_KIND="unknown"
  DB_TLS_CLI_ARGS=""
  DB_TLS_WARNINGS=""

  _db_tls_env=$(db_tls_environment)
  DB_TLS_ENVIRONMENT="$_db_tls_env"

  _db_tls_mode=$(db_tls_normalize "${DB_TLS_MODE:-}")

  if [ -z "$_db_tls_mode" ]; then
    case "$_db_tls_env" in
      local) _db_tls_mode="disable" ;;
      non-local)
        db_tls_fail "DB_TLS_MODE is not set. Non-local deployments must choose an explicit policy: disable, require or verify-ca (COURTZON_MIGRATION_ENV/NODE_ENV report a non-local environment). Refusing to fall back to plaintext."
        return 1
        ;;
      *)
        db_tls_fail "DB_TLS_MODE is not set and the deployment environment cannot be classified (COURTZON_MIGRATION_ENV and NODE_ENV are both unset). Set DB_TLS_MODE explicitly to one of: disable, require, verify-ca. Refusing to infer local plaintext from missing environment variables."
        return 1
        ;;
    esac
  fi

  case "$_db_tls_mode" in
    disable|require|verify-ca) ;;
    *)
      db_tls_fail "invalid DB_TLS_MODE '$_db_tls_mode'. Expected one of: $(db_tls_supported_modes | tr '\n' ' ' | sed 's/ $//')"
      return 1
      ;;
  esac

  if [ "$_db_tls_mode" = "disable" ] && [ "$_db_tls_env" != "local" ]; then
    if [ "$_db_tls_env" = "non-local" ]; then
      DB_TLS_WARNINGS="WARNING: DB_TLS_MODE=disable is explicitly set in a non-local environment — database traffic is NOT encrypted."
    else
      DB_TLS_WARNINGS="WARNING: DB_TLS_MODE=disable is explicitly set while the deployment environment cannot be classified (COURTZON_MIGRATION_ENV and NODE_ENV are both unset) — database traffic is NOT encrypted."
    fi
  fi

  case "$_db_tls_mode" in
    disable)
      # CLI arguments are selected after resolving the exact client binary.
      ;;
    require)
      DB_TLS_CLI_ARGS="--ssl --skip-ssl-verify-server-cert"
      ;;
    verify-ca)
      if [ -z "${DB_TLS_CA_PATH:-}" ]; then
        db_tls_fail "DB_TLS_MODE=verify-ca requires DB_TLS_CA_PATH to point at the PEM CA certificate used to sign the MySQL server certificate."
        return 1
      fi
      case "$DB_TLS_CA_PATH" in
        *[[:space:]]*)
          db_tls_fail "DB_TLS_CA_PATH must not contain whitespace: the shell runner and the Node driver must resolve the identical path."
          return 1
          ;;
      esac
      if [ ! -e "$DB_TLS_CA_PATH" ]; then
        db_tls_fail "DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH does not exist or is not accessible: $DB_TLS_CA_PATH"
        return 1
      fi
      if [ ! -f "$DB_TLS_CA_PATH" ]; then
        db_tls_fail "DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not a regular file: $DB_TLS_CA_PATH"
        return 1
      fi
      if [ ! -r "$DB_TLS_CA_PATH" ]; then
        db_tls_fail "DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not readable: $DB_TLS_CA_PATH"
        return 1
      fi
      if [ ! -s "$DB_TLS_CA_PATH" ]; then
        db_tls_fail "DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is empty: $DB_TLS_CA_PATH"
        return 1
      fi
      if ! grep -q "BEGIN CERTIFICATE" "$DB_TLS_CA_PATH" 2>/dev/null; then
        db_tls_fail "DB_TLS_MODE=verify-ca: DB_TLS_CA_PATH is not a PEM certificate file: $DB_TLS_CA_PATH"
        return 1
      fi
      DB_TLS_CLI_ARGS="--ssl --ssl-ca=$DB_TLS_CA_PATH --ssl-verify-server-cert"
      ;;
  esac

  # Resolve and verify the exact CLI executable for every supported mode.
  # Consumers must invoke DB_TLS_CLIENT_BIN so the probed executable and the
  # executable receiving DB_TLS_CLI_ARGS are always identical.
  if ! db_tls_resolve_client; then
    db_tls_fail "DB_TLS_MODE=${_db_tls_mode} requires an identifiable MySQL or MariaDB command-line client, but the client could not be identified from missing binaries or --version output. Install/verify mysql or mariadb, or use an explicit supported TLS mode. Refusing to launch an unidentified client."
    return 1
  fi

  if [ "$_db_tls_mode" = "disable" ]; then
    case "$DB_TLS_CLIENT_KIND" in
      mysql)
        DB_TLS_CLI_ARGS="--ssl-mode=DISABLED"
        ;;
      mariadb)
        DB_TLS_CLI_ARGS="--skip-ssl"
        ;;
      *)
        db_tls_fail "DB_TLS_MODE=disable requires an identifiable MySQL or MariaDB command-line client, but the client could not be identified from missing binaries or --version output. Install/verify mysql or mariadb, or use an explicit supported TLS mode. Refusing to launch an unidentified client."
        return 1
        ;;
    esac
  fi

  DB_TLS_MODE_RESOLVED="$_db_tls_mode"
  return 0
}

# Secret-free one-line description safe to log at startup.
db_tls_describe() {
  case "${DB_TLS_MODE_RESOLVED:-}" in
    disable) printf '%s' "disable (plaintext)" ;;
    require) printf '%s' "require (encrypted; server certificate not verified)" ;;
    verify-ca) printf '%s' "verify-ca (encrypted; CA + hostname verified via $DB_TLS_CA_PATH)" ;;
    *) printf '%s' "${DB_TLS_MODE_RESOLVED:-<unresolved>}" ;;
  esac
}
