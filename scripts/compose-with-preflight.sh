#!/bin/sh
# CZ-035-B required operational entry point.
#
# Runs the secret preflight before Docker Compose and preserves every Compose
# argument and the final Compose exit code. Docker itself does not enforce this
# gate: a direct `docker compose` invocation bypasses it.
set -eu

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/.." && pwd)

production_like=0
monitoring=0
expect_file=0
expect_profile=0

for arg in "$@"; do
  if [ "$expect_file" = 1 ]; then
    case "$arg" in
      *docker-compose.production-like.yml) production_like=1 ;;
    esac
    expect_file=0
    continue
  fi
  if [ "$expect_profile" = 1 ]; then
    case "$arg" in
      monitoring|'*'|*,monitoring,*|monitoring,*|*,monitoring) monitoring=1 ;;
    esac
    expect_profile=0
    continue
  fi
  case "$arg" in
    -f|--file)
      expect_file=1
      ;;
    --file=*)
      case "$arg" in
        *docker-compose.production-like.yml) production_like=1 ;;
      esac
      ;;
    --profile|--profiles)
      expect_profile=1
      ;;
    --profile=*|--profiles=*)
      value=${arg#*=}
      case "$value" in
        monitoring|'*'|*,monitoring,*|monitoring,*|*,monitoring) monitoring=1 ;;
      esac
      ;;
  esac
done

# COMPOSE_PROFILES can enable monitoring without a --profile argument.
set -f
old_ifs=$IFS
IFS=','
for profile in ${COMPOSE_PROFILES:-}; do
  case "$profile" in
    monitoring|'*') monitoring=1 ;;
  esac
done
IFS=$old_ifs
set +f

require=${CZ_REQUIRE_FILE_SECRETS:-0}
if [ "$production_like" = 1 ]; then
  require=1
fi

if [ "$require" = 1 ] && [ -z "${COURTZON_SECRET_ROOT:-}" ]; then
  echo "preflight failed: COURTZON_SECRET_ROOT is not set" >&2
  exit 1
fi

# Local development: create only the empty local mount directories so the
# create_host_path:false secret mounts have a source. Never create secret files.
if [ "$require" = 0 ] && [ -z "${COURTZON_SECRET_ROOT:-}" ]; then
  mkdir -p \
    "$ROOT/.courtzon-secrets/backend" \
    "$ROOT/.courtzon-secrets/mysql" \
    "$ROOT/.courtzon-secrets/redis" \
    "$ROOT/.courtzon-secrets/prometheus" \
    "$ROOT/.courtzon-secrets/grafana"
fi

if env CZ_REQUIRE_FILE_SECRETS="$require" CZ_PREFLIGHT_MONITORING="$monitoring" \
  sh "$ROOT/scripts/preflight-secret-files.sh"; then
  :
else
  rc=$?
  echo "preflight failed; refusing to start Docker Compose" >&2
  exit "$rc"
fi

exec docker compose "$@"
