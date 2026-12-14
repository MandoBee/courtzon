#!/bin/sh
# CZ-035-B: file-based MySQL root password compatibility.
#
# The official mysql:8.0 entrypoint rejects a configuration where both
# MYSQL_ROOT_PASSWORD and MYSQL_ROOT_PASSWORD_FILE are non-empty
# ("Both ... are set (but are exclusive)"). During the migration to file-based
# secrets, the file is authoritative: ignore the legacy direct value instead of
# failing the deployment. No secret value is printed.
set -e

if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ] && [ -n "${MYSQL_ROOT_PASSWORD:-}" ]; then
  echo "ERROR: direct MYSQL_ROOT_PASSWORD is forbidden when CZ_REQUIRE_FILE_SECRETS=1" >&2
  exit 1
fi

if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ] && [ -z "${MYSQL_ROOT_PASSWORD_FILE:-}" ]; then
  echo "ERROR: MYSQL_ROOT_PASSWORD_FILE is required when CZ_REQUIRE_FILE_SECRETS=1" >&2
  exit 1
fi

# CZ-035-B (G1): in mandatory file-secret mode the mounted root-password file
# is validated here, inside the wrapper, so a deployment that bypasses the
# host-side preflight still fails closed. Only metadata is reported; the value
# is never printed.
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ]; then
  secret_file=${MYSQL_ROOT_PASSWORD_FILE}

  case "$secret_file" in
    /*) ;;
    *)
      echo "ERROR: MYSQL_ROOT_PASSWORD_FILE must be an absolute path" >&2
      exit 1
      ;;
  esac

  secret_root=${COURTZON_SECRET_ROOT:-/run/secrets}
  case "$secret_root" in
    /*) ;;
    *)
      echo "ERROR: COURTZON_SECRET_ROOT must be an absolute path" >&2
      exit 1
      ;;
  esac
  case "/$secret_root/" in
    */../*|*/./*)
      echo "ERROR: COURTZON_SECRET_ROOT must not contain '.' or '..' components" >&2
      exit 1
      ;;
  esac
  secret_root=${secret_root%/}
  [ -n "$secret_root" ] || secret_root=/
  expected_file="$secret_root/root_password"
  if [ "$secret_file" != "$expected_file" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE must be the mounted secret path $expected_file" >&2
    exit 1
  fi

  if [ -L "$secret_file" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE must not be a symlink" >&2
    exit 1
  fi
  if [ ! -f "$secret_file" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE file is missing or not a regular file" >&2
    exit 1
  fi
  if [ ! -s "$secret_file" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE file is empty" >&2
    exit 1
  fi
  if [ ! -r "$secret_file" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE file is not readable" >&2
    exit 1
  fi

  if ! command -v od >/dev/null 2>&1; then
    echo "ERROR: od is required to validate MYSQL_ROOT_PASSWORD_FILE" >&2
    exit 1
  fi
  # A CR is incompatible with the one-LF trimming contract used by the backend
  # loader and the Redis wrapper. od only feeds the check; it never prints the
  # file contents.
  if od -An -t u1 "$secret_file" 2>/dev/null | tr -s ' ' '\n' | grep -qx '13'; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE file contains CR" >&2
    exit 1
  fi
  # A whitespace-only value is treated as empty, matching the backend loader
  # and the host-side preflight.
  if [ -z "$(LC_ALL=C tr -d '[:space:]' < "$secret_file")" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE file contains only whitespace" >&2
    exit 1
  fi

  stat_bin=$(command -v stat 2>/dev/null || true)
  if [ -z "$stat_bin" ]; then
    echo "ERROR: stat is required to validate MYSQL_ROOT_PASSWORD_FILE" >&2
    exit 1
  fi
  secret_owner=$("$stat_bin" -c '%u' "$secret_file" 2>/dev/null || true)
  secret_mode=$("$stat_bin" -c '%a' "$secret_file" 2>/dev/null || true)

  case "$secret_owner" in
    ''|*[!0-9]*)
      echo "ERROR: cannot verify MYSQL_ROOT_PASSWORD_FILE ownership" >&2
      exit 1
      ;;
  esac
  if [ "$secret_owner" != "0" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE must be owned by root" >&2
    exit 1
  fi

  # The stat result must be exactly three octal digits. Leading/extended
  # digits (for example 1400 or 0400) are rejected instead of being truncated,
  # because truncation could turn a special mode into 0400.
  case "$secret_mode" in
    ''|*[!0-7]*)
      echo "ERROR: cannot verify MYSQL_ROOT_PASSWORD_FILE permissions" >&2
      exit 1
      ;;
    [0-7][0-7][0-7])
      ;;
    *)
      echo "ERROR: MYSQL_ROOT_PASSWORD_FILE permissions must be 0400" >&2
      exit 1
      ;;
  esac
  if [ $((0$secret_mode & 0022)) -ne 0 ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE must not be group/world writable" >&2
    exit 1
  fi
  if [ "$secret_mode" != "400" ]; then
    echo "ERROR: MYSQL_ROOT_PASSWORD_FILE permissions must be 0400" >&2
    exit 1
  fi

  unset secret_file secret_root expected_file stat_bin secret_owner secret_mode
fi

if [ -n "${MYSQL_ROOT_PASSWORD_FILE:-}" ] && [ -n "${MYSQL_ROOT_PASSWORD:-}" ]; then
  echo "WARNING: MYSQL_ROOT_PASSWORD_FILE is set; ignoring legacy MYSQL_ROOT_PASSWORD" >&2
  unset MYSQL_ROOT_PASSWORD
fi

exec /usr/local/bin/docker-entrypoint.sh "$@"
