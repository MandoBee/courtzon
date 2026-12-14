#!/bin/sh
# CZ-035-B: focused behavior test for the Redis password reader logic used in
# docker-compose.yml. The function is parameterized only by the file path; the
# branches are the same as the Compose initialization/healthcheck.
set -u

fail=0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

read_into_p() {
  _f=$1
  if [ -f "$_f" ]; then
    [ -r "$_f" ] || return 1
    p=$(cat "$_f"; printf x); p=${p%x}
    nl=$(printf "\nx"); nl=${nl%x}
    case "$p" in *"$nl") p=${p%"$nl"};; esac
    return 0
  elif [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ]; then
    return 1
  else
    p=${REDIS_PASSWORD:-}
    return 0
  fi
}

hash_of() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }

expect_fail() {
  if CZ_REQUIRE_FILE_SECRETS=1 REDIS_PASSWORD=legacy read_into_p "$1"; then
    echo "FAIL: $2"; fail=1
  else
    echo "PASS: $2"
  fi
}

expect_ok() {
  if CZ_REQUIRE_FILE_SECRETS="$3" REDIS_PASSWORD=legacy read_into_p "$1"; then
    if [ "$(hash_of "$p")" = "$(hash_of "$2")" ]; then echo "PASS: $4"; else echo "FAIL: $4"; fail=1; fi
  else
    echo "FAIL: $4"; fail=1
  fi
}

expect_fail "$tmp/missing" "required mode rejects missing file"
expect_ok "$tmp/missing" "legacy" 0 "local mode falls back to REDIS_PASSWORD"

printf 'secret-value\n' > "$tmp/one"
expect_ok "$tmp/one" "secret-value" 1 "required mode reads file and removes one newline"

printf 'secret-value\n\n' > "$tmp/two"
expect_ok "$tmp/two" "secret-value
" 1 "required mode removes exactly one of two newlines"

printf 'secret-value' > "$tmp/none"
expect_ok "$tmp/none" "secret-value" 1 "required mode preserves no-newline file"

printf 'secret-value\n' > "$tmp/unreadable"
chmod 000 "$tmp/unreadable"
expect_fail "$tmp/unreadable" "required mode rejects unreadable file"

if [ "$fail" -eq 0 ]; then
  echo "REDIS_REQUIRED_FILE_TEST=PASS"
else
  echo "REDIS_REQUIRED_FILE_TEST=FAIL"
  exit 1
fi
