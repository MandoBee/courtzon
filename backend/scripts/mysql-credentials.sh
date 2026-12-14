#!/bin/sh
# CZ-035-B (F-M4-1/F-M4-2): protected MySQL option-file lifecycle for shell
# scripts.
#
# Usage:
#   . "$DIR/mysql-credentials.sh"
#   CZ_MYSQL_CLI="$(dirname "$MYSQL_CRED_LIB")/mysql-option-file-cli.js"
#   if [ -n "$DB_PASSWORD" ]; then
#     cz_mysql_credentials_init_from_var DB_PASSWORD || exit 1
#     trap 'cz_mysql_credentials_cleanup' EXIT
#   fi
#   cz_mysql_client mysqldump --defaults-extra-file="$CZ_MYSQL_OPTION_FILE" ...
#
# Trust model:
# - The password is copied into a NON-exported shell variable, then every
#   managed secret is removed from the environment BEFORE any child process is
#   started (F-M4-2). No `env`, `sed`, `awk` or Node process is used to
#   enumerate the environment.
# - The password reaches the helper on stdin only. It never appears in argv,
#   the child environment, stdout, stderr or xtrace output.
# - The helper and the MySQL client both run under `env -i` with an explicit
#   allowlist (F-M4-1), so nothing outside CZ_MYSQL_CHILD_ENV_ALLOWLIST is
#   forwarded - including out-of-contract CZ_SECRET_FD_* names.
# - `env` and the target command are resolved to absolute paths first, so the
#   sanitized PATH cannot change which binary runs.
# - The helper creates the option file with mode 0600 inside a 0700 directory;
#   the caller removes the directory after the client exits.
# - If secure invocation cannot be established (no `env`, an unresolvable
#   command, a helper failure) the function fails closed. Callers must never
#   fall back to MYSQL_PWD or --password.

CZ_MYSQL_OPTION_FILE=
CZ_MYSQL_OPTION_DIR=

# Closed set of managed secret variables. Mirrors MANAGED_SECRET_KEYS in
# backend/scripts/secret-env-keys.js and cz_reject_direct_secret_environment in
# backend/scripts/load-file-secrets.sh; MYSQL_PWD is the legacy client channel
# and is always removed. `CZ_SECRET_FD_<key>` descriptor variables are derived
# from this list, so no environment enumeration is needed.
CZ_MYSQL_MANAGED_SECRETS='SESSION_SECRET DB_PASSWORD REDIS_PASSWORD PAYMOB_API_KEY PAYMOB_SECRET PAYMOB_HMAC_SECRET METRICS_TOKEN S3_SECRET_KEY BACKUP_ENCRYPTION_KEY DB_BACKUP_PASSWORD DB_MIGRATION_PASSWORD API_DOCS_TOKEN MAIL_PASS MYSQL_ROOT_PASSWORD MYSQL_PASSWORD GRAFANA_PASSWORD SUPER_ADMIN_PASSWORD JWT_SECRET SECRET_KEY MYSQL_PWD'

# Non-secret variables retained for the Node CLI and the MySQL client.
CZ_MYSQL_CHILD_ENV_ALLOWLIST='PATH PATHEXT SystemRoot windir ComSpec TEMP TMP TMPDIR LANG LC_ALL LC_CTYPE LC_MESSAGES HOME USERPROFILE MYSQL_HOME LD_LIBRARY_PATH DYLD_LIBRARY_PATH'

cz_mysql_credentials_cleanup() {
  # Only remove a directory that matches the helper's naming scheme; never run
  # rm -rf on an unexpected path.
  case "${CZ_MYSQL_OPTION_DIR:-}" in
    */cz-mysql-cred-*) rm -rf "$CZ_MYSQL_OPTION_DIR" 2>/dev/null || true ;;
  esac
  CZ_MYSQL_OPTION_FILE=
  CZ_MYSQL_OPTION_DIR=
}

# Remove every managed secret, plus every descriptor variable generated for it
# by the trusted entrypoint, using shell builtins only. This must run before any
# child process is spawned: a process launched while the secrets are still
# present would inherit exactly what this function is meant to remove.
#
# The key list is the authoritative closed set, so no environment enumeration is
# needed - and none is attempted: a command substitution, a pipeline or an
# external helper would each fork a child that inherits the very secrets being
# removed. Arbitrary, unknown variable names cannot be enumerated portably by
# POSIX shell; the `env -i` boundary in cz_mysql_env() is what keeps any
# out-of-contract variable away from the Node helper and the MySQL client.
cz_mysql_credentials_unset_source() {
  for _cz_name in $CZ_MYSQL_MANAGED_SECRETS; do
    unset "$_cz_name" "CZ_SECRET_FD_$_cz_name" 2>/dev/null || true
  done
  unset _cz_name
}

# CZ-035-B (F-M4-4): keys whose *pending* inherited descriptor must survive the
# isolation step because `cz_load_file_secret KEY` has not consumed it yet.
#
# It is an in-process shell variable, never exported: a child process cannot see
# it, and sourcing this library resets it, so an inherited value cannot pre-seed
# it. Only names registered here (and validated against the closed allowlist)
# have their descriptor preserved by cz_mysql_credentials_hold_secrets().
CZ_MYSQL_PENDING_SECRETS=' '

# Register the secret keys this shell still has to load from an inherited
# descriptor. Names are validated against the authoritative allowlist before any
# indirect expansion happens.
cz_mysql_credentials_pending_secret() {
  for _cz_name in "$@"; do
    case " $CZ_MYSQL_MANAGED_SECRETS " in
      *" $_cz_name "*) ;;
      *)
        echo "ERROR: refusing unknown pending secret name in cz_mysql_credentials_pending_secret" >&2
        return 1
        ;;
    esac
  done
  for _cz_name in "$@"; do
    case " $CZ_MYSQL_PENDING_SECRETS " in
      *" $_cz_name "*) ;;
      *) CZ_MYSQL_PENDING_SECRETS="$CZ_MYSQL_PENDING_SECRETS $_cz_name" ;;
    esac
  done
  unset _cz_name
  return 0
}

# CZ-035-B (F-M4-5): close one operating-system descriptor.
#
# The value is validated before it is used in a redirection: only plain decimal
# numbers of at most three digits are accepted, and standard descriptors 0-2 are
# never touched. An invalid or already-closed number is a silent no-op, so a
# hostile environment value cannot redirect a close to an unrelated descriptor.
cz_mysql_credentials_close_fd() {
  case "${1:-}" in
    ''|*[!0-9]*) return 0 ;;
  esac
  if [ "${#1}" -gt 3 ]; then
    return 0
  fi
  if [ "$1" -lt 3 ]; then
    return 0
  fi
  eval "exec $1>&-" 2>/dev/null || true
  return 0
}

# CZ-035-B (F-M4-5): close the descriptor of a secret that has been consumed,
# remove its descriptor variable and drop it from the pending registry. Call it
# immediately after cz_load_file_secret KEY, before any helper process starts.
cz_mysql_credentials_close_pending_secret() {
  for _cz_name in "$@"; do
    case " $CZ_MYSQL_MANAGED_SECRETS " in
      *" $_cz_name "*) ;;
      *)
        echo "ERROR: refusing unknown secret name in cz_mysql_credentials_close_pending_secret" >&2
        return 1
        ;;
    esac
  done
  for _cz_name in "$@"; do
    eval "_cz_fd_num=\${CZ_SECRET_FD_${_cz_name}-}"
    cz_mysql_credentials_close_fd "${_cz_fd_num:-}"
    unset "CZ_SECRET_FD_${_cz_name}" 2>/dev/null || true
  done
  _cz_remaining=' '
  for _cz_candidate in $CZ_MYSQL_PENDING_SECRETS; do
    _cz_keep=1
    for _cz_name in "$@"; do
      if [ "$_cz_candidate" = "$_cz_name" ]; then
        _cz_keep=0
      fi
    done
    if [ "$_cz_keep" = "1" ]; then
      _cz_remaining="$_cz_remaining$_cz_candidate "
    fi
  done
  CZ_MYSQL_PENDING_SECRETS=$_cz_remaining
  unset _cz_remaining _cz_keep _cz_candidate _cz_name _cz_fd_num
  return 0
}

# CZ-035-B (F-M4-3/F-M4-4/F-M4-5): keep the named secret variables available to
# this shell as NON-exported variables, and drop every other managed secret from
# the exported environment. Helper processes started afterwards (mkdir, date,
# tee, the shell that spawns the secret reader) can then not inherit them.
#
# Pending descriptors: when a key was registered with
# cz_mysql_credentials_pending_secret(), its `CZ_SECRET_FD_<key>` value is
# preserved - but as a NON-exported shell variable, so the reader still receives
# the number and the child processes still receive nothing.
#
# F-M4-5 (actual descriptor isolation): hiding a variable is not enough, because
# the operating-system descriptor is inherited independently of the environment.
# Every descriptor that belongs to a secret this workflow does NOT load is
# therefore CLOSED here, and the pending descriptor is closed by
# cz_mysql_credentials_close_pending_secret() once it has been consumed. After
# this function returns, the only secret descriptor still open is the pending
# one.
#
# The name list is supplied by our own source code, never by the environment,
# and the values never leave this shell: `unset` removes the exported variable,
# and the reassignment recreates it without the export attribute.
cz_mysql_credentials_hold_secrets() {
  for _cz_name in "$@"; do
    case " $CZ_MYSQL_MANAGED_SECRETS " in
      *" $_cz_name "*) ;;
      *)
        echo "ERROR: refusing unknown secret name in cz_mysql_credentials_hold_secrets" >&2
        return 1
        ;;
    esac
  done
  for _cz_name in "$@"; do
    eval "_cz_hold_${_cz_name}=\${${_cz_name}-}"
  done
  # Private, non-exported scratch list of descriptor numbers the reader still
  # needs. `unset` first so an inherited value cannot pre-seed it.
  unset CZ_MYSQL_PENDING_FDS 2>/dev/null || true
  CZ_MYSQL_PENDING_FDS=' '
  for _cz_name in $CZ_MYSQL_PENDING_SECRETS; do
    eval "_cz_fd_hold_${_cz_name}=\${CZ_SECRET_FD_${_cz_name}-}"
    eval "_cz_pending_fd=\${_cz_fd_hold_${_cz_name}-}"
    if [ -n "${_cz_pending_fd-}" ]; then
      CZ_MYSQL_PENDING_FDS="$CZ_MYSQL_PENDING_FDS$_cz_pending_fd "
    fi
  done
  unset _cz_pending_fd
  # Close every inherited descriptor whose secret this workflow never loads.
  # A descriptor number that is also registered as pending is never closed, so a
  # duplicated value cannot destroy the descriptor the reader still needs.
  for _cz_name in $CZ_MYSQL_MANAGED_SECRETS; do
    _cz_pending=0
    case " $CZ_MYSQL_PENDING_SECRETS " in
      *" $_cz_name "*) _cz_pending=1 ;;
    esac
    if [ "${_cz_pending:-0}" = "0" ]; then
      eval "_cz_fd_num=\${CZ_SECRET_FD_${_cz_name}-}"
      _cz_skip=0
      if [ -n "${_cz_fd_num:-}" ]; then
        case " $CZ_MYSQL_PENDING_FDS " in
          *" $_cz_fd_num "*) _cz_skip=1 ;;
        esac
      fi
      if [ "$_cz_skip" = "0" ]; then
        cz_mysql_credentials_close_fd "${_cz_fd_num:-}"
      fi
    fi
  done
  CZ_MYSQL_PENDING_FDS=' '
  unset _cz_pending _cz_fd_num _cz_skip
  cz_mysql_credentials_unset_source
  for _cz_name in "$@"; do
    eval "_cz_holder=\${_cz_hold_${_cz_name}-}"
    if [ -n "${_cz_holder-}" ]; then
      eval "${_cz_name}=\${_cz_holder}"
    fi
    unset "_cz_hold_${_cz_name}"
  done
  for _cz_name in $CZ_MYSQL_PENDING_SECRETS; do
    eval "_cz_fd_holder=\${_cz_fd_hold_${_cz_name}-}"
    if [ -n "${_cz_fd_holder-}" ]; then
      eval "CZ_SECRET_FD_${_cz_name}=\${_cz_fd_holder}"
    fi
    unset "_cz_fd_hold_${_cz_name}"
  done
  unset _cz_holder _cz_fd_holder _cz_name
  return 0
}

# Execute a command with only the allowlisted, non-secret variables in its
# environment.
#
# `env -i` guarantees nothing else is forwarded. `env` and the target command
# are resolved to absolute paths before the environment is replaced, so command
# resolution never depends on the sanitized PATH. Fails closed (non-zero, no
# output) when the invocation cannot be established.
cz_mysql_env() {
  _cz_env_bin=$(command -v env 2>/dev/null) || _cz_env_bin=
  case "${_cz_env_bin:-}" in
    /*) ;;
    *)
      echo "ERROR: could not resolve env to an absolute path" >&2
      return 127
      ;;
  esac

  if [ "$#" -lt 1 ]; then
    echo "ERROR: cz_mysql_env requires a command" >&2
    return 127
  fi

  _cz_cmd=$1
  shift
  case "$_cz_cmd" in
    */*) _cz_abs=$_cz_cmd ;;
    *) _cz_abs=$(command -v "$_cz_cmd" 2>/dev/null) || _cz_abs= ;;
  esac
  # A bare name (no path separator) cannot be executed without a PATH lookup,
  # and the sanitized PATH must decide nothing: fail closed instead.
  if [ -z "${_cz_abs:-}" ] || [ ! -x "$_cz_abs" ]; then
    echo "ERROR: could not resolve ${_cz_cmd} to an executable path" >&2
    return 127
  fi
  case "$_cz_abs" in
    */*) ;;
    *)
      echo "ERROR: could not resolve ${_cz_cmd} to an executable path" >&2
      return 127
      ;;
  esac

  set -- "$_cz_abs" "$@"
  for _cz_name in $CZ_MYSQL_CHILD_ENV_ALLOWLIST; do
    eval "_cz_value=\${$_cz_name:-}"
    if [ -n "${_cz_value:-}" ]; then
      set -- "$_cz_name=$_cz_value" "$@"
    fi
  done
  unset _cz_value _cz_name _cz_cmd _cz_abs

  exec "$_cz_env_bin" -i "$@"
}

cz_mysql_credentials_init_from_var() {
  _cz_var=$1

  # Never let `set -x` print the expanded password. The call itself passes only
  # the variable name.
  _cz_xtrace=0
  case $- in
    *x*) _cz_xtrace=1; set +x ;;
  esac

  # A non-exported copy is not part of the environment, so the secrets can be
  # removed from the environment before the helper process exists.
  eval "_cz_password=\${$_cz_var:-}"

  # F-M4-3 (audit 6.11): sanitize unconditionally, so the guarantee does not
  # depend on the password being present nor on the caller calling
  # cz_mysql_credentials_unset_source a second time.
  cz_mysql_credentials_unset_source

  if [ -z "${_cz_password:-}" ]; then
    unset _cz_password
    case "$_cz_xtrace" in 1) set -x ;; esac
    return 0
  fi

  _cz_node="${CZ_NODE_BIN:-node}"
  if ! command -v "$_cz_node" >/dev/null 2>&1; then
    echo "ERROR: node is required for secure MySQL credential handling" >&2
    unset _cz_password
    case "$_cz_xtrace" in 1) set -x ;; esac
    return 1
  fi

  # Prefer the CLI that ships next to this library (callers set CZ_MYSQL_CLI from
  # the resolved library directory). This avoids picking up an unrelated copy
  # from $PWD and works when cron runs with an unexpected working directory.
  _cz_cli=
  if [ -n "${CZ_MYSQL_CLI:-}" ] && [ -f "${CZ_MYSQL_CLI}" ]; then
    _cz_cli=$CZ_MYSQL_CLI
  fi

  _cz_caller_dir=$(cd "$(dirname "$0")" 2>/dev/null && pwd)
  if [ -z "$_cz_cli" ]; then
    for _cz_candidate in \
      "$_cz_caller_dir/mysql-option-file-cli.js" \
      "$_cz_caller_dir/../backend/scripts/mysql-option-file-cli.js" \
      "$PWD/backend/scripts/mysql-option-file-cli.js"
    do
      if [ -f "$_cz_candidate" ]; then
        _cz_cli=$_cz_candidate
        break
      fi
    done
  fi
  if [ -z "$_cz_cli" ]; then
    echo "ERROR: mysql-option-file-cli.js not found" >&2
    unset _cz_password
    case "$_cz_xtrace" in 1) set -x ;; esac
    return 1
  fi

  # F-M4-1: the helper only receives the allowlisted environment; the password
  # travels on stdin.
  if ! _cz_path=$(printf '%s' "$_cz_password" | cz_mysql_env "$_cz_node" "$_cz_cli"); then
    echo "ERROR: failed to create a protected MySQL credential file" >&2
    unset _cz_password
    case "$_cz_xtrace" in 1) set -x ;; esac
    return 1
  fi
  unset _cz_password

  if [ -z "${_cz_path:-}" ] || [ ! -s "$_cz_path" ]; then
    echo "ERROR: secure MySQL credential file was not created" >&2
    case "$_cz_xtrace" in 1) set -x ;; esac
    return 1
  fi

  CZ_MYSQL_OPTION_FILE=$_cz_path
  CZ_MYSQL_OPTION_DIR=$(dirname "$_cz_path")
  unset _cz_node _cz_caller_dir _cz_cli _cz_candidate _cz_path _cz_var
  case "$_cz_xtrace" in 1) set -x ;; esac
  return 0
}

# Run a MySQL client with the allowlisted environment. The subshell keeps the
# previous "call and return" contract even though the client itself replaces the
# process image.
cz_mysql_client() {
  (
    cz_mysql_env "$@"
  )
}
