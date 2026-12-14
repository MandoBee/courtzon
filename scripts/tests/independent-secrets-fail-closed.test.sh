#!/bin/sh
# CZ-035-B: independent scripts must refuse required mode without a secret root
# before touching a database or external service. Linux-only.
set -u

script_dir=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$script_dir/../.." && pwd)
fail=0

for rel in \
  scripts/backup.sh \
  scripts/backup-cron.sh \
  scripts/migrate.sh \
  scripts/seed.sh \
  scripts/restore.sh \
  backend/scripts/backup.sh
do
  if CZ_REQUIRE_FILE_SECRETS=1 COURTZON_SECRET_ROOT='' sh "$repo/$rel" >/dev/null 2>&1; then
    echo "FAIL: $rel started without COURTZON_SECRET_ROOT"
    fail=1
  else
    echo "PASS: $rel failed closed without COURTZON_SECRET_ROOT"
  fi
done

if [ "$fail" -eq 0 ]; then
  echo "INDEPENDENT_SECRETS_TEST=PASS"
else
  echo "INDEPENDENT_SECRETS_TEST=FAIL"
  exit 1
fi
