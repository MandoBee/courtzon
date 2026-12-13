#!/bin/sh
# CZ-035-B: run the one-time Super Admin bootstrap with file-based secrets.
#
# Usage:
#   sh /app/scripts/with-bootstrap-secrets.sh node /app/scripts/bootstrap-admin.js
#
# In required mode this loads DB_PASSWORD and SUPER_ADMIN_PASSWORD from their
# files and hands them to the command as validated descriptors. The direct
# values are removed from the child environment. The loader never prints secret
# values.
set -eu

# Descriptor allocation and closure need bash. Re-exec when required mode is on.
if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ] && [ -z "${BASH_VERSION:-}" ]; then
  if command -v bash >/dev/null 2>&1; then
    exec bash "$0" "$@"
  fi
  echo "ERROR: bash is required for file-descriptor secret handoff" >&2
  exit 1
fi

if [ "$#" -lt 1 ]; then
  echo "ERROR: with-bootstrap-secrets.sh requires a command" >&2
  exit 1
fi

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
. "$SCRIPT_DIR/load-file-secrets.sh"

export CZ_BOOTSTRAP_MODE=1
if [ -n "${COURTZON_SECRET_ROOT:-}" ]; then
  if [ "$COURTZON_SECRET_ROOT" = "/run/secrets" ]; then
    : "${DB_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/db_password}"
    : "${SUPER_ADMIN_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/super_admin_password}"
  else
    : "${DB_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/backend/db_password}"
    : "${SUPER_ADMIN_PASSWORD_FILE:=$COURTZON_SECRET_ROOT/backend/super_admin_password}"
  fi
fi

cz_load_file_secret DB_PASSWORD
cz_load_file_secret SUPER_ADMIN_PASSWORD

if cz_required_mode; then
  cz_export_secret_fds "$@"
  for _cz_bootstrap_key in DB_PASSWORD SUPER_ADMIN_PASSWORD; do
    eval "_cz_bootstrap_fd=\${CZ_SECRET_FD_${_cz_bootstrap_key}-}"
    if [ -z "${_cz_bootstrap_fd:-}" ]; then
      echo "ERROR: ${_cz_bootstrap_key} descriptor handoff failed" >&2
      exit 1
    fi
  done
  unset _cz_bootstrap_key _cz_bootstrap_fd
  # Remove direct values; the child resolves secrets through the descriptors.
  cz_unset_managed_secret_values
fi

exec "$@"
