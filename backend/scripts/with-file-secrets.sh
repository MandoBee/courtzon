#!/bin/sh
# CZ-035-B: run an independently invoked backend command with the same
# file-secret loader used by the main entrypoint.
#
# Usage (inside the backend image or repository):
#   sh backend/scripts/with-file-secrets.sh node backend/scripts/backup.js
#
# In required mode the command receives validated secret descriptors, not
# direct secret values: the loader opens the descriptors, the managed values are
# removed from the exported environment, and only the named command inherits the
# descriptors. Local mode preserves the legacy direct-value fallback.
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
  echo "ERROR: with-file-secrets.sh requires a command" >&2
  exit 1
fi

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
. "$SCRIPT_DIR/load-file-secrets.sh"
cz_load_file_secrets

if cz_required_mode; then
  cz_export_secret_fds "$@"
  if [ -z "${CZ_SECRET_FD_DB_PASSWORD:-}" ]; then
    echo "ERROR: DB_PASSWORD descriptor handoff failed" >&2
    exit 1
  fi
  # Remove direct values; the child resolves secrets through the descriptors
  # above. KEY_FILE paths and CZ_SECRET_FD_* stay available.
  cz_unset_managed_secret_values
fi

exec "$@"
