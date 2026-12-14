#!/bin/sh
# CZ-035-B: file-based secret loading.
#
# This file is sourced by backend/docker-entrypoint.sh and by the focused
# shell test. It never prints secret values; only variable names and paths
# appear in diagnostics.
#
# Contract:
# - For each supported KEY_FILE, load the file into KEY before the application
#   starts and before privileges are dropped.
# - Remove exactly one trailing newline when present. Preserve all other
#   bytes, including leading/trailing spaces.
# - If the file is missing and CZ_REQUIRE_FILE_SECRETS=1, fail closed.
# - If the file is missing and the direct KEY is already set (local
#   development), keep the direct value.
# - If the file exists, it overrides a stale direct value.
# - Empty files, files containing CR, and files consisting only of
#   whitespace are invalid. Leading/trailing spaces inside a non-empty
#   value are preserved exactly.
#
# Required mode is fail-closed:
# - Every key required by the selected deployment profile must have a
#   non-empty *_FILE path and a valid file.
# - Direct secret variables are rejected before loading, so they cannot
#   silently satisfy a file-backed requirement.
# - Optional features are enabled explicitly through their normal config:
#   STORAGE_PROVIDER=s3|r2, MAIL_TRANSPORT=smtp, ENABLE_API_DOCS=true,
#   CZ_SECRET_BACKUP_ENABLED=1 (default), and CZ_BOOTSTRAP_MODE=1 for the
#   one-time SUPER_ADMIN bootstrap. A disabled feature with no file is
#   accepted; a configured file path is still validated.
# - Local fallback is preserved only when CZ_REQUIRE_FILE_SECRETS != 1.

# CZ-035-B (F-C1): in-process record of managed keys whose values were loaded
# from a file or inherited descriptor by this loader. It is deliberately NOT
# exported: a child process cannot see it, and sourcing this library resets it,
# so an inherited environment value cannot pre-seed it. The direct-secret check
# skips exactly these keys, which is why a value the loader itself exported is
# never mistaken for an untrusted direct value on the next iteration.
_cz_loaded_secret_keys=' '

# Sets _cz_stripped from $1 with exactly one trailing newline removed.
cz_strip_one_trailing_newline() {
  _cz_nl='
'
  case "$1" in
    *"$_cz_nl") _cz_stripped=${1%"$_cz_nl"} ;;
    *) _cz_stripped=$1 ;;
  esac
}

# True when fail-closed required mode is active.
cz_required_mode() {
  [ "${CZ_REQUIRE_FILE_SECRETS:-0}" = "1" ]
}

# True when the key is required by the selected deployment profile.
cz_secret_key_is_required() {
  case "$1" in
    SESSION_SECRET|DB_PASSWORD|REDIS_PASSWORD|METRICS_TOKEN)
      return 0
      ;;
    PAYMOB_API_KEY|PAYMOB_SECRET|PAYMOB_HMAC_SECRET|PAYMOB_PUBLIC_KEY|PAYMOB_MERCHANT_ID)
      [ "${PAYMENT_GATEWAY_PROVIDER:-mock}" = "paymob" ]
      return $?
      ;;
    S3_SECRET_KEY)
      case "${STORAGE_PROVIDER:-local}" in
        s3|r2) return 0 ;;
        *) return 1 ;;
      esac
      ;;
    MAIL_PASS)
      [ "${MAIL_TRANSPORT:-log}" = "smtp" ]
      return $?
      ;;
    API_DOCS_TOKEN)
      [ "${ENABLE_API_DOCS:-false}" = "true" ]
      return $?
      ;;
    BACKUP_ENCRYPTION_KEY|DB_BACKUP_PASSWORD)
      [ "${CZ_SECRET_BACKUP_ENABLED:-1}" = "1" ]
      return $?
      ;;
    DB_MIGRATION_PASSWORD)
      [ -n "${DB_MIGRATION_USER:-}" ] || [ -n "${DB_MIGRATION_PASSWORD_FILE:-}" ]
      return $?
      ;;
    SUPER_ADMIN_PASSWORD)
      [ "${CZ_BOOTSTRAP_MODE:-0}" = "1" ]
      return $?
      ;;
    *)
      return 1
      ;;
  esac
}

# Reject direct values of in-scope secret variables in required mode. The
# check is by name only; values are never printed. Public identifiers
# (PAYMOB_PUBLIC_KEY, PAYMOB_MERCHANT_ID, S3_ACCESS_KEY) and MYSQL_USER are
# intentionally not in this list.
cz_reject_direct_secret_environment() {
  if ! cz_required_mode; then
    return 0
  fi
  for _cz_direct_key in \
    SESSION_SECRET \
    DB_PASSWORD \
    REDIS_PASSWORD \
    PAYMOB_API_KEY \
    PAYMOB_SECRET \
    PAYMOB_HMAC_SECRET \
    METRICS_TOKEN \
    S3_SECRET_KEY \
    BACKUP_ENCRYPTION_KEY \
    DB_BACKUP_PASSWORD \
    DB_MIGRATION_PASSWORD \
    API_DOCS_TOKEN \
    MAIL_PASS \
    MYSQL_ROOT_PASSWORD \
    MYSQL_PASSWORD \
    MYSQL_PWD \
    GRAFANA_PASSWORD \
    SUPER_ADMIN_PASSWORD \
    JWT_SECRET \
    SECRET_KEY
  do
    case " $_cz_loaded_secret_keys " in
      *" $_cz_direct_key "*)
        # Loaded from a file/descriptor by this loader. Its exported value is
        # trusted for this process and must not be reclassified as direct.
        continue
        ;;
    esac
    eval "_cz_direct_value=\${$_cz_direct_key:-}"
    if [ -n "${_cz_direct_value:-}" ]; then
      echo "ERROR: direct ${_cz_direct_key} is forbidden when CZ_REQUIRE_FILE_SECRETS=1; use ${_cz_direct_key}_FILE" >&2
      exit 1
    fi
  done
  unset _cz_direct_key _cz_direct_value
}

# Expected basename for each supported key.
cz_secret_basename() {
  case "$1" in
    SESSION_SECRET) printf '%s' 'session_secret' ;;
    DB_PASSWORD) printf '%s' 'db_password' ;;
    REDIS_PASSWORD) printf '%s' 'redis_password' ;;
    PAYMOB_API_KEY) printf '%s' 'paymob_api_key' ;;
    PAYMOB_SECRET) printf '%s' 'paymob_secret' ;;
    PAYMOB_HMAC_SECRET) printf '%s' 'paymob_hmac_secret' ;;
    PAYMOB_PUBLIC_KEY) printf '%s' 'paymob_public_key' ;;
    PAYMOB_MERCHANT_ID) printf '%s' 'paymob_merchant_id' ;;
    METRICS_TOKEN) printf '%s' 'metrics_token' ;;
    S3_SECRET_KEY) printf '%s' 's3_secret_key' ;;
    BACKUP_ENCRYPTION_KEY) printf '%s' 'backup_encryption_key' ;;
    DB_BACKUP_PASSWORD) printf '%s' 'db_backup_password' ;;
    DB_MIGRATION_PASSWORD) printf '%s' 'db_migration_password' ;;
    API_DOCS_TOKEN) printf '%s' 'api_docs_token' ;;
    MAIL_PASS) printf '%s' 'mail_pass' ;;
    SUPER_ADMIN_PASSWORD) printf '%s' 'super_admin_password' ;;
    *) return 1 ;;
  esac
}

# Canonical root and candidate containment (required mode only).
cz_validate_secret_path() {
  _cz_path_key=$1
  _cz_path=$2
  if ! cz_required_mode; then
    return 0
  fi
  _cz_root=${COURTZON_SECRET_ROOT:-}
  if [ -z "$_cz_root" ]; then
    echo "ERROR: COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1" >&2
    exit 1
  fi
  case "$_cz_root" in
    /*) ;;
    *) echo "ERROR: COURTZON_SECRET_ROOT must be an absolute path" >&2; exit 1 ;;
  esac
  if [ -L "$_cz_root" ]; then
    echo "ERROR: COURTZON_SECRET_ROOT must not be a symlink" >&2
    exit 1
  fi
  if [ ! -d "$_cz_root" ]; then
    echo "ERROR: COURTZON_SECRET_ROOT is missing or not a directory" >&2
    exit 1
  fi
  _cz_root_real=$(cd "$_cz_root" 2>/dev/null && pwd -P) || _cz_root_real=
  if [ -z "$_cz_root_real" ]; then
    echo "ERROR: COURTZON_SECRET_ROOT is not accessible" >&2
    exit 1
  fi
  case "$_cz_path" in
    /*) ;;
    *) echo "ERROR: ${_cz_path_key}_FILE must be an absolute path" >&2; exit 1 ;;
  esac
  case "/$_cz_path/" in
    */../*)
      echo "ERROR: ${_cz_path_key}_FILE must not contain '..'" >&2
      exit 1
      ;;
  esac
  _cz_expected=$(cz_secret_basename "$_cz_path_key" || true)
  if [ -z "$_cz_expected" ]; then
    echo "ERROR: no secret filename mapping exists for $_cz_path_key" >&2
    exit 1
  fi
  _cz_base=${_cz_path##*/}
  if [ "$_cz_base" != "$_cz_expected" ]; then
    echo "ERROR: ${_cz_path_key}_FILE must be named $_cz_expected" >&2
    exit 1
  fi
  if [ -L "$_cz_path" ]; then
    echo "ERROR: ${_cz_path_key}_FILE must not be a symlink" >&2
    exit 1
  fi
  if [ ! -f "$_cz_path" ]; then
    echo "ERROR: ${_cz_path_key}_FILE file is missing or not a regular file" >&2
    exit 1
  fi
  _cz_dir=${_cz_path%/*}
  [ -n "$_cz_dir" ] || _cz_dir=/
  _cz_parent_real=$(cd "$_cz_dir" 2>/dev/null && pwd -P) || _cz_parent_real=
  if [ -z "$_cz_parent_real" ]; then
    echo "ERROR: ${_cz_path_key}_FILE parent is not accessible" >&2
    exit 1
  fi
  if [ "$_cz_dir" != "$_cz_parent_real" ]; then
    echo "ERROR: ${_cz_path_key}_FILE parent path must not contain symlinks" >&2
    exit 1
  fi
  _cz_real="$_cz_parent_real/${_cz_path##*/}"
  case "$_cz_real" in
    "$_cz_root_real"/*) ;;
    *)
      echo "ERROR: ${_cz_path_key}_FILE must be inside COURTZON_SECRET_ROOT" >&2
      exit 1
      ;;
  esac
}

cz_find_secret_reader() {
  # Kept for callers that want the path on stdout. The production paths use
  # cz_resolve_secret_reader(), which does not fork: resolution runs before the
  # reader, while a pending descriptor may still be open.
  if cz_resolve_secret_reader; then
    printf '%s' "$CZ_SECRET_READER_PATH"
    return 0
  fi
  return 1
}

# Sets CZ_SECRET_READER_PATH (empty when not found) without any command
# substitution or helper process.
cz_resolve_secret_reader() {
  unset CZ_SECRET_READER_PATH 2>/dev/null || true
  CZ_SECRET_READER_PATH=
  case "$0" in
    */*) _cz_self_dir=${0%/*} ;;
    *) _cz_self_dir=. ;;
  esac
  [ -n "$_cz_self_dir" ] || _cz_self_dir=/
  # CZ-035-B (F-M4-8): the working directory is never a candidate. Only the
  # fixed deployment path and locations derived from the running script are
  # searched, so a writable cwd (/tmp, a shared home, ...) cannot supply the
  # reader that receives the inherited descriptor.
  for _cz_candidate in \
    /app/scripts/read-secret-value.js \
    "$_cz_self_dir/read-secret-value.js" \
    "$_cz_self_dir/../backend/scripts/read-secret-value.js"
  do
    if [ -f "$_cz_candidate" ]; then
      CZ_SECRET_READER_PATH=$_cz_candidate
      unset _cz_candidate _cz_self_dir
      return 0
    fi
  done
  unset _cz_candidate _cz_self_dir
  return 1
}

# CZ-035-B (F-M4-3): the Node secret reader is the only process that must run
# before the managed secrets are removed. It receives an explicit allowlist
# instead of the ambient environment:
# - the reader itself only needs the root-owner policy flag, which it combines
#   with the kernel descriptor it re-validates (it never trusts the flag alone);
# - Node needs only its platform runtime variables.
# The inherited descriptor is passed by the kernel as an open file descriptor,
# not through the environment, so the handoff still works under `env -i`.
cz_secret_reader_allowlist='PATH PATHEXT SystemRoot windir ComSpec TEMP TMP TMPDIR LANG LC_ALL LC_CTYPE LC_MESSAGES HOME USERPROFILE LD_LIBRARY_PATH DYLD_LIBRARY_PATH CZ_SECRET_ENFORCE_ROOT_OWNER'

# CZ-035-B (F-M4-7): resolve an external command to an executable path with
# shell builtins only, using PATH.
#
# A command substitution such as `$(command -v env)` forks a subshell, and that
# subshell inherits every open descriptor - including a pending secret
# descriptor. While a descriptor is still open, resolution therefore scans PATH
# with builtins instead. Only absolute PATH entries are accepted: a relative or
# empty entry (`.` in disguise) would execute a binary from the working
# directory. Sets CZ_RESOLVED_PATH; fails when nothing is executable.
cz_resolve_path() {
  unset CZ_RESOLVED_PATH 2>/dev/null || true
  CZ_RESOLVED_PATH=
  case "${1:-}" in
    '')
      return 1
      ;;
    */*)
      if [ -x "$1" ] && [ ! -d "$1" ]; then
        CZ_RESOLVED_PATH=$1
        return 0
      fi
      return 1
      ;;
  esac
  _cz_path_list=${PATH:-}
  _cz_ifs_saved=$IFS
  IFS=:
  for _cz_dir in $_cz_path_list; do
    case "$_cz_dir" in
      /*) ;;
      *) continue ;;
    esac
    if [ -x "$_cz_dir/$1" ] && [ ! -d "$_cz_dir/$1" ]; then
      CZ_RESOLVED_PATH=$_cz_dir/$1
      IFS=$_cz_ifs_saved
      unset _cz_path_list _cz_dir _cz_ifs_saved
      return 0
    fi
  done
  IFS=$_cz_ifs_saved
  unset _cz_path_list _cz_dir _cz_ifs_saved
  return 1
}

# CZ-035-B (F-M4-8): trusted executable resolution for fail-closed required
# mode. PATH is NOT consulted: only absolute directories listed in
# CZ_SECRET_TRUSTED_BIN are searched, so an inherited or poisoned PATH cannot
# substitute the helper that runs while the descriptor is open.
#
# Trusted paths and why they are accepted:
#   /usr/local/bin - node:alpine installs its runtime here
#   /usr/bin       - env/coreutils on Debian and Alpine
#   /bin           - busybox applets and /bin/env on Alpine
# This default is compiled into the source and is therefore trusted by
# construction. An explicit override is deployment configuration and is
# validated below.
CZ_SECRET_TRUSTED_BIN_DEFAULT='/usr/local/bin:/usr/bin:/bin'

# CZ-035-B (6.12I): true when a pending secret descriptor was already inherited
# from the parent process. Builtins only: this runs while such a descriptor may
# be open, and a forked child would inherit it.
#
# The key list must stay identical to the one in cz_export_secret_fds(); a
# static test compares them.
cz_has_inherited_secret_fd() {
  for _cz_probe_key in \
    SESSION_SECRET \
    DB_PASSWORD \
    REDIS_PASSWORD \
    PAYMOB_API_KEY \
    PAYMOB_SECRET \
    PAYMOB_HMAC_SECRET \
    PAYMOB_PUBLIC_KEY \
    PAYMOB_MERCHANT_ID \
    METRICS_TOKEN \
    S3_SECRET_KEY \
    BACKUP_ENCRYPTION_KEY \
    DB_BACKUP_PASSWORD \
    DB_MIGRATION_PASSWORD \
    API_DOCS_TOKEN \
    MAIL_PASS \
    SUPER_ADMIN_PASSWORD
  do
    eval "_cz_probe_value=\${CZ_SECRET_FD_${_cz_probe_key}-}"
    if [ -n "${_cz_probe_value:-}" ]; then
      unset _cz_probe_key _cz_probe_value
      return 0
    fi
  done
  unset _cz_probe_key _cz_probe_value
  return 1
}

# CZ-035-B (6.12I): true when the platform reports real POSIX owner and mode
# bits. MSYS and Cygwin emulate them - every directory reports 755 and the
# current user as owner - so a mode check there would be evidence of nothing.
# Deployments are Linux; the emulated case is handled by the builtin tier and
# documented as a limitation instead of being reported as a verified mode.
cz_platform_reports_posix_modes() {
  case "${MSYSTEM:-}" in
    '') ;;
    *) return 1 ;;
  esac
  case "${CYGWIN:-}" in
    '') ;;
    *) return 1 ;;
  esac
  case "${OSTYPE:-}" in
    msys*|cygwin*|win32*|mingw*) return 1 ;;
  esac
  return 0
}

# CZ-035-B (6.12I): policy for an observed owner and mode string.
#   $1 owner uid, $2 octal mode (for example 755 or 1777), $3 effective uid
# A trusted directory qualifies only when:
#   - no group-write and no other-write bit is set (mask 022), so no account
#     other than the owner can add an executable to it. This rejects /tmp
#     (1777), a group-writable 775 build directory and any world-writable
#     directory, whether or not this process owns it;
#   - the owner is root (0) or the effective user, so a directory controlled by
#     an unrelated account is never trusted even when its mode looks tight.
# CZ-035-B (6.12M): the effective uid is REQUIRED. An empty, missing or
# malformed uid is not evidence, so it fails closed instead of skipping the
# ownership comparison and accepting an arbitrary owner.
# ACLs and read-only bind mounts are outside what stat(1) reports; they can only
# add restrictions, so the check stays conservative.
cz_trusted_dir_mode_is_safe() {
  case "${1:-}" in ''|*[!0-9]*) return 1 ;; esac
  case "${2:-}" in ''|*[!0-7]*) return 1 ;; esac
  case "${3:-}" in ''|*[!0-9]*) return 1 ;; esac
  _cz_mode=$2
  while [ "${#_cz_mode}" -gt 3 ]; do
    _cz_mode=${_cz_mode#?}
  done
  if [ "${#_cz_mode}" -ne 3 ]; then
    unset _cz_mode
    return 1
  fi
  _cz_group=${_cz_mode#?}
  _cz_group=${_cz_group%?}
  _cz_other=${_cz_mode#??}
  _cz_owner=$1
  _cz_self=$3
  _cz_safe=1
  case "$_cz_group" in
    2|3|6|7) _cz_safe=0 ;;
  esac
  case "$_cz_other" in
    2|3|6|7) _cz_safe=0 ;;
  esac
  if [ "$_cz_owner" != "$_cz_self" ] && [ "$_cz_owner" != "0" ]; then
    _cz_safe=0
  fi
  unset _cz_mode _cz_group _cz_other _cz_owner _cz_self
  [ "$_cz_safe" = "1" ]
}

# CZ-035-B (6.12K): the validation tools themselves are resolved by absolute
# path from the compiled-in trusted directories. A PATH-resolved stat(1) or
# readlink(1) could be substituted, which would make every mode check below
# meaningless. Only absolute entries are considered and no command substitution
# is involved, so this is safe while a descriptor is open too.
#
# CZ-035-B (6.12L): resolving by absolute path is not enough - the tool object
# and its parent chain must be safe as well. Two commands are trusted by
# construction because every other check is built on them: stat(1) (owner and
# mode) and id(1) (effective uid). Their paths are fixed in the image and are
# never taken from PATH or the environment.
#
# CZ-035-B (6.12M): this is a DEPENDENCY, not independent bootstrap trust.
# id(1) is validated with stat(1), and stat(1) describes itself; no POSIX shell
# construction can establish either without one of them. The anchor is therefore
# the image: a non-root writer on any component of /usr/local/bin, /usr/bin or
# /bin defeats it - while equally being able to replace env/node, so the
# bootstrap boundary is exactly the boundary this code defends.
#
# What 6.12M does add is that a FAILED or EMPTY identity result is no longer
# treated as permission to accept any owner: see cz_trusted_dir_mode_is_safe.
cz_bootstrap_tool_path=
cz_find_bootstrap_tool() {
  cz_bootstrap_tool_path=
  case "${1:-}" in
    stat|id|readlink) ;;
    *) return 1 ;;
  esac
  _cz_bt_ifs=$IFS
  IFS=:
  for _cz_bt_dir in $CZ_SECRET_TRUSTED_BIN_DEFAULT; do
    case "$_cz_bt_dir" in
      /*) ;;
      *) continue ;;
    esac
    if [ -x "$_cz_bt_dir/$1" ] && [ ! -d "$_cz_bt_dir/$1" ]; then
      cz_bootstrap_tool_path=$_cz_bt_dir/$1
      break
    fi
  done
  IFS=$_cz_bt_ifs
  unset _cz_bt_dir _cz_bt_ifs
  [ -n "$cz_bootstrap_tool_path" ]
}

# CZ-035-B (6.12L): owner/mode rule for one path, judged by an explicit stat(1).
# Sets cz_chain_verdict to ok | unsafe | unknown. Returns 1 when the record or
# the effective uid is unusable, so callers fail closed.
cz_mode_of_path_is_safe() {
  cz_chain_verdict=unknown
  case "${2:-}" in
    ''|*[!0-9]*)
      # CZ-035-B (6.12M): without identity evidence the ownership rule cannot be
      # applied, so the answer is "no decision", never "accept".
      return 1
      ;;
  esac
  _cz_mo_record=$("$1" -c '%u %a' "$3" 2>/dev/null) || _cz_mo_record=
  if [ -z "${_cz_mo_record:-}" ]; then
    unset _cz_mo_record
    return 1
  fi
  _cz_mo_owner=${_cz_mo_record%% *}
  _cz_mo_mode=${_cz_mo_record#* }
  if [ "$_cz_mo_owner" = "$_cz_mo_record" ]; then
    unset _cz_mo_record _cz_mo_owner _cz_mo_mode
    return 1
  fi
  if cz_trusted_dir_mode_is_safe "$_cz_mo_owner" "$_cz_mo_mode" "$2"; then
    cz_chain_verdict=ok
  else
    cz_chain_verdict=unsafe
  fi
  unset _cz_mo_record _cz_mo_owner _cz_mo_mode
  return 0
}

# CZ-035-B (6.12L): every ancestor of one absolute directory, including "/",
# judged by an explicit stat(1). Used by the bootstrap, where the validated
# tools cannot be used yet.
cz_chain_of_dir_is_safe() {
  _cz_cd=${3:-}
  case "$_cz_cd" in
    '') return 1 ;;
    /*) ;;
    *) return 1 ;;
  esac
  _cz_cd_rest=${_cz_cd#/}
  _cz_cd_acc=
  while [ -n "$_cz_cd_rest" ]; do
    case "$_cz_cd_rest" in
      */*)
        _cz_cd_part=${_cz_cd_rest%%/*}
        _cz_cd_rest=${_cz_cd_rest#*/}
        ;;
      *)
        _cz_cd_part=$_cz_cd_rest
        _cz_cd_rest=
        ;;
    esac
    if [ -n "$_cz_cd_part" ]; then
      if [ -z "$_cz_cd_acc" ]; then
        _cz_cd_acc="/$_cz_cd_part"
      else
        _cz_cd_acc="$_cz_cd_acc/$_cz_cd_part"
      fi
      if ! cz_mode_of_path_is_safe "$1" "$2" "$_cz_cd_acc"; then
        unset _cz_cd _cz_cd_rest _cz_cd_part _cz_cd_acc
        return 1
      fi
      if [ "$cz_chain_verdict" != "ok" ]; then
        unset _cz_cd _cz_cd_rest _cz_cd_part _cz_cd_acc
        return 1
      fi
    fi
  done
  if ! cz_mode_of_path_is_safe "$1" "$2" "/"; then
    unset _cz_cd _cz_cd_rest _cz_cd_part _cz_cd_acc
    return 1
  fi
  if [ "$cz_chain_verdict" != "ok" ]; then
    unset _cz_cd _cz_cd_rest _cz_cd_part _cz_cd_acc
    return 1
  fi
  unset _cz_cd _cz_cd_rest _cz_cd_part _cz_cd_acc
  return 0
}

# CZ-035-B (6.12L): a validation tool is trusted only when its resolved object
# and BOTH ancestor chains - the original path that will be executed and the
# resolved target - satisfy the owner/mode rule.
cz_validation_tool_is_trusted() {
  _cz_vt_path=${1:-}
  _cz_vt_name=${2:-}
  case "$_cz_vt_path" in
    /*) ;;
    *) return 1 ;;
  esac
  if [ -d "$_cz_vt_path" ] || [ ! -x "$_cz_vt_path" ]; then
    return 1
  fi
  case "${_cz_vt_path##*/}" in
    "$_cz_vt_name") ;;
    *) return 1 ;;
  esac
  if ! cz_find_bootstrap_tool stat; then
    return 1
  fi
  _cz_vt_stat=$cz_bootstrap_tool_path
  if ! cz_find_bootstrap_tool id; then
    unset _cz_vt_path _cz_vt_name _cz_vt_stat
    return 1
  fi
  _cz_vt_self=$("$cz_bootstrap_tool_path" -u 2>/dev/null) || _cz_vt_self=
  # CZ-035-B (6.12M): an unavailable or malformed effective uid is not evidence.
  # Refusing here keeps the ownership rule mandatory instead of silently
  # accepting any owner of a tool.
  case "${_cz_vt_self:-}" in
    ''|*[!0-9]*)
      unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self
      return 1
      ;;
  esac
  _cz_vt_real=$_cz_vt_path
  if [ -L "$_cz_vt_path" ]; then
    if ! cz_find_bootstrap_tool readlink; then
      unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self
      return 1
    fi
    _cz_vt_real=$("$cz_bootstrap_tool_path" -f "$_cz_vt_path" 2>/dev/null) || _cz_vt_real=
    case "$_cz_vt_real" in
      /*) ;;
      *)
        unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real
        return 1
        ;;
    esac
    if [ ! -f "$_cz_vt_real" ]; then
      unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real
      return 1
    fi
  fi
  if ! cz_mode_of_path_is_safe "$_cz_vt_stat" "$_cz_vt_self" "$_cz_vt_real"; then
    unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real
    return 1
  fi
  if [ "$cz_chain_verdict" != "ok" ]; then
    unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real
    return 1
  fi
  _cz_vt_dir=${_cz_vt_path%/*}
  [ -n "$_cz_vt_dir" ] || _cz_vt_dir=/
  if ! cz_chain_of_dir_is_safe "$_cz_vt_stat" "$_cz_vt_self" "$_cz_vt_dir"; then
    unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real _cz_vt_dir
    return 1
  fi
  _cz_vt_dir=${_cz_vt_real%/*}
  [ -n "$_cz_vt_dir" ] || _cz_vt_dir=/
  if ! cz_chain_of_dir_is_safe "$_cz_vt_stat" "$_cz_vt_self" "$_cz_vt_dir"; then
    unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real _cz_vt_dir
    return 1
  fi
  unset _cz_vt_path _cz_vt_name _cz_vt_stat _cz_vt_self _cz_vt_real _cz_vt_dir
  return 0
}

# CZ-035-B (6.12L): a tool is used only after cz_validation_tool_is_trusted()
# accepted it; the accepted path is cached so the check runs once per tool.
cz_trusted_stat_bin=
cz_trusted_id_bin=
cz_trusted_readlink_bin=
cz_find_validation_tool() {
  cz_validation_tool_path=
  case "${1:-}" in
    stat)
      if [ -n "$cz_trusted_stat_bin" ]; then
        cz_validation_tool_path=$cz_trusted_stat_bin
        return 0
      fi
      ;;
    id)
      if [ -n "$cz_trusted_id_bin" ]; then
        cz_validation_tool_path=$cz_trusted_id_bin
        return 0
      fi
      ;;
    readlink)
      if [ -n "$cz_trusted_readlink_bin" ]; then
        cz_validation_tool_path=$cz_trusted_readlink_bin
        return 0
      fi
      ;;
    *)
      return 1
      ;;
  esac
  if ! cz_find_bootstrap_tool "$1"; then
    return 1
  fi
  _cz_tool_candidate=$cz_bootstrap_tool_path
  if ! cz_validation_tool_is_trusted "$_cz_tool_candidate" "$1"; then
    unset _cz_tool_candidate
    return 1
  fi
  case "$1" in
    stat) cz_trusted_stat_bin=$_cz_tool_candidate ;;
    id) cz_trusted_id_bin=$_cz_tool_candidate ;;
    readlink) cz_trusted_readlink_bin=$_cz_tool_candidate ;;
  esac
  cz_validation_tool_path=$_cz_tool_candidate
  unset _cz_tool_candidate
  return 0
}

# CZ-035-B (6.12I / 6.12K): read the owner and mode of one path with stat(1).
#
# Sets cz_trusted_dir_verdict to ok | unsafe | unknown. Returns 0 when a record
# was parsed (the verdict then decides), 1 when stat(1) is unavailable or its
# output is unusable - the caller must then fail closed.
#
# The name reflects its first use (directories); the same owner/mode rule is
# what a trusted executable file must satisfy, so 6.12K reuses it for files.
#
# MUST NOT be called while a pending secret descriptor is open: the command
# substitution forks a child that would inherit that descriptor. Callers gate it
# with cz_has_inherited_secret_fd.
cz_inspect_trusted_dir() {
  cz_trusted_dir_verdict=unknown
  if ! cz_find_validation_tool stat; then
    return 1
  fi
  _cz_stat_record=$("$cz_validation_tool_path" -c '%u %a' "$1" 2>/dev/null) || _cz_stat_record=
  if [ -z "${_cz_stat_record:-}" ]; then
    unset _cz_stat_record
    return 1
  fi
  _cz_stat_owner=${_cz_stat_record%% *}
  _cz_stat_mode=${_cz_stat_record#* }
  if [ "$_cz_stat_owner" = "$_cz_stat_record" ] || [ -z "${_cz_stat_mode:-}" ]; then
    unset _cz_stat_record _cz_stat_owner _cz_stat_mode
    return 1
  fi
  if cz_find_validation_tool id; then
    _cz_stat_self=$("$cz_validation_tool_path" -u 2>/dev/null) || _cz_stat_self=
  else
    _cz_stat_self=
  fi
  # CZ-035-B (6.12M): no identity evidence means the ownership rule cannot be
  # evaluated. The verdict stays "unknown" and the caller fails closed, instead
  # of accepting an arbitrary owner with the comparison skipped.
  case "${_cz_stat_self:-}" in
    ''|*[!0-9]*)
      unset _cz_stat_record _cz_stat_owner _cz_stat_mode _cz_stat_self
      cz_trusted_dir_verdict=unknown
      return 1
      ;;
  esac
  if cz_trusted_dir_mode_is_safe "$_cz_stat_owner" "$_cz_stat_mode" "$_cz_stat_self"; then
    cz_trusted_dir_verdict=ok
  else
    cz_trusted_dir_verdict=unsafe
  fi
  unset _cz_stat_record _cz_stat_owner _cz_stat_mode _cz_stat_self
  return 0
}

# CZ-035-B (6.12K / 6.12L): every ancestor directory of a resolved path must
# satisfy the same owner/mode rule. A safe leaf directory inside a group- or
# world-writable parent can be renamed and replaced wholesale, which would
# redirect the executable without ever touching the leaf. Delegates the walk to
# cz_chain_of_dir_is_safe() with the validated tools.
cz_trusted_chain_is_safe() {
  if ! cz_find_validation_tool stat; then
    return 1
  fi
  _cz_tc_stat=$cz_validation_tool_path
  if ! cz_find_validation_tool id; then
    unset _cz_tc_stat
    return 1
  fi
  _cz_tc_self=$("$cz_validation_tool_path" -u 2>/dev/null) || _cz_tc_self=
  # CZ-035-B (6.12M): an unavailable or malformed effective uid fails closed.
  case "${_cz_tc_self:-}" in
    ''|*[!0-9]*)
      unset _cz_tc_stat _cz_tc_self
      return 1
      ;;
  esac
  if cz_chain_of_dir_is_safe "$_cz_tc_stat" "$_cz_tc_self" "${1:-}"; then
    unset _cz_tc_stat _cz_tc_self
    return 0
  fi
  unset _cz_tc_stat _cz_tc_self
  return 1
}

# CZ-035-B (6.12K): establish the integrity of ONE executable object.
#
# Validating a directory is not object integrity. Inside a safe directory an
# executable can still be group- or world-writable, can be a symlink whose
# target was never checked, and can live under a replaceable parent. This
# therefore checks:
#   1. the structural form of the given path (absolute, no "." / ".." parts),
#   2. every ancestor directory of the ORIGINAL path (the path the child runs),
#   3. the fully resolved target (readlink -f) is an executable regular file,
#   4. that target's owner and mode (no group/other write; root or this user),
#   5. every ancestor directory of the resolved target with the same rule.
#
# Sets cz_exe_verdict to ok | unsafe | unknown (unknown = no tool / unparsable,
# which callers must treat as a hard failure).
#
# Symlinks are resolved rather than rejected on purpose: Alpine ships
# /usr/bin/env -> /bin/busybox, and a rejected symlink would break the image.
# What matters is that the object finally executed is safe.
cz_inspect_executable_object() {
  cz_exe_verdict=unknown
  _cz_obj_name=${1:-}
  _cz_obj_path=${2:-}
  case "$_cz_obj_name" in
    ''|*/*) return 1 ;;
  esac
  case "$_cz_obj_path" in
    '') return 1 ;;
    /*) ;;
    *) return 1 ;;
  esac
  case "$_cz_obj_path" in
    */../*|*/..|*/./*|*/.) return 1 ;;
  esac
  if [ ! -f "$_cz_obj_path" ] || [ ! -x "$_cz_obj_path" ]; then
    return 1
  fi
  # CZ-035-B (6.12L): the ORIGINAL path is what the child executes, so its own
  # ancestor chain must be safe as well. Checking only the resolved target would
  # accept a safe target reached through a replaceable directory: an attacker
  # could then swap the link (or the directory holding it) after this check and
  # the target chain would still look perfect.
  _cz_obj_dir=${_cz_obj_path%/*}
  [ -n "$_cz_obj_dir" ] || _cz_obj_dir=/
  if ! cz_trusted_chain_is_safe "$_cz_obj_dir"; then
    cz_exe_verdict=unsafe
    unset _cz_obj_name _cz_obj_path _cz_obj_dir
    return 0
  fi
  if ! cz_find_validation_tool readlink; then
    unset _cz_obj_name _cz_obj_path _cz_obj_dir
    return 1
  fi
  _cz_obj_real=$("$cz_validation_tool_path" -f "$_cz_obj_path" 2>/dev/null) || _cz_obj_real=
  if [ -z "${_cz_obj_real:-}" ]; then
    unset _cz_obj_name _cz_obj_path _cz_obj_real
    return 1
  fi
  case "$_cz_obj_real" in
    /*) ;;
    *)
      unset _cz_obj_name _cz_obj_path _cz_obj_real
      return 1
      ;;
  esac
  if [ ! -f "$_cz_obj_real" ] || [ ! -x "$_cz_obj_real" ]; then
    unset _cz_obj_name _cz_obj_path _cz_obj_real
    return 1
  fi
  if ! cz_inspect_trusted_dir "$_cz_obj_real"; then
    unset _cz_obj_name _cz_obj_path _cz_obj_real
    return 1
  fi
  if [ "$cz_trusted_dir_verdict" != "ok" ]; then
    cz_exe_verdict=unsafe
    unset _cz_obj_name _cz_obj_path _cz_obj_real
    return 0
  fi
  _cz_obj_dir=${_cz_obj_real%/*}
  [ -n "$_cz_obj_dir" ] || _cz_obj_dir=/
  if ! cz_trusted_chain_is_safe "$_cz_obj_dir"; then
    cz_exe_verdict=unsafe
    unset _cz_obj_name _cz_obj_path _cz_obj_real _cz_obj_dir
    return 0
  fi
  cz_exe_verdict=ok
  unset _cz_obj_name _cz_obj_path _cz_obj_real _cz_obj_dir
  return 0
}

# CZ-035-B (F-M4-9 / 6.12H / 6.12I): validate a trusted directory.
#
# An inherited CZ_SECRET_TRUSTED_BIN is attacker-controlled whenever the process
# environment is, and an absolute path is not automatically trusted: a
# world-writable directory (for example /tmp) can host a fake env/node that
# would then run with the pending descriptor open. Every entry must be:
#   - absolute, without "." or ".." components, and not the filesystem root,
#   - an existing directory,
#   - not a symlink (the link itself could be repointed),
#   - owned by root or by the effective user,
#   - free of group-write and other-write permission.
#
# The owner/mode evidence comes from stat(1) whenever the platform reports real
# modes. On such a platform a directory is never accepted without that evidence:
# if a descriptor is already inherited, stat(1) would fork the descriptor into
# an unrelated child, so the answer is "not trusted" rather than a guess. The
# builtin tier survives only for platforms that emulate POSIX modes (MSYS/
# Cygwin), where it cannot produce a deployment decision at all - and the
# descriptor path never consults the resulting list (see
# cz_resolve_reader_executables).
cz_validate_trusted_dir() {
  case "${1:-}" in
    ''|/|.|..) return 1 ;;
    /*) ;;
    *) return 1 ;;
  esac
  case "$1" in
    */../*|*/..|*/./*|*/.) return 1 ;;
  esac
  if [ -d "$1" ]; then :; else return 1; fi
  if [ -L "$1" ]; then
    return 1
  fi
  if cz_platform_reports_posix_modes; then
    # CZ-035-B (6.12J): on a platform with real modes there is no acceptable
    # mode-less answer. If a descriptor is already open, stat(1) would carry it
    # into an unrelated child, so the directory is simply not trusted.
    if cz_has_inherited_secret_fd; then
      return 1
    fi
    if cz_inspect_trusted_dir "$1"; then
      case "$cz_trusted_dir_verdict" in
        ok)
          cz_trusted_dir_verdict=
          return 0
          ;;
        *)
          cz_trusted_dir_verdict=
          return 1
          ;;
      esac
    fi
    # stat(1) missing or unparsable: no mode evidence, so fail closed.
    return 1
  fi
  # Emulated-mode platform (MSYS/Cygwin): builtin tier, development only, and
  # never a deployment decision. No fork happens here.
  if [ -w "$1" ]; then
    # `test -O` is not POSIX; probe it without forking (2 = unsupported).
    _cz_o_rc=0
    [ -O "$1" ] 2>/dev/null || _cz_o_rc=$?
    if [ "$_cz_o_rc" -ne 0 ]; then
      return 1
    fi
  fi
  return 0
}

if cz_has_inherited_secret_fd; then
  # CZ-035-B (6.12J): a secret descriptor is already in hand. Validating a
  # directory here would need stat(1) - a fork that would give the child the
  # pending descriptor - and the builtin tier is not evidence. Nothing is
  # validated and nothing is used: the reader takes the paths the trusted parent
  # prepared before the handoff (see cz_resolve_reader_executables).
  :
elif [ -n "${CZ_SECRET_TRUSTED_BIN+set}" ]; then
  _cz_trusted_ok=1
  _cz_ifs_saved=$IFS
  IFS=:
  for _cz_dir in $CZ_SECRET_TRUSTED_BIN; do
    if ! cz_validate_trusted_dir "$_cz_dir"; then
      _cz_trusted_ok=0
    fi
  done
  IFS=$_cz_ifs_saved
  if [ -z "${CZ_SECRET_TRUSTED_BIN:-}" ] || [ "$_cz_trusted_ok" != "1" ]; then
    echo "ERROR: CZ_SECRET_TRUSTED_BIN contains an unsafe directory; trusted executable resolution is disabled" >&2
    CZ_SECRET_TRUSTED_BIN=
  fi
  unset _cz_trusted_ok _cz_dir _cz_ifs_saved
else
  CZ_SECRET_TRUSTED_BIN=$CZ_SECRET_TRUSTED_BIN_DEFAULT
  # CZ-035-B (6.12I): the defaults are compiled in and trusted by construction,
  # but an image can still ship a writable helper directory. Where the platform
  # reports real modes, unsafe entries are dropped (with a diagnostic) so they
  # are never used for resolution; if none survive, resolution fails closed with
  # its own error. Symlinked and absent entries are skipped silently: merged-/
  # usr distributions provide /bin as a symlink to the already-checked /usr/bin,
  # and minimal images may not ship /usr/local/bin.
  if cz_platform_reports_posix_modes && ! cz_has_inherited_secret_fd; then
    _cz_safe_trusted_dirs=
    _cz_ifs_saved=$IFS
    IFS=:
    for _cz_dir in $CZ_SECRET_TRUSTED_BIN; do
      if [ ! -d "$_cz_dir" ] || [ -L "$_cz_dir" ]; then
        continue
      fi
      if cz_inspect_trusted_dir "$_cz_dir"; then
        if [ "$cz_trusted_dir_verdict" = "ok" ]; then
          if [ -z "$_cz_safe_trusted_dirs" ]; then
            _cz_safe_trusted_dirs=$_cz_dir
          else
            _cz_safe_trusted_dirs="$_cz_safe_trusted_dirs:$_cz_dir"
          fi
        else
          echo "ERROR: trusted directory $_cz_dir is group- or world-writable, or owned by another account; it is not used for secret-reader resolution" >&2
        fi
      else
        echo "ERROR: cannot verify the mode of trusted directory $_cz_dir; it is not used for secret-reader resolution" >&2
      fi
      cz_trusted_dir_verdict=
    done
    IFS=$_cz_ifs_saved
    CZ_SECRET_TRUSTED_BIN=$_cz_safe_trusted_dirs
    unset _cz_safe_trusted_dirs _cz_dir _cz_ifs_saved
  fi
fi

# CZ-035-B (6.12J): how strong the evidence behind CZ_SECRET_TRUSTED_BIN is.
#   stat     - every usable entry was validated with owner and mode bits read
#              from stat(1), while no secret descriptor was open.
#   emulated - the platform does not report real POSIX modes (MSYS/Cygwin); the
#              builtin tier was used. Development only; never a deployment.
#   deferred - a secret descriptor is already inherited, so no directory was
#              validated and the list must not be used for resolution. The
#              reader consumes the paths the parent prepared before the handoff.
#   none     - nothing usable survived validation.
# cz_prepare_trusted_executables() requires stat or emulated in required mode,
# which is why the descriptor-bearing child can never fall back to mode-less
# directory resolution.
CZ_SECRET_TRUSTED_STRENGTH=none
if cz_has_inherited_secret_fd; then
  CZ_SECRET_TRUSTED_STRENGTH=deferred
elif [ -z "${CZ_SECRET_TRUSTED_BIN:-}" ]; then
  CZ_SECRET_TRUSTED_STRENGTH=none
elif cz_platform_reports_posix_modes; then
  CZ_SECRET_TRUSTED_STRENGTH=stat
else
  CZ_SECRET_TRUSTED_STRENGTH=emulated
fi
export CZ_SECRET_TRUSTED_STRENGTH

cz_resolve_trusted_path() {
  unset CZ_RESOLVED_PATH 2>/dev/null || true
  CZ_RESOLVED_PATH=
  case "${1:-}" in
    '') return 1 ;;
    */*) return 1 ;;
  esac
  _cz_trusted_dirs=$CZ_SECRET_TRUSTED_BIN
  _cz_ifs_saved=$IFS
  IFS=:
  for _cz_dir in $_cz_trusted_dirs; do
    case "$_cz_dir" in
      /*) ;;
      *) continue ;;
    esac
    if [ -x "$_cz_dir/$1" ] && [ ! -d "$_cz_dir/$1" ]; then
      CZ_RESOLVED_PATH=$_cz_dir/$1
      IFS=$_cz_ifs_saved
      unset _cz_trusted_dirs _cz_dir _cz_ifs_saved
      return 0
    fi
  done
  IFS=$_cz_ifs_saved
  unset _cz_trusted_dirs _cz_dir _cz_ifs_saved
  return 1
}

# CZ-035-B (F-M4-8): resolve one executable according to the active mode.
cz_resolve_executable() {
  if cz_required_mode; then
    cz_resolve_trusted_path "$1"
  else
    cz_resolve_path "$1"
  fi
}

# CZ-035-B (6.12J): accept a resolved executable path with builtins only.
#
# Used in the descriptor-bearing process, where a fork would hand the pending
# descriptor to an unrelated process and where no reliable mode evidence can be
# obtained. The path must be absolute (no search, no relative PATH entry), free
# of "." and ".." components, executable, not a directory, and named exactly as
# expected, so a prepared value cannot be repointed at another program.
cz_trusted_executable_acceptable() {
  _cz_exe_name=${1:-}
  _cz_exe_path=${2:-}
  case "$_cz_exe_name" in
    ''|*/*) return 1 ;;
  esac
  case "$_cz_exe_path" in
    ''|*/../*|*/..|*/./*|*/.) return 1 ;;
    /*) ;;
    *) return 1 ;;
  esac
  if [ -d "$_cz_exe_path" ]; then
    return 1
  fi
  if [ ! -x "$_cz_exe_path" ]; then
    return 1
  fi
  case "${_cz_exe_path##*/}" in
    "$_cz_exe_name") return 0 ;;
    *) return 1 ;;
  esac
}

# CZ-035-B (6.12J): prepare the reader's executables BEFORE any secret
# descriptor is opened.
#
# This is the parent-side half of the 6.12J fix. While no descriptor exists,
# stat(1) may be used, so the trusted directories are validated with real owner
# and mode evidence and the resulting absolute paths are published for the
# descriptor-bearing process. That child never searches a directory and never
# judges a mode it cannot see.
#
# CZ-035-B (6.12K): the directory verdict alone is not executable-object
# integrity. Every prepared executable is additionally resolved through
# readlink(1) and checked as an object: regular file, no group/other write, owned
# by root or this user, with every ancestor directory protected by the same
# rule. See cz_inspect_executable_object.
#
# Refuses to run once a descriptor is inherited, instead of silently degrading:
# validation that happens after the handoff cannot be trusted, because the only
# mode evidence available then would come from a fork that carries the
# descriptor.
cz_prepare_trusted_executables() {
  unset CZ_SECRET_ENV_BIN CZ_SECRET_NODE_BIN CZ_SECRET_TRUSTED_READY 2>/dev/null || true
  if cz_required_mode && cz_has_inherited_secret_fd; then
    echo "ERROR: trusted executables must be prepared before the secret descriptor handoff" >&2
    return 1
  fi
  # CZ-035-B (6.12J): required mode only accepts directories whose owner and mode
  # were read from stat(1). A platform that can only offer the builtin tier is
  # an explicit development exception, never a deployment.
  if cz_required_mode; then
    case "${CZ_SECRET_TRUSTED_STRENGTH:-none}" in
      stat) ;;
      emulated)
        # Documented limitation: MSYS/Cygwin emulate POSIX modes, so no
        # deployment decision may be based on this. It exists so the same code
        # path can be exercised off Linux.
        ;;
      *)
        echo "ERROR: trusted directories were not validated with owner/mode evidence; refusing to prepare the secret reader" >&2
        return 1
        ;;
    esac
  fi
  if ! cz_resolve_executable env; then
    echo "ERROR: trusted env is not available for the secret reader" >&2
    return 1
  fi
  _cz_prep_env=$CZ_RESOLVED_PATH
  if ! cz_resolve_executable node; then
    echo "ERROR: node is required for hardened secret reads" >&2
    return 1
  fi
  _cz_prep_node=$CZ_RESOLVED_PATH
  if ! cz_trusted_executable_acceptable env "$_cz_prep_env" ||
    ! cz_trusted_executable_acceptable node "$_cz_prep_node"; then
    echo "ERROR: prepared trusted executables failed validation" >&2
    unset _cz_prep_env _cz_prep_node
    return 1
  fi
  # CZ-035-B (6.12K): a directory verdict is not object integrity. Where the
  # platform reports real modes, the executable object itself, the target of any
  # symlink, and every ancestor directory must be protected too. On an
  # emulated-mode platform (MSYS/Cygwin) only the structural checks above run,
  # which is why such a host can never produce a deployment decision.
  if cz_platform_reports_posix_modes; then
    if ! cz_inspect_executable_object env "$_cz_prep_env" ||
      [ "$cz_exe_verdict" != "ok" ]; then
      echo "ERROR: env object at $_cz_prep_env is not a protected executable" >&2
      unset _cz_prep_env _cz_prep_node
      return 1
    fi
    if ! cz_inspect_executable_object node "$_cz_prep_node" ||
      [ "$cz_exe_verdict" != "ok" ]; then
      echo "ERROR: node object at $_cz_prep_node is not a protected executable" >&2
      unset _cz_prep_env _cz_prep_node
      return 1
    fi
  fi
  CZ_SECRET_ENV_BIN=$_cz_prep_env
  CZ_SECRET_NODE_BIN=$_cz_prep_node
  CZ_SECRET_TRUSTED_READY=1
  export CZ_SECRET_ENV_BIN CZ_SECRET_NODE_BIN CZ_SECRET_TRUSTED_READY
  unset _cz_prep_env _cz_prep_node
  return 0
}

# CZ-035-B (6.12J): choose the reader's executables without forking and without
# searching anything while a descriptor may be open.
#
#   1. Descriptor in hand: use the paths the parent prepared, and only those.
#      Nothing else is acceptable, because this process cannot verify a
#      directory mode without forking the descriptor into a child.
#   2. No descriptor: resolve from the trusted directories, which were validated
#      with real owner/mode evidence when this library was sourced.
#
# There is no third case. The earlier `-w`/`-O` fallback is gone: it cannot see
# group or other write bits, so it is not evidence and must not select the
# program that runs with the pending descriptor.
cz_resolve_reader_executables() {
  cz_reader_env_bin=
  cz_reader_node_bin=
  if [ "${CZ_SECRET_TRUSTED_READY:-}" = "1" ]; then
    if cz_trusted_executable_acceptable env "${CZ_SECRET_ENV_BIN:-}" &&
      cz_trusted_executable_acceptable node "${CZ_SECRET_NODE_BIN:-}"; then
      cz_reader_env_bin=${CZ_SECRET_ENV_BIN:-}
      cz_reader_node_bin=${CZ_SECRET_NODE_BIN:-}
      return 0
    fi
    echo "ERROR: prepared trusted executables are unusable" >&2
    return 1
  fi
  if cz_required_mode && cz_has_inherited_secret_fd; then
    echo "ERROR: no trusted executables were prepared before the secret descriptor handoff" >&2
    return 1
  fi
  if ! cz_resolve_executable env; then
    echo "ERROR: trusted env is not available for the secret reader" >&2
    return 1
  fi
  cz_reader_env_bin=$CZ_RESOLVED_PATH
  if ! cz_resolve_executable node; then
    echo "ERROR: node is required for hardened secret reads" >&2
    return 1
  fi
  cz_reader_node_bin=$CZ_RESOLVED_PATH
  return 0
}

cz_run_secret_reader() {
  if ! cz_resolve_reader_executables; then
    return 1
  fi
  _cz_env_bin=$cz_reader_env_bin
  _cz_reader_node_bin=$cz_reader_node_bin
  case "${_cz_env_bin:-}" in
    /*) ;;
    *)
      echo "ERROR: could not resolve env for the secret reader" >&2
      return 1
      ;;
  esac
  if [ "$#" -lt 1 ]; then
    echo "ERROR: cz_run_secret_reader requires a command" >&2
    return 1
  fi
  _cz_reader_cmd=$1
  shift
  case "$_cz_reader_cmd" in
    node) _cz_reader_abs=$_cz_reader_node_bin ;;
    */*) _cz_reader_abs=$_cz_reader_cmd ;;
    *)
      echo "ERROR: unsupported secret reader command: $_cz_reader_cmd" >&2
      return 1
      ;;
  esac
  if [ -z "${_cz_reader_abs:-}" ] || [ ! -x "$_cz_reader_abs" ]; then
    echo "ERROR: node is required for hardened secret reads" >&2
    return 1
  fi
  case "$_cz_reader_abs" in
    */*) ;;
    *)
      echo "ERROR: could not resolve the secret reader executable" >&2
      return 1
      ;;
  esac
  set -- "$_cz_reader_abs" "$@"
  for _cz_name in $cz_secret_reader_allowlist; do
    eval "_cz_reader_value=\${$_cz_name-}"
    if [ -n "${_cz_reader_value-}" ]; then
      set -- "$_cz_name=$_cz_reader_value" "$@"
    fi
  done
  unset _cz_reader_value _cz_name _cz_reader_cmd _cz_reader_abs _cz_reader_node_bin
  # CZ-035-B (H-1 / 6.12H): run the reader with `exec`. The command-substitution
  # shell is REPLACED by env -> node, so exactly one process (the reader) carries
  # the pending descriptor while it runs; no intermediate shell and no forked
  # env remain. The reader itself appends the "x" sentinel to its output, so the
  # caller keeps byte-exact values (including trailing newlines) and the exec'd
  # program's exit status is the substitution's status.
  exec "$_cz_env_bin" -i "$@"
}

# Read a secret from an inherited descriptor through the trusted Node reader.
# The reader validates the descriptor's root ownership, regular-file type, mode,
# expected basename and containment, then reads with an explicit position. It
# never reopens the pathname, never prints the value, and never closes or
# rewinds the caller-owned descriptor.
cz_read_inherited_descriptor() {
  _cz_inh_key=$1
  _cz_inh_fd=$2
  if ! cz_resolve_secret_reader; then
    echo "ERROR: hardened secret reader not found" >&2
    return 1
  fi
  _cz_inh_reader=$CZ_SECRET_READER_PATH
  # CZ-035-B (H-1 / 6.12H): the reader appends the "x" sentinel itself, so the
  # substitution shell can be replaced by the reader (`exec`) without losing it.
  if _cz_inh_value=$(cz_run_secret_reader node "$_cz_inh_reader" --fd "$_cz_inh_fd" "$_cz_inh_key" "${COURTZON_SECRET_ROOT:-}"); then
    _cz_fd_value=${_cz_inh_value%x}
    return 0
  fi
  return 1
}

# cz_load_file_secret KEY
cz_load_file_secret() {
  _cz_key=$1
  _cz_file_var=${_cz_key}_FILE
  if cz_required_mode; then
    cz_reject_direct_secret_environment
  fi
  _cz_required=0
  if cz_secret_key_is_required "$_cz_key"; then
    _cz_required=1
  fi
  # CZ-035-B (F8): the trusted entrypoint hands validated secrets to the
  # unprivileged child as inherited descriptors. Consume that descriptor instead
  # of reopening a root-only pathname. Required mode only; the reader enforces
  # root ownership and fails closed on any mismatch. Turning the policy off does
  # not open a bypass, because the descriptor is then rejected outright.
  if cz_required_mode; then
    eval "_cz_fd=\${CZ_SECRET_FD_${_cz_key}:-}"
    if [ -n "${_cz_fd:-}" ]; then
      if cz_read_inherited_descriptor "$_cz_key" "$_cz_fd"; then
        export "$_cz_key=$_cz_fd_value"
        _cz_loaded_secret_keys="$_cz_loaded_secret_keys$_cz_key "
        unset _cz_fd _cz_fd_value _cz_inh_key _cz_inh_fd _cz_inh_reader _cz_inh_value
        return 0
      fi
      exit 1
    fi
  fi
  # Indirect lookup without relying on bash-only ${!name}.
  eval "_cz_file=\${$_cz_file_var:-}"
  if [ -z "${_cz_file:-}" ]; then
    if cz_required_mode && [ "$_cz_required" = "1" ]; then
      echo "ERROR: ${_cz_file_var} is required when CZ_REQUIRE_FILE_SECRETS=1" >&2
      exit 1
    fi
    return 0
  fi
  cz_validate_secret_path "$_cz_key" "$_cz_file"
  if [ -L "$_cz_file" ]; then
    echo "ERROR: ${_cz_file_var} file must not be a symlink: $_cz_file" >&2
    exit 1
  fi
  if [ ! -f "$_cz_file" ]; then
    if cz_required_mode; then
      echo "ERROR: ${_cz_file_var} file is missing: $_cz_file" >&2
      exit 1
    fi
    # Local development compatibility: keep the direct value when present.
    eval "_cz_existing=\${$_cz_key:-}"
    if [ -n "${_cz_existing:-}" ]; then
      return 0
    fi
    return 0
  fi
  if [ ! -r "$_cz_file" ]; then
    echo "ERROR: ${_cz_file_var} file is not readable: $_cz_file" >&2
    exit 1
  fi
  # Delegate the actual read to the hardened descriptor-based Node validator.
  # The sentinel preserves trailing newlines in command substitution; the
  # Node validator performs the exact-one-LF/CR/Unicode/content checks.
  if ! cz_resolve_secret_reader; then
    echo "ERROR: hardened secret reader not found" >&2
    exit 1
  fi
  _cz_reader=$CZ_SECRET_READER_PATH
  _cz_mode_flag=0
  if cz_required_mode; then
    _cz_mode_flag=1
  fi
  if _cz_node_value=$(cz_run_secret_reader node "$_cz_reader" "$_cz_file" "$_cz_key" "${COURTZON_SECRET_ROOT:-}" "$_cz_mode_flag"); then
    _cz_value=$_cz_node_value
    _cz_value=${_cz_value%x}
  else
    exit 1
  fi
  export "$_cz_key=$_cz_value"
  _cz_loaded_secret_keys="$_cz_loaded_secret_keys$_cz_key "
  unset _cz_value _cz_node_value _cz_reader _cz_mode_flag
}

# CZ-035-B: hand already-validated secrets to an unprivileged child.
#
# Trust model: the child receives an open descriptor to a file it could not
# open itself. Possession of that descriptor is kernel-enforced proof that the
# trusted entrypoint opened the file while running as root, before the
# privilege drop. An environment variable alone cannot fabricate a descriptor:
# the value only names an fd, and backend/scripts/secret-file.js re-verifies
# the descriptor (regular file, mode, owner, and the kernel-resolved
# /proc/self/fd path inside COURTZON_SECRET_ROOT with the expected basename).
#
# Dynamic descriptor allocation needs bash. When bash is unavailable this is a
# documented no-op and an unprivileged CLI consumer falls back to the hardened
# path read, which fails closed because the file is root-only.
cz_secret_fd_var() {
  printf 'CZ_SECRET_FD_%s' "$1"
}

# CZ-035-B (G4-06): exact, argument-count-sensitive command classification.
# The long-running server must not receive CLI secret descriptors. Only the
# supported two-argument commands are recognized; prefixes, extra arguments,
# alternative ordering, quoting tricks and shell wrappers are not treated as
# the server.
cz_command_is_long_running_server() {
  [ "$#" -eq 2 ] || return 1
  [ "$1" = "node" ] || return 1
  case "$2" in
    dist/server.js|/app/dist/server.js) return 0 ;;
    *) return 1 ;;
  esac
}

# CZ-035-B (G4-02): remove managed secret values from this shell's exported
# environment after they have been loaded and handed off as descriptors. File
# paths (KEY_FILE) and CZ_SECRET_FD_* are retained. Used by the independent
# command wrappers so arbitrary child commands do not inherit every secret.
cz_unset_managed_secret_values() {
  for _cz_unset_key in \
    SESSION_SECRET \
    DB_PASSWORD \
    REDIS_PASSWORD \
    PAYMOB_API_KEY \
    PAYMOB_SECRET \
    PAYMOB_HMAC_SECRET \
    METRICS_TOKEN \
    S3_SECRET_KEY \
    BACKUP_ENCRYPTION_KEY \
    DB_BACKUP_PASSWORD \
    DB_MIGRATION_PASSWORD \
    API_DOCS_TOKEN \
    MAIL_PASS \
    MYSQL_ROOT_PASSWORD \
    MYSQL_PASSWORD \
    MYSQL_PWD \
    GRAFANA_PASSWORD \
    SUPER_ADMIN_PASSWORD \
    JWT_SECRET \
    SECRET_KEY
  do
    eval "unset $_cz_unset_key" 2>/dev/null || true
  done
  unset _cz_unset_key
}

# CZ-035-B (G4-04): close one consumed inherited descriptor before any helper
# process starts. Shell engines that load only one secret call this immediately
# after cz_load_file_secret so the mysql client cannot inherit the descriptor.
cz_close_inherited_secret_fd() {
  _cz_close_key=${1:-}
  case "$_cz_close_key" in
    SESSION_SECRET|DB_PASSWORD|REDIS_PASSWORD|PAYMOB_API_KEY|PAYMOB_SECRET|PAYMOB_HMAC_SECRET|METRICS_TOKEN|S3_SECRET_KEY|BACKUP_ENCRYPTION_KEY|DB_BACKUP_PASSWORD|DB_MIGRATION_PASSWORD|API_DOCS_TOKEN|MAIL_PASS|MYSQL_ROOT_PASSWORD|MYSQL_PASSWORD|MYSQL_PWD|GRAFANA_PASSWORD|SUPER_ADMIN_PASSWORD|JWT_SECRET|SECRET_KEY)
      ;;
    *)
      echo "ERROR: refusing unknown secret name in cz_close_inherited_secret_fd" >&2
      return 1
      ;;
  esac

  eval "_cz_close_fd=\${CZ_SECRET_FD_${_cz_close_key}-}"
  if [ -n "${_cz_close_fd:-}" ]; then
    case "$_cz_close_fd" in
      ''|*[!0-9]*)
        echo "ERROR: invalid inherited descriptor for $_cz_close_key" >&2
        return 1
        ;;
    esac
    if [ "$_cz_close_fd" -ge 3 ]; then
      if [ -n "${BASH_VERSION:-}" ]; then
        eval "exec ${_cz_close_fd}<&-" 2>/dev/null || true
        if [ -e /proc/self/fd ] && [ -e "/proc/self/fd/${_cz_close_fd}" ]; then
          echo "ERROR: failed to close inherited descriptor for $_cz_close_key" >&2
          return 1
        fi
      fi
    fi
    eval "unset CZ_SECRET_FD_${_cz_close_key}" 2>/dev/null || true
  fi
  unset _cz_close_key _cz_close_fd
  return 0
}

cz_export_secret_fds() {
  if ! cz_required_mode; then
    return 0
  fi
  if [ -z "${BASH_VERSION:-}" ]; then
    return 0
  fi
  if [ ! -e /proc/self/fd ]; then
    return 0
  fi
  # The long-running server consumes the loaded values from its environment
  # and never calls the CLI resolver; do not leak descriptors into its lifetime.
  # Classification is exact (G4-06).
  if cz_command_is_long_running_server "$@"; then
    return 0
  fi
  # CZ-035-B (6.12J): validate the trusted directories and resolve the reader's
  # executables here, while this process is still the privileged parent and no
  # descriptor exists. The child receives absolute, already-validated paths and
  # never has to search a directory or judge a mode it cannot see.
  if ! cz_prepare_trusted_executables; then
    echo "ERROR: cannot prepare trusted executables before handing off secret descriptors" >&2
    exit 1
  fi
  for _cz_fd_key in \
    SESSION_SECRET \
    DB_PASSWORD \
    REDIS_PASSWORD \
    PAYMOB_API_KEY \
    PAYMOB_SECRET \
    PAYMOB_HMAC_SECRET \
    PAYMOB_PUBLIC_KEY \
    PAYMOB_MERCHANT_ID \
    METRICS_TOKEN \
    S3_SECRET_KEY \
    BACKUP_ENCRYPTION_KEY \
    DB_BACKUP_PASSWORD \
    DB_MIGRATION_PASSWORD \
    API_DOCS_TOKEN \
    MAIL_PASS \
    SUPER_ADMIN_PASSWORD
  do
    eval "_cz_fd_file=\${${_cz_fd_key}_FILE:-}"
    [ -n "${_cz_fd_file:-}" ] || continue
    _cz_fd=
    if ! exec {_cz_fd}<"$_cz_fd_file"; then
      echo "ERROR: cannot open validated descriptor for $_cz_fd_key" >&2
      exit 1
    fi
    # CZ-035-B (F-M4-7): build the variable name with parameter expansion. A
    # command substitution here would fork a subshell that inherits the
    # descriptor that was just opened.
    _cz_fd_name=CZ_SECRET_FD_${_cz_fd_key}
    export "$_cz_fd_name=$_cz_fd"
  done
  unset _cz_fd_key _cz_fd_file _cz_fd _cz_fd_name
}

# Load every secret the backend consumes from process.env.
cz_load_file_secrets() {
  for _cz_key in \
    SESSION_SECRET \
    DB_PASSWORD \
    REDIS_PASSWORD \
    PAYMOB_API_KEY \
    PAYMOB_SECRET \
    PAYMOB_HMAC_SECRET \
    PAYMOB_PUBLIC_KEY \
    PAYMOB_MERCHANT_ID \
    METRICS_TOKEN \
    S3_SECRET_KEY \
    BACKUP_ENCRYPTION_KEY \
    DB_BACKUP_PASSWORD \
    DB_MIGRATION_PASSWORD \
    API_DOCS_TOKEN \
    MAIL_PASS \
    SUPER_ADMIN_PASSWORD
  do
    cz_load_file_secret "$_cz_key"
  done
}
