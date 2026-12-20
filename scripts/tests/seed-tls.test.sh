#!/usr/bin/env bash
# ============================================================================
# CourtZon — seed engine database TLS integration tests.  NO DATABASE.
#
# Copies the REAL scripts/seed.sh and backend/scripts/db-tls.sh into a temporary
# project tree and sources seed.sh (its main() is guarded), so the generated
# MYSQL_OPTS can be asserted without connecting to MySQL or running a seed.
# ============================================================================
set -u

ROOT="${COURTZON_PROJECT_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
ROOT="${ROOT//\\//}"
REAL_SEED="$ROOT/scripts/seed.sh"
REAL_MIGRATE="$ROOT/scripts/migrate.sh"
REAL_LIB="$ROOT/backend/scripts/db-tls.sh"
REAL_GUARD="$ROOT/backend/scripts/migration-guard.sh"

for f in "$REAL_SEED" "$REAL_MIGRATE" "$REAL_LIB" "$REAL_GUARD"; do
  if [ ! -f "$f" ]; then
    echo "FATAL: required file not found: $f" >&2
    exit 1
  fi
done

TMP="$(mktemp -d "${TMPDIR:-/tmp}/cz-seedtls.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

# Repo layout: <root>/scripts/{seed,migrate}.sh + <root>/backend/scripts/{db-tls,migration-guard}.sh
REPO_TREE="$TMP/repo"
mkdir -p "$REPO_TREE/scripts" "$REPO_TREE/backend/scripts" "$REPO_TREE/database/seeds" "$REPO_TREE/backups"
cp "$REAL_SEED" "$REPO_TREE/scripts/seed.sh"
cp "$REAL_MIGRATE" "$REPO_TREE/scripts/migrate.sh"
cp "$REAL_LIB" "$REPO_TREE/backend/scripts/db-tls.sh"
cp "$REAL_GUARD" "$REPO_TREE/backend/scripts/migration-guard.sh"

# Container layout: /app/scripts/{seed,migrate,db-tls,migration-guard}.sh (no backend/)
CONTAINER_TREE="$TMP/app"
mkdir -p "$CONTAINER_TREE/scripts" "$CONTAINER_TREE/database/seeds" "$CONTAINER_TREE/backups"
cp "$REAL_SEED" "$CONTAINER_TREE/scripts/seed.sh"
cp "$REAL_MIGRATE" "$CONTAINER_TREE/scripts/migrate.sh"
cp "$REAL_LIB" "$CONTAINER_TREE/scripts/db-tls.sh"
cp "$REAL_GUARD" "$CONTAINER_TREE/scripts/migration-guard.sh"

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); printf 'PASS  %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf 'FAIL  %s — %s\n' "$1" "$2"; }

ERRFILE="$TMP/stderr"
SOURCE_CODE=0
SOURCE_OUT=""
SOURCE_TAIL=""

# Source the seed engine in a subshell: top-level policy resolution runs, main()
# does not. Captures MYSQL_OPTS via a marker appended after sourcing.
source_seed() { # tree
  : > "$ERRFILE"
  SOURCE_OUT="$(
    (
      . "$1/scripts/seed.sh" >/dev/null 2>"$ERRFILE"
      printf 'MYSQL_OPTS:%s' "$MYSQL_OPTS"
    )
  )"
  SOURCE_CODE=$?
  case "$SOURCE_OUT" in
    MYSQL_OPTS:*) SOURCE_TAIL="${SOURCE_OUT#MYSQL_OPTS:}" ;;
    *) SOURCE_TAIL="" ;;
  esac
}

run_seed_client_call() { # tree args...
  _seed_tree="$1"
  shift
  (
    . "$_seed_tree/scripts/seed.sh" >/dev/null 2>"$ERRFILE" || exit $?
    mysql $MYSQL_ADMIN "$@"
  ) >/dev/null 2>>"$ERRFILE"
}

run_migrate_client_call() { # tree args...
  _migrate_tree="$1"
  shift
  (
    . "$_migrate_tree/scripts/migrate.sh" >/dev/null 2>"$ERRFILE" || exit $?
    mysql $MYSQL_ADMIN "$@"
  ) >/dev/null 2>>"$ERRFILE"
}

reset_fake_clients() {
  : > "$FAKE_CLIENT_LOG"
  MOCK_MYSQL_PATH="$FAKE_MYSQL_BIN"
  MOCK_MARIADB_PATH="$FAKE_MARIADB_BIN"
  printf '%s\n' "$MOCK_MYSQL8_VERSION" > "$FAKE_MYSQL_VERSION_FILE"
  printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
  printf '%s\n' "$MOCK_MARIADB_VERSION" > "$FAKE_MARIADB_VERSION_FILE"
  printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
}

reset_env() {
  unset DB_TLS_MODE DB_TLS_CA_PATH COURTZON_MIGRATION_ENV NODE_ENV DB_PASSWORD MYSQL_ROOT_PASSWORD
  unset DB_HOST DB_PORT DB_USER DB_NAME
}

assert_equals() {
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "expected [$2], got [$3]"; fi
}
assert_contains() {
  case "$3" in
    *"$2"*) ok "$1" ;;
    *) bad "$1" "expected to contain [$2], got [$3]" ;;
  esac
}
assert_not_contains() {
  case "$3" in
    *"$2"*) bad "$1" "must NOT contain [$2], got [$3]" ;;
    *) ok "$1" ;;
  esac
}
assert_succeeds() {
  if [ "$SOURCE_CODE" -eq 0 ]; then ok "$1"; else bad "$1" "expected exit 0, got $SOURCE_CODE (stderr: $(cat "$ERRFILE" 2>/dev/null))"; fi
}
assert_fails() {
  if [ "$SOURCE_CODE" -ne 0 ]; then ok "$1"; else bad "$1" "expected a non-zero exit, got 0"; fi
}

CA="$TMP/ca.pem"
printf '%s\n' "-----BEGIN CERTIFICATE-----" "MIIBtest" "-----END CERTIFICATE-----" > "$CA"

# Deterministic CLI mocks: tests must not depend on whichever MySQL or MariaDB
# client happens to be installed on the host. Default to MariaDB so the
# existing seeding assertions remain unchanged.
MOCK_CLIENT_KIND="mariadb"
MOCK_MARIADB_CLIENT_KIND="mariadb"
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
MOCK_MYSQL_PATH=""
MOCK_MARIADB_PATH=""
MOCK_MYSQL8_VERSION='mysql  Ver 8.0.39-0ubuntu0.24.04.1 for Linux on x86_64 ((Ubuntu))'
MOCK_MYSQL_LEGACY_VERSION='mysql  Ver 14.14 Distrib 5.7.44, for Linux (x86_64) using EditLine wrapper'
MOCK_MARIADB_VERSION='mysql  Ver 15.1 Distrib 10.11.13-MariaDB, for debian-linux-gnu (x86_64) using EditLine wrapper'

# Executable-level fixtures (paths intentionally contain spaces). Outputs and
# exit statuses come from control files so the sanitized `env -i` probe works.
FAKE_CLIENT_LOG="$TMP/client-calls.log"
FAKE_CLIENT_ROOT="$TMP/fake clients"
FAKE_CONTROL_ROOT="$TMP/fake client control"
FAKE_MYSQL_BIN="$FAKE_CLIENT_ROOT/mysql client/bin/mysql"
FAKE_MARIADB_BIN="$FAKE_CLIENT_ROOT/mariadb client/bin/mariadb"
FAKE_MYSQL_VERSION_FILE="$FAKE_CONTROL_ROOT/mysql.version"
FAKE_MYSQL_EXIT_FILE="$FAKE_CONTROL_ROOT/mysql.exit"
FAKE_MARIADB_VERSION_FILE="$FAKE_CONTROL_ROOT/mariadb.version"
FAKE_MARIADB_EXIT_FILE="$FAKE_CONTROL_ROOT/mariadb.exit"
mkdir -p "$(dirname "$FAKE_MYSQL_BIN")" "$(dirname "$FAKE_MARIADB_BIN")" "$FAKE_CONTROL_ROOT"
write_fake_client() { # path versionFile exitFile
  cat > "$1" <<EOF
#!/bin/sh
printf '%s|%s\n' "\$0" "\$*" >> "$FAKE_CLIENT_LOG"
case " \$* " in
  *" --version "*)
    if [ -s "$2" ]; then
      IFS= read -r _cz_ver < "$2" || true
      printf '%s\n' "\$_cz_ver"
    fi
    _cz_exit=0
    if [ -s "$3" ]; then
      IFS= read -r _cz_exit < "$3" || true
    fi
    exit "\${_cz_exit:-0}"
    ;;
esac
exit 0
EOF
  chmod +x "$1"
}
write_fake_client "$FAKE_MYSQL_BIN" "$FAKE_MYSQL_VERSION_FILE" "$FAKE_MYSQL_EXIT_FILE"
write_fake_client "$FAKE_MARIADB_BIN" "$FAKE_MARIADB_VERSION_FILE" "$FAKE_MARIADB_EXIT_FILE"

sync_fake_controls() {
  case "$MOCK_CLIENT_KIND" in
    mysql)
      printf '%s\n' "$MOCK_MYSQL8_VERSION" > "$FAKE_MYSQL_VERSION_FILE"
      printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
    legacy-mysql)
      printf '%s\n' "$MOCK_MYSQL_LEGACY_VERSION" > "$FAKE_MYSQL_VERSION_FILE"
      printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
    mariadb)
      printf '%s\n' "$MOCK_MARIADB_VERSION" > "$FAKE_MYSQL_VERSION_FILE"
      printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
    unknown)
      printf '%s\n' 'mystery-client 1.0' > "$FAKE_MYSQL_VERSION_FILE"
      printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
    probe-fails)
      : > "$FAKE_MYSQL_VERSION_FILE"
      printf '127\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
    *)
      printf '%s\n' 'mystery-client 1.0' > "$FAKE_MYSQL_VERSION_FILE"
      printf '0\n' > "$FAKE_MYSQL_EXIT_FILE"
      ;;
  esac
  case "$MOCK_MARIADB_CLIENT_KIND" in
    mysql)
      printf '%s\n' "$MOCK_MYSQL8_VERSION" > "$FAKE_MARIADB_VERSION_FILE"
      printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
    legacy-mysql)
      printf '%s\n' "$MOCK_MYSQL_LEGACY_VERSION" > "$FAKE_MARIADB_VERSION_FILE"
      printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
    mariadb)
      printf '%s\n' "$MOCK_MARIADB_VERSION" > "$FAKE_MARIADB_VERSION_FILE"
      printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
    unknown)
      printf '%s\n' 'mystery-client 1.0' > "$FAKE_MARIADB_VERSION_FILE"
      printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
    probe-fails)
      : > "$FAKE_MARIADB_VERSION_FILE"
      printf '127\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
    *)
      printf '%s\n' 'mystery-client 1.0' > "$FAKE_MARIADB_VERSION_FILE"
      printf '0\n' > "$FAKE_MARIADB_EXIT_FILE"
      ;;
  esac
}
sync_fake_controls
: > "$FAKE_CLIENT_LOG"

command() {
  if [ "$1" = "-v" ] && [ "$2" = "mysql" ]; then
    if [ "$MOCK_MYSQL_AVAILABLE" = "1" ]; then
      if [ -n "$MOCK_MYSQL_PATH" ]; then
        printf '%s\n' "$MOCK_MYSQL_PATH"
      else
        sync_fake_controls
        printf '%s\n' "$FAKE_MYSQL_BIN"
      fi
      return 0
    fi
    return 1
  fi
  if [ "$1" = "-v" ] && [ "$2" = "mariadb" ]; then
    if [ "$MOCK_MARIADB_AVAILABLE" = "1" ]; then
      if [ -n "$MOCK_MARIADB_PATH" ]; then
        printf '%s\n' "$MOCK_MARIADB_PATH"
      else
        sync_fake_controls
        printf '%s\n' "$FAKE_MARIADB_BIN"
      fi
      return 0
    fi
    return 1
  fi
  builtin command "$@"
}

# ── 1. local environment default (compatibility) ─────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=local
source_seed "$REPO_TREE"
assert_succeeds "TEST 1: local + unset DB_TLS_MODE sources"
assert_contains "TEST 1b: local default selects --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"
assert_not_contains "TEST 1c: local default does not require TLS" "--ssl-verify-server-cert" "$SOURCE_TAIL"
assert_equals "TEST 1d: existing host/port/db arguments preserved" \
  "-h localhost -P 3307 -u root --skip-ssl" "$SOURCE_TAIL"

# ── 2. explicit disable ──────────────────────────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_succeeds "TEST 2: explicit disable sources"
assert_contains "TEST 2b: disable maps to --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"

# ── 3. require ───────────────────────────────────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=require
source_seed "$REPO_TREE"
assert_succeeds "TEST 3: require sources"
assert_contains "TEST 3b: require requests TLS" "--ssl" "$SOURCE_TAIL"
assert_contains "TEST 3c: require does not verify identity" "--skip-ssl-verify-server-cert" "$SOURCE_TAIL"
assert_not_contains "TEST 3d: require does not fall back to plaintext" "--skip-ssl " "$SOURCE_TAIL "

# ── 4. verify-ca ─────────────────────────────────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=verify-ca
export DB_TLS_CA_PATH="$CA"
source_seed "$REPO_TREE"
assert_succeeds "TEST 4: verify-ca sources with a readable CA"
assert_contains "TEST 4b: verify-ca passes the CA file" "--ssl-ca=$CA" "$SOURCE_TAIL"
assert_contains "TEST 4c: verify-ca enables certificate verification" "--ssl-verify-server-cert" "$SOURCE_TAIL"
assert_not_contains "TEST 4d: verify-ca never disables verification" "--skip-ssl-verify-server-cert" "$SOURCE_TAIL"

# ── 5. invalid mode fails safely ─────────────────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=preferred
source_seed "$REPO_TREE"
assert_fails "TEST 5: invalid mode aborts before any connection"
assert_contains "TEST 5b: error names the invalid mode" "invalid DB_TLS_MODE 'preferred'" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 6. verify-ca without CA fails safely ─────────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=verify-ca
source_seed "$REPO_TREE"
assert_fails "TEST 6: verify-ca without DB_TLS_CA_PATH aborts"
assert_contains "TEST 6b: error names DB_TLS_CA_PATH" "DB_TLS_CA_PATH" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 7. UNKNOWN environment fails closed ──────────────────────────────────────
reset_env
source_seed "$REPO_TREE"
assert_fails "TEST 7: unknown environment + unset mode aborts"
assert_contains "TEST 7b: error explains the unknown environment" "cannot be classified" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 8. explicit disable outside local warns ──────────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_succeeds "TEST 8: explicit disable outside local still sources"
assert_contains "TEST 8b: explicit disable warns" "NOT encrypted" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 9. secrets never appear ──────────────────────────────────────────────────
SECRET='sup3r-secret-seed-password'
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_PASSWORD="$SECRET"
export MYSQL_ROOT_PASSWORD="$SECRET"
export DB_TLS_MODE=nonsense
source_seed "$REPO_TREE"
assert_fails "TEST 9: invalid mode aborts with a secret in env"
assert_not_contains "TEST 9b: error never leaks the password" "$SECRET" "$(cat "$ERRFILE" 2>/dev/null)"
reset_env
export DB_TLS_MODE=verify-ca
export DB_TLS_CA_PATH="$TMP/missing.pem"
source_seed "$REPO_TREE"
assert_fails "TEST 9c: missing CA aborts with a secret in env"
assert_not_contains "TEST 9d: CA error never leaks the password" "$SECRET" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 10. container layout (/app/scripts, no backend/) ─────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=local
source_seed "$CONTAINER_TREE"
assert_succeeds "TEST 10: container layout resolves the policy library"
assert_contains "TEST 10b: container layout still selects --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"

reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=verify-ca
export DB_TLS_CA_PATH="$CA"
source_seed "$CONTAINER_TREE"
assert_succeeds "TEST 10c: container layout supports verify-ca"
assert_contains "TEST 10d: container layout passes the CA" "--ssl-ca=$CA" "$SOURCE_TAIL"

# ── 11. missing policy library fails closed ──────────────────────────────────
BROKEN_TREE="$TMP/broken"
mkdir -p "$BROKEN_TREE/scripts" "$BROKEN_TREE/database/seeds"
cp "$REAL_SEED" "$BROKEN_TREE/scripts/seed.sh"
reset_env
export COURTZON_MIGRATION_ENV=local
source_seed "$BROKEN_TREE"
assert_fails "TEST 11: missing policy library aborts"
assert_contains "TEST 11b: error explains the missing library" "policy library not found" "$(cat "$ERRFILE" 2>/dev/null)"

# ── 12. policy summary is printed for operators ──────────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=local
POLICY_LINE="$(
  (
    . "$REPO_TREE/scripts/seed.sh" 2>/dev/null
  ) | head -n 1
)"
assert_equals "TEST 12: startup prints the resolved policy" \
  "Database TLS policy: disable (plaintext)" "$POLICY_LINE"

# ── 13. MySQL 8 client uses --ssl-mode=DISABLED (local default + disable) ───
MOCK_CLIENT_KIND=mysql
reset_env
export COURTZON_MIGRATION_ENV=local
source_seed "$REPO_TREE"
assert_succeeds "TEST 13: MySQL 8 client + local default sources"
assert_contains "TEST 13b: MySQL 8 local default uses --ssl-mode=DISABLED" "--ssl-mode=DISABLED" "$SOURCE_TAIL"
assert_not_contains "TEST 13c: MySQL 8 does not receive MariaDB --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"

reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_succeeds "TEST 14: MySQL 8 client + explicit disable sources"
assert_contains "TEST 14b: explicit disable with MySQL 8 uses --ssl-mode=DISABLED" "--ssl-mode=DISABLED" "$SOURCE_TAIL"

# ── 15. MariaDB client keeps --skip-ssl ─────────────────────────────────────
MOCK_CLIENT_KIND=mariadb
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_succeeds "TEST 15: MariaDB client + disable sources"
assert_contains "TEST 15b: MariaDB client keeps --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"
assert_not_contains "TEST 15c: MariaDB does not receive MySQL --ssl-mode=DISABLED" "--ssl-mode=DISABLED" "$SOURCE_TAIL"

# ── 16. unknown client output fails closed for disable ──────────────────────
MOCK_CLIENT_KIND=unknown
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_fails "TEST 16: unknown client + disable aborts"
assert_contains "TEST 16b: error explains unidentified client" "could not be identified" "$(cat "$ERRFILE" 2>/dev/null)"
assert_equals "TEST 16c: no seed TLS args emitted on failure" "" "$SOURCE_TAIL"

# ── 17. require unchanged with a MySQL 8 client ─────────────────────────────
MOCK_CLIENT_KIND=mysql
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=require
source_seed "$REPO_TREE"
assert_succeeds "TEST 17: MySQL 8 client + require sources"
assert_equals "TEST 17b: require flags unchanged for MySQL 8 client" \
  "-h localhost -P 3307 -u root --ssl --skip-ssl-verify-server-cert" "$SOURCE_TAIL"

# ── 18. verify-ca unchanged with a MySQL 8 client ───────────────────────────
reset_env
export COURTZON_MIGRATION_ENV=production
export DB_TLS_MODE=verify-ca
export DB_TLS_CA_PATH="$CA"
source_seed "$REPO_TREE"
assert_succeeds "TEST 18: MySQL 8 client + verify-ca sources"
assert_equals "TEST 18b: verify-ca flags unchanged for MySQL 8 client" \
  "-h localhost -P 3307 -u root --ssl --ssl-ca=$CA --ssl-verify-server-cert" "$SOURCE_TAIL"
MOCK_CLIENT_KIND=mariadb

# ── 19. fallback to available mariadb after failed mysql probe sources ──────
MOCK_CLIENT_KIND=probe-fails
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
MOCK_MARIADB_CLIENT_KIND=mariadb
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
source_seed "$REPO_TREE"
assert_succeeds "TEST 19: failed mysql probe falls back to mariadb"
assert_contains "TEST 19b: mariadb fallback uses --skip-ssl" "--skip-ssl" "$SOURCE_TAIL"

MOCK_CLIENT_KIND=mariadb
MOCK_MARIADB_CLIENT_KIND=mariadb
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
MOCK_MYSQL_PATH=""
MOCK_MARIADB_PATH=""

# Executable-level identity tests: inspected executable == spawned executable.
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 20: seed MySQL 8 executable call succeeds"
assert_equals "TEST 20b: seed inspected exact spaced executable path" \
  "$FAKE_MYSQL_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 20c: seed spawned the same inspected executable" \
  "$FAKE_MYSQL_BIN|-h localhost -P 3307 -u root --ssl-mode=DISABLED" \
  "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_equals "TEST 20d: seed made exactly one probe and one CLI call" "2" "$(wc -l < "$FAKE_CLIENT_LOG" | tr -d '[:space:]')"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 21: seed with both clients, MySQL selected"
assert_equals "TEST 21b: seed probed mysql only" "$FAKE_MYSQL_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 21c: seed spawned mysql with MySQL 8 disable flag" \
  "$FAKE_MYSQL_BIN|-h localhost -P 3307 -u root --ssl-mode=DISABLED" \
  "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 21d: seed never used mariadb when mysql was selected" "$FAKE_MARIADB_BIN|" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
printf '127\n' > "$FAKE_MYSQL_EXIT_FILE"
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 22: seed falls back to mariadb after failed mysql probe"
assert_equals "TEST 22b: first probe was mysql" "$FAKE_MYSQL_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_equals "TEST 22c: second probe was mariadb" "$FAKE_MARIADB_BIN|--version" "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 22d: seed spawned the inspected mariadb executable" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3307 -u root --skip-ssl" \
  "$(sed -n '3p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 22e: fallback did not spawn mysql" "$FAKE_MYSQL_BIN|-h" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
printf '%s\n' 'mystery-client 1.0' > "$FAKE_MYSQL_VERSION_FILE"
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 23: seed falls back to mariadb after unknown mysql output"
assert_equals "TEST 23b: mariadb probe followed unknown mysql" "$FAKE_MARIADB_BIN|--version" "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 23c: seed spawned mariadb with --skip-ssl" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3307 -u root --skip-ssl" \
  "$(sed -n '3p' "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=0
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 24: seed MariaDB-only environment succeeds"
assert_equals "TEST 24b: mariadb probe was first and only probe" "$FAKE_MARIADB_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 24c: seed invoked the resolved mariadb executable" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3307 -u root --skip-ssl" \
  "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 24d: seed never touched missing mysql" "$FAKE_MYSQL_BIN" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=0
MOCK_MARIADB_AVAILABLE=0
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_fails "TEST 25: seed without any client fails closed"
assert_contains "TEST 25b: seed error explains unidentified client" "could not be identified" "$(cat "$ERRFILE" 2>/dev/null)"
assert_equals "TEST 25c: seed spawned no client" "0" "$(wc -l < "$FAKE_CLIENT_LOG" | tr -d '[:space:]')"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
printf '127\n' > "$FAKE_MYSQL_EXIT_FILE"
printf '127\n' > "$FAKE_MARIADB_EXIT_FILE"
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_seed_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_fails "TEST 26: seed fails closed when both probes fail"
assert_equals "TEST 26b: both probes attempted, no spawn" "2" "$(wc -l < "$FAKE_CLIENT_LOG" | tr -d '[:space:]')"
assert_not_contains "TEST 26c: no CLI operation spawned after failed probes" "|-h" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_migrate_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 27: migrate MySQL 8 executable call succeeds"
assert_equals "TEST 27b: migrate inspected exact spaced executable path" \
  "$FAKE_MYSQL_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 27c: migrate spawned the same inspected executable" \
  "$FAKE_MYSQL_BIN|-h localhost -P 3306 -u root --ssl-mode=DISABLED" \
  "$(sed -n '2p' "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
printf '%s\n' 'mystery-client 1.0' > "$FAKE_MYSQL_VERSION_FILE"
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_migrate_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 28: migrate falls back to mariadb after unknown mysql output"
assert_equals "TEST 28b: migrate probed mysql then mariadb" \
  "$FAKE_MARIADB_BIN|--version" "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 28c: migrate spawned inspected mariadb with --skip-ssl" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3306 -u root --skip-ssl" \
  "$(sed -n '3p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 28d: migrate fallback did not spawn mysql" "$FAKE_MYSQL_BIN|-h" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=0
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_migrate_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 29: migrate MariaDB-only environment succeeds"
assert_contains "TEST 29b: migrate spawned resolved mariadb with --skip-ssl" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3306 -u root --skip-ssl" \
  "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 29c: migrate never touched missing mysql" "$FAKE_MYSQL_BIN" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_MYSQL_AVAILABLE=0
MOCK_MARIADB_AVAILABLE=0
reset_fake_clients
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_migrate_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_fails "TEST 30: migrate without any client fails closed"
assert_contains "TEST 30b: migrate error explains unidentified client" "could not be identified" "$(cat "$ERRFILE" 2>/dev/null)"
assert_equals "TEST 30c: migrate spawned no client" "0" "$(wc -l < "$FAKE_CLIENT_LOG" | tr -d '[:space:]')"

MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=1
reset_fake_clients
printf '127\n' > "$FAKE_MYSQL_EXIT_FILE"
reset_env
export COURTZON_MIGRATION_ENV=local
export DB_TLS_MODE=disable
run_migrate_client_call "$REPO_TREE" -N -e "SELECT 1"
SOURCE_CODE=$?
assert_succeeds "TEST 31: migrate falls back to mariadb after failed mysql probe"
assert_equals "TEST 31b: migrate probed mysql first" "$FAKE_MYSQL_BIN|--version" "$(sed -n '1p' "$FAKE_CLIENT_LOG")"
assert_equals "TEST 31c: migrate probed mariadb second" "$FAKE_MARIADB_BIN|--version" "$(sed -n '2p' "$FAKE_CLIENT_LOG")"
assert_contains "TEST 31d: migrate spawned inspected mariadb with --skip-ssl" \
  "$FAKE_MARIADB_BIN|-h localhost -P 3306 -u root --skip-ssl" "$(sed -n '3p' "$FAKE_CLIENT_LOG")"
assert_not_contains "TEST 31e: migrate fallback did not spawn mysql" "$FAKE_MYSQL_BIN|-h" "$(cat "$FAKE_CLIENT_LOG")"

MOCK_CLIENT_KIND=mariadb
MOCK_MARIADB_CLIENT_KIND=mariadb
MOCK_MYSQL_AVAILABLE=1
MOCK_MARIADB_AVAILABLE=0
MOCK_MYSQL_PATH=""
MOCK_MARIADB_PATH=""

# ── summary ──────────────────────────────────────────────────────────────────
echo
echo "PASSED: $PASS   FAILED: $FAIL"
if [ "$FAIL" -ne 0 ]; then
  echo "SEED TLS INTEGRATION TESTS FAILED" >&2
  exit 1
fi
echo "ALL SEED TLS INTEGRATION TESTS PASSED"
