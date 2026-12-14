#!/bin/sh
# CZ-035-B: focused behavior test for scripts/compose-with-preflight.sh.
# Uses a fake `docker` executable; never starts Docker or containers.
set -u

launcher=${1:-}
preflight=${2:-}
if [ -z "$launcher" ] || [ -z "$preflight" ]; then
  echo "usage: $0 /path/to/compose-with-preflight.sh /path/to/preflight-secret-files.sh" >&2
  exit 2
fi

fail=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/scripts" "$work/bin" "$work/backend/scripts"
cp "$launcher" "$work/scripts/compose-with-preflight.sh"
cp "$preflight" "$work/scripts/preflight-secret-files.sh"
loader="$(cd "$(dirname "$launcher")/.." && pwd)/backend/scripts/load-file-secrets.sh"
cp "$loader" "$work/backend/scripts/load-file-secrets.sh"

cat > "$work/bin/docker" <<'EOF'
#!/bin/sh
printf '%s\n' "$@" > "${DOCKER_ARGS_FILE:?}"
exit "${DOCKER_EXIT_CODE:-0}"
EOF
chmod +x "$work/bin/docker"

root="$work/secrets"
fake_exit=0

setup() {
  rm -rf "$root"
  mkdir -p "$root/backend" "$root/mysql" "$root/redis" "$root/prometheus" "$root/grafana"
  chmod 700 "$root" "$root/backend" "$root/mysql" "$root/redis"
  chmod 755 "$root/prometheus" "$root/grafana"
  for name in \
    session_secret db_password redis_password paymob_api_key paymob_secret \
    paymob_hmac_secret paymob_public_key paymob_merchant_id metrics_token \
    backup_encryption_key db_backup_password db_migration_password
  do
    printf x > "$root/backend/$name"; chmod 400 "$root/backend/$name"
  done
  printf x > "$root/mysql/root_password"; chmod 400 "$root/mysql/root_password"
  printf x > "$root/redis/redis_password"; chmod 400 "$root/redis/redis_password"
  printf x > "$root/prometheus/metrics_token"; chmod 444 "$root/prometheus/metrics_token"
  printf x > "$root/grafana/admin_password"; chmod 444 "$root/grafana/admin_password"
}

run_launcher() {
  rm -f "$work/args"
  PATH="$work/bin:$PATH" DOCKER_ARGS_FILE="$work/args" DOCKER_EXIT_CODE="$fake_exit" \
    COURTZON_SECRET_ROOT="$root" sh "$work/scripts/compose-with-preflight.sh" "$@" >/dev/null 2>&1
}

run_launcher_no_root() {
  rm -f "$work/args"
  PATH="$work/bin:$PATH" DOCKER_ARGS_FILE="$work/args" DOCKER_EXIT_CODE="$fake_exit" \
    sh "$work/scripts/compose-with-preflight.sh" "$@" >/dev/null 2>&1
}

args_are() {
  printf '%s\n' "$@" > "$work/expected"
  cmp -s "$work/args" "$work/expected"
}

setup
if run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d && args_are compose -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "PASS: production-like preflight success and argument preservation"
else
  echo "FAIL: production-like preflight/arguments"; fail=1
fi

if run_launcher --file=docker-compose.yml --file=docker-compose.production-like.yml up -d && args_are compose --file=docker-compose.yml --file=docker-compose.production-like.yml up -d; then
  echo "PASS: --file= production-like detection and argument preservation"
else
  echo "FAIL: --file= production-like detection/arguments"; fail=1
fi

if run_launcher --file docker-compose.yml --file docker-compose.production-like.yml up -d && args_are compose --file docker-compose.yml --file docker-compose.production-like.yml up -d; then
  echo "PASS: --file production-like detection and argument preservation"
else
  echo "FAIL: --file production-like detection/arguments"; fail=1
fi

rm "$root/redis/redis_password"
if CZ_REQUIRE_FILE_SECRETS=0 run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: CZ_REQUIRE_FILE_SECRETS=0 bypassed production-like enforcement"; fail=1
else
  if [ ! -s "$work/args" ]; then echo "PASS: production-like forces required preflight even when env is 0"; else echo "FAIL: Docker ran despite forced preflight"; fail=1; fi
fi

setup
rm "$root/redis/redis_password"
if run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: preflight failure did not stop launcher"; fail=1
else
  if [ ! -s "$work/args" ]; then echo "PASS: preflight failure stops before Docker"; else echo "FAIL: Docker ran after preflight failure"; fail=1; fi
fi

setup
rm "$root/backend/s3_secret_key"
STORAGE_PROVIDER=s3
export STORAGE_PROVIDER
if run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: enabled S3 launched without its secret"; fail=1
else
  if [ ! -s "$work/args" ]; then echo "PASS: enabled S3 stops before Docker"; else echo "FAIL: Docker ran with missing S3 secret"; fail=1; fi
fi
unset STORAGE_PROVIDER
printf x > "$root/backend/s3_secret_key"; chmod 400 "$root/backend/s3_secret_key"

setup
CZ_REQUIRE_FILE_SECRETS=1
export CZ_REQUIRE_FILE_SECRETS
if run_launcher_no_root up -d; then
  echo "FAIL: required mode started without COURTZON_SECRET_ROOT"; fail=1
else
  if [ ! -s "$work/args" ]; then echo "PASS: required mode requires secret root before Docker"; else echo "FAIL: Docker ran without secret root"; fail=1; fi
fi
unset CZ_REQUIRE_FILE_SECRETS

setup
if run_launcher up -d && args_are compose up -d; then
  echo "PASS: local mode remains compatible"
else
  echo "FAIL: local mode"; fail=1
fi

rm -rf "$work/.courtzon-secrets"
if run_launcher_no_root up -d && [ -d "$work/.courtzon-secrets/backend" ] && [ -d "$work/.courtzon-secrets/mysql" ] && [ -d "$work/.courtzon-secrets/redis" ]; then
  echo "PASS: local mode creates empty mount directories"
else
  echo "FAIL: local mode did not create empty mount directories"; fail=1
fi

rm -rf "$root/prometheus" "$root/grafana"
if run_launcher --profile monitoring -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: monitoring profile did not require monitoring files"; fail=1
else
  echo "PASS: monitoring profile enables monitoring checks"
fi

if run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "PASS: monitoring disabled skips monitoring checks"
else
  echo "FAIL: monitoring disabled still required monitoring files"; fail=1
fi

if run_launcher --profile=monitoring -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: --profile=monitoring did not enable monitoring checks"; fail=1
else
  echo "PASS: --profile=monitoring enables monitoring checks"
fi

if run_launcher --profile '*' -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: --profile '*' did not enable monitoring checks"; fail=1
else
  echo "PASS: --profile '*' enables monitoring checks"
fi

if COMPOSE_PROFILES=monitoring run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: COMPOSE_PROFILES=monitoring did not enable monitoring checks"; fail=1
else
  echo "PASS: COMPOSE_PROFILES=monitoring enables monitoring checks"
fi

if COMPOSE_PROFILES='*' run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: COMPOSE_PROFILES='*' did not enable monitoring checks"; fail=1
else
  echo "PASS: COMPOSE_PROFILES='*' enables monitoring checks"
fi

setup
fake_exit=7
if run_launcher -f docker-compose.yml -f docker-compose.production-like.yml up -d; then
  echo "FAIL: launcher did not preserve Compose exit code"; fail=1
else
  rc=$?
  if [ "$rc" -eq 7 ]; then echo "PASS: launcher preserves Compose exit code"; else echo "FAIL: exit code was $rc"; fail=1; fi
fi

if [ "$fail" -eq 0 ]; then
  echo "LAUNCHER_TEST=PASS"
else
  echo "LAUNCHER_TEST=FAIL"
  exit 1
fi
