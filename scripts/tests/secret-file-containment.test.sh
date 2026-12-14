#!/bin/sh
# CZ-035-B: shell loader secret-root containment and Unicode policy.
# Linux-only; uses dummy values and temporary paths outside the repository.
set -u

script_dir=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$script_dir/../.." && pwd)
loader="$repo/backend/scripts/load-file-secrets.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
root="$tmp/root"
outside="$tmp/outside"
mkdir -p "$root" "$outside"
printf 'dummy\n' > "$root/session_secret"
chmod 400 "$root/session_secret"

check() {
  CZ_REQUIRE_FILE_SECRETS=1 COURTZON_SECRET_ROOT="${1-$root}" SESSION_SECRET_FILE="${2-$root/session_secret}" \
    sh -c ". '$loader'; cz_load_file_secret SESSION_SECRET" >/dev/null 2>&1
}

fail=0
if check "$root" "$root/session_secret"; then echo "PASS: valid file inside root"; else echo "FAIL: valid file"; fail=1; fi
printf 'dummy\n' > "$outside/session_secret"; chmod 400 "$outside/session_secret"
if check "$root" "$outside/session_secret"; then echo "FAIL: outside root accepted"; fail=1; else echo "PASS: outside root rejected"; fi
if check "$root" "$root/../outside/session_secret"; then echo "FAIL: traversal accepted"; fail=1; else echo "PASS: traversal rejected"; fi
printf 'dummy\n' > "$root/wrong_name"; chmod 400 "$root/wrong_name"
if check "$root" "$root/wrong_name"; then echo "FAIL: wrong basename accepted"; fail=1; else echo "PASS: wrong basename rejected"; fi

if [ "$(uname -s)" = "Linux" ]; then
  ln -s "$outside/session_secret" "$root/link_session"
  if check "$root" "$root/link_session"; then echo "FAIL: symlink accepted"; fail=1; else echo "PASS: symlink rejected"; fi
  rm "$root/link_session"

  ln -s "$outside" "$root/parent_link"
  if check "$root" "$root/parent_link/session_secret"; then echo "FAIL: parent symlink escape accepted"; fail=1; else echo "PASS: parent symlink escape rejected"; fi
  rm "$root/parent_link"
else
  echo "SKIP: symlink tests require Linux symlink semantics"
fi

if check "" "$root/session_secret"; then echo "FAIL: missing root accepted"; fail=1; else echo "PASS: missing root rejected"; fi
rm -f "$root/session_secret"
printf '\302\240' > "$root/session_secret"
chmod 400 "$root/session_secret"
if check "$root" "$root/session_secret"; then echo "FAIL: U+00A0 accepted"; fail=1; else echo "PASS: U+00A0 rejected"; fi
rm -f "$root/session_secret"
printf '\342\200\203' > "$root/session_secret"
chmod 400 "$root/session_secret"
if check "$root" "$root/session_secret"; then echo "FAIL: U+2003 accepted"; fail=1; else echo "PASS: U+2003 rejected"; fi

if [ "$fail" -eq 0 ]; then echo "SECRET_CONTAINMENT_TEST=PASS"; else echo "SECRET_CONTAINMENT_TEST=FAIL"; exit 1; fi
