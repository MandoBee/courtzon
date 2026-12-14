#!/bin/sh
# CZ-035-B (G1): focused validation of the MySQL wrapper's root-password file
# checks. No Docker, no MySQL, no external infrastructure.
#
# The wrapper's logic is exercised through a temporary copy in which ONLY the
# final `exec /usr/local/bin/docker-entrypoint.sh ...` target is replaced by a
# harmless fake entrypoint. The real file is asserted to keep the official path.
#
# Ownership/mode checks are simulated with a fake `stat` placed first in PATH,
# so the branch logic can be tested on any host (including non-root Windows/
# MSYS). A real root-owned/mode-0400 check is added when the test runs as root
# on Linux.
set -u

script_dir=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$script_dir/../.." && pwd)
wrapper="$repo/database/docker-entrypoint-wrapper.sh"

tmp=$(mktemp -d)
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT HUP INT TERM

fakebin="$tmp/bin"
mkdir -p "$fakebin" "$tmp/root" "$tmp/other"
fake_entry="$tmp/fake-official-entrypoint.sh"
wrapper_copy="$tmp/wrapper-under-test.sh"
SYSTEM_PATH=${PATH:-/usr/bin:/bin}
out="$tmp/stdout"
err="$tmp/stderr"

cat > "$fake_entry" <<'FAKE_ENTRYPOINT'
#!/bin/sh
echo "ENTRYPOINT_REACHED"
printf 'ARG=%s\n' "$@"
printf 'ROOT_PW_SET=%s\n' "${MYSQL_ROOT_PASSWORD:-}"
FAKE_ENTRYPOINT
chmod +x "$fake_entry"

cat > "$fakebin/stat" <<'FAKE_STAT'
#!/bin/sh
if [ "${1:-}" = "-c" ]; then
  case "${2:-}" in
    '%u') printf '%s\n' "${FAKE_UID:-0}"; exit 0 ;;
    '%a') printf '%s\n' "${FAKE_MODE:-400}"; exit 0 ;;
  esac
fi
exit 2
FAKE_STAT
chmod +x "$fakebin/stat"

# Keep every other line identical; only the exec target changes.
sed "s|exec /usr/local/bin/docker-entrypoint.sh|exec $fake_entry|" "$wrapper" > "$wrapper_copy"

fail=0
pass() { echo "PASS: $1"; }
bad() { echo "FAIL: $1"; fail=1; }

root="$tmp/root"
secret="$root/root_password"
reset_secret() {
  rm -f "$secret" 2>/dev/null || true
  printf 'S3cr3t-Sentinel\n' > "$secret"
  chmod 400 "$secret" 2>/dev/null || true
}
reset_secret

REQ=1
ROOT_DIR=$root
SECRET_PATH=$secret
DIRECT_PW=
FAKE_UID=0
FAKE_MODE=400

run_wrapper() {
  out="$tmp/stdout"
  err="$tmp/stderr"
  : >"$out"
  : >"$err"
  env -i \
    PATH="$fakebin:$SYSTEM_PATH" \
    HOME="$tmp" \
    TMPDIR="$tmp" \
    CZ_REQUIRE_FILE_SECRETS="${REQ:-1}" \
    COURTZON_SECRET_ROOT="${ROOT_DIR-$root}" \
    MYSQL_ROOT_PASSWORD_FILE="${SECRET_PATH-$secret}" \
    MYSQL_ROOT_PASSWORD="${DIRECT_PW:-}" \
    FAKE_UID="${FAKE_UID:-0}" \
    FAKE_MODE="${FAKE_MODE:-400}" \
    sh "$wrapper_copy" --character-set-server=utf8mb4 >"$out" 2>"$err"
  rc=$?
}

expect_fail() {
  label=$1
  run_wrapper
  if [ "$rc" -eq 0 ]; then bad "$label (wrapper accepted invalid input)"; return; fi
  if grep -q 'ENTRYPOINT_REACHED' "$out"; then bad "$label (official entrypoint reached)"; return; fi
  if grep -q 'S3cr3t-Sentinel' "$out" "$err"; then bad "$label (secret value leaked)"; return; fi
  pass "$label"
}

expect_pass() {
  label=$1
  run_wrapper
  if [ "$rc" -ne 0 ]; then bad "$label (exit $rc)"; sed -n '1,3p' "$err"; return; fi
  if ! grep -q 'ENTRYPOINT_REACHED' "$out"; then bad "$label (official entrypoint not reached)"; return; fi
  if grep -q 'S3cr3t-Sentinel' "$out" "$err"; then bad "$label (secret value leaked)"; return; fi
  pass "$label"
}

echo "== static contract =="
if grep -Fqx 'exec /usr/local/bin/docker-entrypoint.sh "$@"' "$wrapper"; then
  pass "real wrapper keeps the official MySQL entrypoint invocation"
else
  bad "real wrapper lost the official MySQL entrypoint invocation"
fi
if grep -Fq '[ -L "$secret_file" ]' "$wrapper"; then
  pass "real wrapper contains the symlink rejection check"
else
  bad "real wrapper lost the symlink rejection check"
fi

echo "== required-mode file validation =="
expect_pass "valid root-owned 0400 file"
if grep -q 'ARG=--character-set-server=utf8mb4' "$out"; then
  pass "wrapper forwards its arguments unchanged"
else
  bad "wrapper did not forward arguments"
fi

SECRET_PATH=
expect_fail "missing MYSQL_ROOT_PASSWORD_FILE"
SECRET_PATH=$secret

SECRET_PATH=root_password
expect_fail "relative path rejected"
SECRET_PATH=$secret

printf 'S3cr3t-Sentinel\n' > "$tmp/other/root_password"
chmod 400 "$tmp/other/root_password" 2>/dev/null || true
SECRET_PATH="$tmp/other/root_password"
expect_fail "file outside the mounted secret location rejected"
SECRET_PATH=$secret

SECRET_PATH="$root/missing_root_password"
expect_fail "missing file rejected"
SECRET_PATH=$secret

rm -f "$secret"
: > "$secret"
chmod 400 "$secret" 2>/dev/null || true
expect_fail "empty file rejected"
reset_secret

rm -f "$secret"
printf '   \n' > "$secret"
chmod 400 "$secret" 2>/dev/null || true
expect_fail "whitespace-only file rejected"
reset_secret

rm -f "$secret"
printf 'S3cr3t-Sentinel\r\n' > "$secret"
chmod 400 "$secret" 2>/dev/null || true
expect_fail "CR-containing file rejected"
reset_secret

FAKE_UID=1000
FAKE_MODE=400
expect_fail "non-root ownership rejected"
FAKE_UID=0

FAKE_MODE=420
expect_fail "group-writable 0420 rejected"
FAKE_MODE=440
expect_fail "mode 0440 broader than 0400 rejected"
FAKE_MODE=644
expect_fail "mode 0644 broader than 0400 rejected"
FAKE_MODE=1400
expect_fail "extended mode 1400 rejected"
FAKE_MODE=0400
expect_fail "extended mode 0400 rejected"
FAKE_MODE=4000
expect_fail "extended mode 4000 rejected"
FAKE_MODE=40
expect_fail "short mode 40 rejected"
FAKE_MODE=400

if cp "$secret" "$root/real_root_password" 2>/dev/null; then
  chmod 400 "$root/real_root_password" 2>/dev/null || true
  rm -f "$secret"
  if ln -s "$root/real_root_password" "$secret" 2>/dev/null && [ -L "$secret" ]; then
    expect_fail "symbolic link rejected"
    rm -f "$secret"
    cp "$root/real_root_password" "$secret" 2>/dev/null || true
    chmod 400 "$secret" 2>/dev/null || true
  else
    rm -f "$secret"
    cp "$root/real_root_password" "$secret" 2>/dev/null || reset_secret
    chmod 400 "$secret" 2>/dev/null || true
    echo "SKIP: symbolic-link test requires native symlink support on this host"
  fi
else
  reset_secret
  echo "SKIP: symbolic-link test requires native symlink support on this host"
fi

DIRECT_PW=legacy-direct
expect_fail "direct MYSQL_ROOT_PASSWORD rejected in required mode"
DIRECT_PW=

echo "== local fallback (required mode disabled) =="
REQ=0
DIRECT_PW=legacy-direct
expect_pass "local mode still reaches the official entrypoint"
if grep -q 'ROOT_PW_SET=$' "$out"; then
  pass "local mode unsets the legacy direct value when a file is set"
else
  bad "local mode did not unset the legacy direct value"
fi
if grep -q 'WARNING: MYSQL_ROOT_PASSWORD_FILE is set; ignoring legacy MYSQL_ROOT_PASSWORD' "$err"; then
  pass "local mode keeps the migration warning"
else
  bad "local mode lost the migration warning"
fi
REQ=1
DIRECT_PW=

echo "== real filesystem check (only when running as root on Linux) =="
if [ "$(id -u 2>/dev/null || echo 1)" = "0" ] && [ "$(uname -s 2>/dev/null || echo unknown)" = "Linux" ]; then
  real_root="$tmp/real-root"
  mkdir -p "$real_root"
  real_secret="$real_root/root_password"
  printf 'S3cr3t-Sentinel\n' > "$real_secret"
  chown 0:0 "$real_secret" 2>/dev/null || true
  chmod 400 "$real_secret"
  out="$tmp/stdout-real"
  err="$tmp/stderr-real"
  : >"$out"
  : >"$err"
  env -i PATH="$SYSTEM_PATH" HOME="$tmp" TMPDIR="$tmp" \
    CZ_REQUIRE_FILE_SECRETS=1 COURTZON_SECRET_ROOT="$real_root" \
    MYSQL_ROOT_PASSWORD_FILE="$real_secret" MYSQL_ROOT_PASSWORD= \
    sh "$wrapper_copy" >"$out" 2>"$err"
  real_rc=$?
  if [ "$real_rc" -eq 0 ] && grep -q 'ENTRYPOINT_REACHED' "$out"; then
    pass "real root:root 0400 file accepted"
  else
    bad "real root:root 0400 file rejected (exit $real_rc)"
    sed -n '1,3p' "$err"
  fi
else
  echo "SKIP: real ownership/mode test requires root on Linux (current host is not root/Linux)"
fi

if [ "$fail" -eq 0 ]; then
  echo "MYSQL_ENTRYPOINT_SECRET_VALIDATION=PASS"
else
  echo "MYSQL_ENTRYPOINT_SECRET_VALIDATION=FAIL"
  exit 1
fi
