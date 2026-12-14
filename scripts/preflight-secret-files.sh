#!/bin/sh
# CZ-035-B: required secret-file preflight.
#
# Run this on the host before a production-like `docker compose up`. It never
# creates files or prints contents. It checks names, ownership, modes, empty
# files, CR bytes and whitespace-only values. Optional feature files are checked
# when their *_FILE path is configured or when CZ_PREFLIGHT_FULL_SECRET_SET=1.
# Local development (CZ_REQUIRE_FILE_SECRETS != 1) skips the checks.
set -u

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
SECRET_LOADER="$ROOT/backend/scripts/load-file-secrets.sh"
if [ ! -r "$SECRET_LOADER" ]; then
  echo "FAIL: shared secret loader not found: $SECRET_LOADER" >&2
  exit 1
fi
. "$SECRET_LOADER"

fail=0

if [ "${CZ_REQUIRE_FILE_SECRETS:-0}" != "1" ]; then
  echo "preflight: CZ_REQUIRE_FILE_SECRETS != 1; local mode, skipping required secret-file checks."
  exit 0
fi

root=${COURTZON_SECRET_ROOT:-}
if [ -z "$root" ]; then
  echo "FAIL: COURTZON_SECRET_ROOT is not set" >&2
  exit 1
fi
case "$root" in
  /*) ;;
  *) echo "FAIL: COURTZON_SECRET_ROOT must be an absolute path: $root" >&2; exit 1 ;;
esac
check_no_symlink_components() {
  _root=$1
  _current=
  _old_ifs=$IFS
  set -f
  IFS='/'
  for _comp in ${_root#/}; do
    IFS=$_old_ifs
    [ -n "$_comp" ] || { IFS='/'; continue; }
    case "$_comp" in
      .|..)
        echo "FAIL: secret root must not contain . or .. components: $_root" >&2
        exit 1
        ;;
    esac
    _current="$_current/$_comp"
    if [ -L "$_current" ]; then
      echo "FAIL: secret root path component must not be a symlink: $_current" >&2
      exit 1
    fi
    if [ ! -e "$_current" ]; then
      break
    fi
    IFS='/'
  done
  set +f
  IFS=$_old_ifs
}
check_no_symlink_components "$root"
if [ -L "$root" ]; then
  echo "FAIL: secret root must not be a symlink: $root" >&2
  exit 1
fi

# Ownership policy (M1-03):
# - Host provisioning is the authority for ownership. Every secret-bearing file
#   and directory must be root:root with the mode checked below.
# - MySQL (0600/0400 root), Redis, Prometheus and Grafana each receive their own
#   root-owned directory. They read the file either as root before their own
#   privilege drop (mysql/redis official entrypoints) or as a fixed image user
#   that needs the world-readable 0444 monitoring mode (prometheus/grafana).
#   Widening those modes is therefore deliberate and limited to monitoring.
# - The backend application enforces the same root owner only when
#   CZ_SECRET_ENFORCE_ROOT_OWNER=1 (set by docker-compose.yml), because host-side
#   CLI tooling may legitimately run under the deploying account.
check_dir() {
  _path=$1
  _want_mode=$2
  _label=$3
  if [ -L "$_path" ]; then
    echo "FAIL: $_label directory must not be a symlink: $_path" >&2
    fail=1
    return
  fi
  if [ ! -d "$_path" ]; then
    echo "FAIL: $_label directory is missing: $_path" >&2
    fail=1
    return
  fi
  set -- $(stat -c '%u %g %a' "$_path")
  _uid=$1
  _gid=$2
  _mode=$3
  if [ "$_uid" != "0" ] || [ "$_gid" != "0" ]; then
    echo "FAIL: $_label directory must be root:root: $_path ($_uid:$_gid)" >&2
    fail=1
  fi
  if [ "$_mode" != "$_want_mode" ]; then
    echo "FAIL: $_label directory mode must be $_want_mode: $_path ($_mode)" >&2
    fail=1
  fi
}

check_content() {
  _path=$1
  _label=$2
  if [ ! -s "$_path" ]; then
    echo "FAIL: $_label file is empty: $_path" >&2
    fail=1
    return
  fi
  # A CR is incompatible with the loader's "remove exactly one LF" rule.
  # od only feeds the check; it never prints the file contents.
  if od -An -t u1 "$_path" | tr -s ' ' '\n' | grep -qx '13'; then
    echo "FAIL: $_label file contains CR: $_path" >&2
    fail=1
    return
  fi
  if LC_ALL=C grep -q "$(printf '\302\240')" "$_path" 2>/dev/null; then
    echo "FAIL: $_label file contains rejected Unicode whitespace: $_path" >&2
    fail=1
    return
  fi
  if LC_ALL=C grep -q "$(printf '\342\200\203')" "$_path" 2>/dev/null; then
    echo "FAIL: $_label file contains rejected Unicode whitespace: $_path" >&2
    fail=1
    return
  fi
  # Leading/trailing spaces are meaningful and preserved. A value containing
  # only ASCII whitespace is treated as an empty/misconfigured secret.
  if [ -z "$(LC_ALL=C tr -d '[:space:]' < "$_path")" ]; then
    echo "FAIL: $_label file contains only whitespace: $_path" >&2
    fail=1
  fi
}

check_file() {
  _path=$1
  _want_mode=$2
  _label=$3
  if [ -L "$_path" ]; then
    echo "FAIL: $_label file must not be a symlink: $_path" >&2
    fail=1
    return
  fi
  if [ ! -f "$_path" ]; then
    echo "FAIL: $_label file is missing: $_path" >&2
    fail=1
    return
  fi
  set -- $(stat -c '%u %g %a' "$_path")
  _uid=$1
  _gid=$2
  _mode=$3
  if [ "$_uid" != "0" ] || [ "$_gid" != "0" ]; then
    echo "FAIL: $_label file must be root:root: $_path ($_uid:$_gid)" >&2
    fail=1
  fi
  if [ "$_mode" != "$_want_mode" ]; then
    echo "FAIL: $_label file mode must be $_want_mode: $_path ($_mode)" >&2
    fail=1
  fi
  if [ ! -r "$_path" ]; then
    echo "FAIL: $_label file is not readable by this process: $_path" >&2
    fail=1
    return
  fi
  check_content "$_path" "$_label"
}

# Optional backend secrets are checked when their file path is configured,
# or when the operator explicitly asks for the full inventory.
check_optional_backend_file() {
  _env_name=$1
  _file_name=$2
  _key=$3
  eval "_configured=\${$_env_name:-}"
  _required=0
  if cz_secret_key_is_required "$_key"; then
    _required=1
  fi
  if [ "${CZ_PREFLIGHT_FULL_SECRET_SET:-0}" != "1" ] && [ "$_required" != "1" ] && [ -z "$_configured" ]; then
    return 0
  fi
  check_file "$root/backend/$_file_name" 400 "backend-optional"
}

check_dir "$root" 700 "secret root"
check_dir "$root/backend" 700 "backend secret"
check_dir "$root/mysql" 700 "mysql secret"
check_dir "$root/redis" 700 "redis secret"

for _name in \
  session_secret \
  db_password \
  redis_password \
  paymob_api_key \
  paymob_secret \
  paymob_hmac_secret \
  paymob_public_key \
  paymob_merchant_id \
  metrics_token
do
  check_file "$root/backend/$_name" 400 "backend"
done

for _spec in \
  S3_SECRET_KEY_FILE:s3_secret_key:S3_SECRET_KEY \
  BACKUP_ENCRYPTION_KEY_FILE:backup_encryption_key:BACKUP_ENCRYPTION_KEY \
  DB_BACKUP_PASSWORD_FILE:db_backup_password:DB_BACKUP_PASSWORD \
  DB_MIGRATION_PASSWORD_FILE:db_migration_password:DB_MIGRATION_PASSWORD \
  API_DOCS_TOKEN_FILE:api_docs_token:API_DOCS_TOKEN \
  MAIL_PASS_FILE:mail_pass:MAIL_PASS
do
  _env_name=${_spec%%:*}
  _rest=${_spec#*:}
  _file_name=${_rest%%:*}
  _key=${_rest##*:}
  check_optional_backend_file "$_env_name" "$_file_name" "$_key"
done

check_file "$root/mysql/root_password" 400 "mysql"
check_file "$root/redis/redis_password" 400 "redis"

if [ "${CZ_PREFLIGHT_MONITORING:-0}" = "1" ]; then
  check_dir "$root/prometheus" 755 "prometheus secret"
  check_file "$root/prometheus/metrics_token" 444 "prometheus"
  check_dir "$root/grafana" 755 "grafana secret"
  check_file "$root/grafana/admin_password" 444 "grafana"
fi

if [ "$fail" -ne 0 ]; then
  echo "PREFLIGHT_RESULT=FAIL" >&2
  exit 1
fi

echo "PREFLIGHT_RESULT=PASS"
