#!/usr/bin/env bash
# ============================================================================
# CourtZon — focused executable-identity test for backend/docker-entrypoint.sh.
# NO Docker, NO database, NO Redis, NO network. All external commands are
# mocked; the entrypoint copy is path-rewritten only from /app to a temp dir.
# ============================================================================
set -u

ROOT="${COURTZON_PROJECT_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
ROOT="${ROOT//\\//}"
ENTRYPOINT="$ROOT/backend/docker-entrypoint.sh"
for f in "$ENTRYPOINT" \
         "$ROOT/backend/scripts/load-file-secrets.sh" \
         "$ROOT/backend/scripts/startup-db-sync.sh" \
         "$ROOT/backend/scripts/migration-guard.sh" \
         "$ROOT/backend/scripts/db-tls.sh"; do
  if [ ! -f "$f" ]; then
    echo "FATAL: required file not found: $f" >&2
    exit 1
  fi
done

TMP="$(mktemp -d "${TMPDIR:-/tmp}/cz-entrypoint-tls.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

APP_DIR="$TMP/app"
SCRIPTS_DIR="$APP_DIR/scripts"
FAKEBIN="$TMP/fakebin"
CONTROL_ROOT="$TMP/control"
FAKE_CLIENT_ROOT="$TMP/fake clients"
MYSQL_BIN="$FAKE_CLIENT_ROOT/mysql client/bin/mysql"
MARIADB_BIN="$FAKE_CLIENT_ROOT/mariadb client/bin/mariadb"
CLIENT_LOG="$TMP/client-calls.log"
ENTRY_LOG="$TMP/entry-calls.log"
PRELUDE="$TMP/command-prelude.sh"
ENTRY_COPY="$TMP/docker-entrypoint.sh"

mkdir -p "$SCRIPTS_DIR" "$FAKEBIN" "$CONTROL_ROOT" \
  "$(dirname "$MYSQL_BIN")" "$(dirname "$MARIADB_BIN")" \
  "$APP_DIR/uploads" "$APP_DIR/backups" \
  "$APP_DIR/database/baseline" "$APP_DIR/database/migrations" "$APP_DIR/database/seeds"
cp "$ROOT/backend/scripts/load-file-secrets.sh" "$SCRIPTS_DIR/load-file-secrets.sh"
cp "$ROOT/backend/scripts/startup-db-sync.sh" "$SCRIPTS_DIR/startup-db-sync.sh"
cp "$ROOT/backend/scripts/migration-guard.sh" "$SCRIPTS_DIR/migration-guard.sh"
cp "$ROOT/backend/scripts/db-tls.sh" "$SCRIPTS_DIR/db-tls.sh"
sed "s|/app|$APP_DIR|g" "$ENTRYPOINT" > "$ENTRY_COPY"
chmod +x "$ENTRY_COPY"

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); printf 'PASS  %s\n' "$1"; }
bad() { FAIL=$((FAIL + 1)); printf 'FAIL  %s — %s\n' "$1" "$2"; }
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

# Fake mysql/mariadb clients: log exact $0 and args; `--version` reads control
# files only when credential env variables are absent; other invocations emit
# table count 1 so the entrypoint takes the populated-DB branch without SQL.
write_fake_client() { # path versionFile exitFile
  cat > "$1" <<EOF
#!/bin/sh
printf '%s|%s\n' "\$0" "\$*" >> "$CLIENT_LOG"
if [ "\${1:-}" = "--version" ]; then
  if [ -n "\${DB_PASSWORD:-}" ] || [ -n "\${MYSQL_PWD:-}" ]; then
    printf '%s\n' 'ENV_SECRET_LEAK'
    exit 0
  fi
  if [ -s "$2" ]; then
    IFS= read -r _cz_ver < "$2" || true
    printf '%s\n' "\$_cz_ver"
  fi
  _cz_exit=0
  if [ -s "$3" ]; then
    IFS= read -r _cz_exit < "$3" || true
  fi
  exit "\${_cz_exit:-0}"
fi
printf '%s\n' '1'
exit 0
EOF
  chmod +x "$1"
}
MYSQL_VERSION_FILE="$CONTROL_ROOT/mysql.version"
MYSQL_EXIT_FILE="$CONTROL_ROOT/mysql.exit"
MARIADB_VERSION_FILE="$CONTROL_ROOT/mariadb.version"
MARIADB_EXIT_FILE="$CONTROL_ROOT/mariadb.exit"
write_fake_client "$MYSQL_BIN" "$MYSQL_VERSION_FILE" "$MYSQL_EXIT_FILE"
write_fake_client "$MARIADB_BIN" "$MARIADB_VERSION_FILE" "$MARIADB_EXIT_FILE"

# Mock non-DB external commands used by the entrypoint.
printf '%s\n' '#!/bin/sh' 'exit 0' > "$FAKEBIN/nc"
printf '%s\n' '#!/bin/sh' 'exit 0' > "$FAKEBIN/sleep"
printf '%s\n' '#!/bin/sh' 'exit 0' > "$FAKEBIN/chown"
cat > "$FAKEBIN/node" <<EOF
#!/bin/sh
printf '%s\n' "NODE|\$*" >> "$ENTRY_LOG"
exit 0
EOF
cat > "$FAKEBIN/su-exec" <<EOF
#!/bin/sh
printf '%s\n' "SU_EXEC|\$*" >> "$ENTRY_LOG"
exit 0
EOF
chmod +x "$FAKEBIN/nc" "$FAKEBIN/sleep" "$FAKEBIN/chown" "$FAKEBIN/node" "$FAKEBIN/su-exec"

cat > "$PRELUDE" <<'PRELUDE_EOF'
command() {
  if [ "$1" = "-v" ] && [ "$2" = "mysql" ]; then
    if [ "${TEST_HAS_MYSQL:-0}" = "1" ]; then printf '%s\n' "$TEST_MYSQL_PATH"; return 0; fi
    return 1
  fi
  if [ "$1" = "-v" ] && [ "$2" = "mariadb" ]; then
    if [ "${TEST_HAS_MARIADB:-0}" = "1" ]; then printf '%s\n' "$TEST_MARIADB_PATH"; return 0; fi
    return 1
  fi
  builtin command "$@"
}
PRELUDE_EOF

SYSTEM_PATH="${PATH:-/usr/bin:/bin}"
run_entrypoint() { # mysqlAvailable mariadbAvailable mysqlVersion mysqlExit mariaVersion mariaExit
  : > "$CLIENT_LOG"
  : > "$ENTRY_LOG"
  printf '%s\n' "$3" > "$MYSQL_VERSION_FILE"
  printf '%s\n' "$4" > "$MYSQL_EXIT_FILE"
  printf '%s\n' "$5" > "$MARIADB_VERSION_FILE"
  printf '%s\n' "$6" > "$MARIADB_EXIT_FILE"
  TEST_HAS_MYSQL="$1" \
  TEST_HAS_MARIADB="$2" \
  TEST_MYSQL_PATH="$MYSQL_BIN" \
  TEST_MARIADB_PATH="$MARIADB_BIN" \
  BASH_ENV="$PRELUDE" \
  PATH="$FAKEBIN:$SYSTEM_PATH" \
  DB_HOST=127.0.0.1 \
  DB_PORT=3306 \
  DB_USER=root \
  DB_PASSWORD='entrypoint-probe-secret-do-not-leak' \
  DB_NAME=courtzon_v3 \
  REDIS_HOST=127.0.0.1 \
  REDIS_PORT=6379 \
  COURTZON_MIGRATION_ENV=local \
  DB_TLS_MODE=disable \
  HOME="${HOME:-$TMP}" \
  TMPDIR="${TMPDIR:-/tmp}" \
  bash "$ENTRY_COPY" --dummy-server-arg > "$TMP/entry.out" 2> "$TMP/entry.err"
  ENTRY_STATUS=$?
  ENTRY_OUT="$(cat "$TMP/entry.out" "$TMP/entry.err" 2>/dev/null)"
  CLIENT_CALLS="$(cat "$CLIENT_LOG" 2>/dev/null || true)"
  ENTRY_CALLS="$(cat "$ENTRY_LOG" 2>/dev/null || true)"
  CLIENT_LINES="$(wc -l < "$CLIENT_LOG" 2>/dev/null | tr -d '[:space:]')"
}

MYSQL8_VER='mysql  Ver 8.0.39-0ubuntu0.24.04.1 for Linux on x86_64 ((Ubuntu))'
MARIADB_VER='mariadb  Ver 15.1 Distrib 10.11.13-MariaDB, for debian-linux-gnu (x86_64)'

# 1. MySQL 8 only: probed path == spawned path; MySQL 8 disable args.
run_entrypoint 1 0 "$MYSQL8_VER" 0 "" 0
assert_equals "TEST 1: entrypoint MySQL-only exits 0" "0" "$ENTRY_STATUS"
assert_equals "TEST 1b: exactly one probe and one MySQL call" "2" "$CLIENT_LINES"
assert_equals "TEST 1c: entrypoint probed exact spaced mysql path" "$MYSQL_BIN|--version" "$(sed -n '1p' "$CLIENT_LOG")"
assert_contains "TEST 1d: entrypoint spawned same path with --ssl-mode=DISABLED" \
  "$MYSQL_BIN|-h 127.0.0.1 -P 3306 -u root --ssl-mode=DISABLED" "$(sed -n '2p' "$CLIENT_LOG")"
assert_not_contains "TEST 1e: no credentials leaked in client log" "entrypoint-probe-secret-do-not-leak" "$CLIENT_CALLS"
assert_not_contains "TEST 1f: no credentials leaked in entrypoint output" "entrypoint-probe-secret-do-not-leak" "$ENTRY_OUT"

# 2. MariaDB only: no attempt to launch missing mysql.
run_entrypoint 0 1 "" 0 "$MARIADB_VER" 0
assert_equals "TEST 2: entrypoint MariaDB-only exits 0" "0" "$ENTRY_STATUS"
assert_equals "TEST 2b: exactly one probe and one MariaDB call" "2" "$CLIENT_LINES"
assert_equals "TEST 2c: entrypoint probed exact spaced mariadb path" "$MARIADB_BIN|--version" "$(sed -n '1p' "$CLIENT_LOG")"
assert_contains "TEST 2d: entrypoint spawned same path with --skip-ssl" \
  "$MARIADB_BIN|-h 127.0.0.1 -P 3306 -u root --skip-ssl" "$(sed -n '2p' "$CLIENT_LOG")"
assert_not_contains "TEST 2e: entrypoint never touched missing mysql" "$MYSQL_BIN" "$CLIENT_CALLS"

# 3. Both installed, MySQL successfully identified: MySQL path is invoked.
run_entrypoint 1 1 "$MYSQL8_VER" 0 "$MARIADB_VER" 0
assert_equals "TEST 3: entrypoint both-installed MySQL exits 0" "0" "$ENTRY_STATUS"
assert_equals "TEST 3b: only mysql probe and mysql spawn occur" "2" "$CLIENT_LINES"
assert_equals "TEST 3c: probed mysql path" "$MYSQL_BIN|--version" "$(sed -n '1p' "$CLIENT_LOG")"
assert_contains "TEST 3d: spawned the same mysql path" "$MYSQL_BIN|-h 127.0.0.1 -P 3306 -u root --ssl-mode=DISABLED" "$(sed -n '2p' "$CLIENT_LOG")"
assert_not_contains "TEST 3e: mariadb was not probed or spawned" "$MARIADB_BIN" "$CLIENT_CALLS"

# 4. Both installed, MySQL probe fails: MariaDB probed and spawned.
run_entrypoint 1 1 "$MYSQL8_VER" 127 "$MARIADB_VER" 0
assert_equals "TEST 4: entrypoint fallback after failed mysql probe exits 0" "0" "$ENTRY_STATUS"
assert_equals "TEST 4b: mysql probe, mariadb probe, mariadb spawn" "3" "$CLIENT_LINES"
assert_equals "TEST 4c: first probe mysql" "$MYSQL_BIN|--version" "$(sed -n '1p' "$CLIENT_LOG")"
assert_equals "TEST 4d: fallback probe mariadb" "$MARIADB_BIN|--version" "$(sed -n '2p' "$CLIENT_LOG")"
assert_contains "TEST 4e: spawn matches inspected mariadb with --skip-ssl" \
  "$MARIADB_BIN|-h 127.0.0.1 -P 3306 -u root --skip-ssl" "$(sed -n '3p' "$CLIENT_LOG")"
assert_not_contains "TEST 4f: mysql never spawned after failure" "$MYSQL_BIN|-h" "$CLIENT_CALLS"

# 5. Both installed, MySQL version output unknown: MariaDB probed and spawned.
run_entrypoint 1 1 'mystery-client 1.0' 0 "$MARIADB_VER" 0
assert_equals "TEST 5: entrypoint fallback after unknown mysql output exits 0" "0" "$ENTRY_STATUS"
assert_equals "TEST 5b: mysql probe, mariadb probe, mariadb spawn" "3" "$CLIENT_LINES"
assert_equals "TEST 5c: fallback probe mariadb" "$MARIADB_BIN|--version" "$(sed -n '2p' "$CLIENT_LOG")"
assert_contains "TEST 5d: spawn matches inspected mariadb with --skip-ssl" \
  "$MARIADB_BIN|-h 127.0.0.1 -P 3306 -u root --skip-ssl" "$(sed -n '3p' "$CLIENT_LOG")"
assert_not_contains "TEST 5e: mysql never spawned after unknown output" "$MYSQL_BIN|-h" "$CLIENT_CALLS"

# 6. Both missing: fail closed before node/migration/su-exec.
run_entrypoint 0 0 "" 0 "" 0
if [ "$ENTRY_STATUS" -ne 0 ]; then ok "TEST 6: entrypoint both-missing fails closed"; else bad "TEST 6: entrypoint both-missing fails closed" "exit 0"; fi
assert_contains "TEST 6b: error identifies unresolved client" "could not be identified" "$ENTRY_OUT"
assert_equals "TEST 6c: no client spawned" "0" "$CLIENT_LINES"
assert_not_contains "TEST 6d: node migration not started" "NODE|" "$ENTRY_CALLS"
assert_not_contains "TEST 6e: su-exec not started" "SU_EXEC|" "$ENTRY_CALLS"

# 7. Both probes fail: fail closed before any actual client invocation.
run_entrypoint 1 1 "$MYSQL8_VER" 127 "$MARIADB_VER" 127
if [ "$ENTRY_STATUS" -ne 0 ]; then ok "TEST 7: entrypoint both-probes-fail fails closed"; else bad "TEST 7: entrypoint both-probes-fail fails closed" "exit 0"; fi
assert_equals "TEST 7b: both probes attempted, no actual spawn" "2" "$CLIENT_LINES"
assert_not_contains "TEST 7c: no client operation executed" "|-h" "$CLIENT_CALLS"
assert_not_contains "TEST 7d: node migration not started" "NODE|" "$ENTRY_CALLS"
assert_not_contains "TEST 7e: su-exec not started" "SU_EXEC|" "$ENTRY_CALLS"

echo
echo "PASSED: $PASS   FAILED: $FAIL"
if [ "$FAIL" -ne 0 ]; then
  echo "ENTRYPOINT TLS EXECUTABLE TESTS FAILED" >&2
  exit 1
fi
echo "ALL ENTRYPOINT TLS EXECUTABLE TESTS PASSED"
