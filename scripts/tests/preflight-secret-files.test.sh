#!/bin/sh
# CZ-035-B: focused behavior test for scripts/preflight-secret-files.sh.
# Creates dummy files with the synthetic value "x"; no real secret is used.
set -u

script=${1:-}
if [ -z "$script" ]; then
  echo "usage: $0 /path/to/preflight-secret-files.sh" >&2
  exit 2
fi

fail=0
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
root="$tmp/secrets"

setup() {
  rm -rf "$root"
  mkdir -p "$root/backend" "$root/mysql" "$root/redis" "$root/prometheus" "$root/grafana"
  chmod 700 "$root" "$root/backend" "$root/mysql" "$root/redis"
  chmod 755 "$root/prometheus" "$root/grafana"
  for name in \
    session_secret db_password redis_password paymob_api_key paymob_secret \
    paymob_hmac_secret paymob_public_key paymob_merchant_id metrics_token \
    s3_secret_key backup_encryption_key db_backup_password db_migration_password api_docs_token mail_pass
  do
    printf x > "$root/backend/$name"
    chmod 400 "$root/backend/$name"
  done
  printf x > "$root/mysql/root_password"; chmod 400 "$root/mysql/root_password"
  printf x > "$root/redis/redis_password"; chmod 400 "$root/redis/redis_password"
  printf x > "$root/prometheus/metrics_token"; chmod 444 "$root/prometheus/metrics_token"
  printf x > "$root/grafana/admin_password"; chmod 444 "$root/grafana/admin_password"
}

run_root() {
  env COURTZON_SECRET_ROOT="$1" CZ_REQUIRE_FILE_SECRETS="$2" CZ_PREFLIGHT_MONITORING="$3" sh "$script" >/dev/null 2>&1
}
run() {
  run_root "$root" "$1" "$2"
}

expect_ok() {
  if run 1 1; then echo "PASS: $1"; else echo "FAIL: $1"; fail=1; fi
}
expect_fail() {
  if run 1 1; then echo "FAIL: $1"; fail=1; else echo "PASS: $1"; fi
}

setup
expect_ok "valid required tree with monitoring"

if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_PREFLIGHT_MONITORING=1 \
  CZ_PREFLIGHT_FULL_SECRET_SET=1 sh "$script" >/dev/null 2>&1; then
  echo "PASS: full optional secret inventory"
else
  echo "FAIL: full optional secret inventory"; fail=1
fi

rm "$root/backend/s3_secret_key"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 STORAGE_PROVIDER=s3 sh "$script" >/dev/null 2>&1; then
  echo "FAIL: enabled S3 accepted a missing secret"; fail=1
else
  echo "PASS: enabled S3 requires its secret"
fi
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 STORAGE_PROVIDER=local sh "$script" >/dev/null 2>&1; then
  echo "PASS: disabled S3 accepts no secret"
else
  echo "FAIL: disabled S3 required a secret"; fail=1
fi
printf x > "$root/backend/s3_secret_key"; chmod 400 "$root/backend/s3_secret_key"

printf '' > "$root/backend/s3_secret_key"; chmod 400 "$root/backend/s3_secret_key"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_PREFLIGHT_FULL_SECRET_SET=1 sh "$script" >/dev/null 2>&1; then
  echo "FAIL: empty optional file accepted"; fail=1
else
  echo "PASS: empty optional file rejected"
fi
printf x > "$root/backend/s3_secret_key"; chmod 400 "$root/backend/s3_secret_key"

rm "$root/backend/mail_pass"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 MAIL_TRANSPORT=smtp sh "$script" >/dev/null 2>&1; then
  echo "FAIL: enabled SMTP accepted a missing secret"; fail=1
else
  echo "PASS: enabled SMTP requires its secret"
fi
printf x > "$root/backend/mail_pass"; chmod 400 "$root/backend/mail_pass"

rm "$root/backend/api_docs_token"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 ENABLE_API_DOCS=true sh "$script" >/dev/null 2>&1; then
  echo "FAIL: enabled API docs accepted a missing token"; fail=1
else
  echo "PASS: enabled API docs requires its token"
fi
printf x > "$root/backend/api_docs_token"; chmod 400 "$root/backend/api_docs_token"

rm "$root/backend/backup_encryption_key" "$root/backend/db_backup_password"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_SECRET_BACKUP_ENABLED=0 sh "$script" >/dev/null 2>&1; then
  echo "PASS: explicitly disabled backups accept no files"
else
  echo "FAIL: explicitly disabled backups required files"; fail=1
fi
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_SECRET_BACKUP_ENABLED=1 sh "$script" >/dev/null 2>&1; then
  echo "FAIL: enabled backups accepted missing files"; fail=1
else
  echo "PASS: enabled backups require files"
fi
printf x > "$root/backend/backup_encryption_key"; chmod 400 "$root/backend/backup_encryption_key"
printf x > "$root/backend/db_backup_password"; chmod 400 "$root/backend/db_backup_password"

printf 'x\r' > "$root/backend/mail_pass"; chmod 400 "$root/backend/mail_pass"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_PREFLIGHT_FULL_SECRET_SET=1 sh "$script" >/dev/null 2>&1; then
  echo "FAIL: CR-containing file accepted"; fail=1
else
  echo "PASS: CR-containing file rejected"
fi
printf x > "$root/backend/mail_pass"; chmod 400 "$root/backend/mail_pass"

printf '   ' > "$root/backend/api_docs_token"; chmod 400 "$root/backend/api_docs_token"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 CZ_PREFLIGHT_FULL_SECRET_SET=1 sh "$script" >/dev/null 2>&1; then
  echo "FAIL: whitespace-only file accepted"; fail=1
else
  echo "PASS: whitespace-only file rejected"
fi
printf x > "$root/backend/api_docs_token"; chmod 400 "$root/backend/api_docs_token"

rm "$root/backend/db_backup_password"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 \
  DB_BACKUP_PASSWORD_FILE=/run/secrets/db_backup_password sh "$script" >/dev/null 2>&1; then
  echo "FAIL: configured optional file missing accepted"; fail=1
else
  echo "PASS: configured optional file missing rejected"
fi
printf x > "$root/backend/db_backup_password"; chmod 400 "$root/backend/db_backup_password"

rm "$root/backend/db_migration_password"
if env COURTZON_SECRET_ROOT="$root" CZ_REQUIRE_FILE_SECRETS=1 \
  DB_MIGRATION_PASSWORD_FILE=/run/secrets/db_migration_password sh "$script" >/dev/null 2>&1; then
  echo "FAIL: configured migration file missing accepted"; fail=1
else
  echo "PASS: configured migration file missing rejected"
fi
printf x > "$root/backend/db_migration_password"; chmod 400 "$root/backend/db_migration_password"

if env COURTZON_SECRET_ROOT="$tmp/missing" CZ_REQUIRE_FILE_SECRETS=0 sh "$script" >/dev/null 2>&1; then
  echo "PASS: local mode skips required checks"
else
  echo "FAIL: local mode did not skip"; fail=1
fi

mv "$root/redis" "$root/redis.off"
expect_fail "missing service directory"
mv "$root/redis.off" "$root/redis"

rm "$root/backend/session_secret"
expect_fail "missing required file"
printf x > "$root/backend/session_secret"; chmod 400 "$root/backend/session_secret"

chmod 600 "$root/backend/session_secret"
expect_fail "unsafe file mode"
chmod 400 "$root/backend/session_secret"

chmod 644 "$root/prometheus/metrics_token"
expect_fail "unsafe monitoring file mode"
chmod 444 "$root/prometheus/metrics_token"

# Monitoring enabled/disabled: the launcher sets this from the Compose profile.
mv "$root/prometheus" "$root/prometheus.off"
mv "$root/grafana" "$root/grafana.off"
if run 1 0; then echo "PASS: monitoring disabled skips monitoring checks"; else echo "FAIL: monitoring disabled still checked"; fail=1; fi
if run 1 1; then echo "FAIL: monitoring enabled did not require files"; fail=1; else echo "PASS: monitoring enabled requires monitoring files"; fi
mv "$root/prometheus.off" "$root/prometheus"
mv "$root/grafana.off" "$root/grafana"

# Symlinked root must be rejected before traversing it.
ln -s "$root" "$tmp/root-link"
if run_root "$tmp/root-link" 1 1; then echo "FAIL: symlinked root accepted"; fail=1; else echo "PASS: symlinked root rejected"; fi

# Symlinked parent component must be rejected without following it.
mkdir -p "$tmp/parent-real"
mv "$root" "$tmp/parent-real/secrets"
ln -s parent-real "$tmp/parent-link"
if run_root "$tmp/parent-link/secrets" 1 1; then
  echo "FAIL: symlinked parent accepted"; fail=1
else
  echo "PASS: symlinked parent rejected"
fi
mv "$tmp/parent-real/secrets" "$root"
rm "$tmp/parent-link"
rmdir "$tmp/parent-real"

# Symlinked service directory must be rejected.
mv "$root/backend" "$root/backend.real"
ln -s backend.real "$root/backend"
expect_fail "symlinked service directory"
rm "$root/backend"
mv "$root/backend.real" "$root/backend"

# Symlinked required file must be rejected.
mv "$root/backend/session_secret" "$root/backend/session_secret.real"
ln -s session_secret.real "$root/backend/session_secret"
expect_fail "symlinked required file"
rm "$root/backend/session_secret"
mv "$root/backend/session_secret.real" "$root/backend/session_secret"

if [ "$fail" -eq 0 ]; then
  echo "PREFLIGHT_TEST=PASS"
else
  echo "PREFLIGHT_TEST=FAIL"
  exit 1
fi
