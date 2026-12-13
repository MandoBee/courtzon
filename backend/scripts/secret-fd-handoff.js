/**
 * CZ-035-B — explicit inherited-descriptor handoff for CLI child processes.
 *
 * The trusted entrypoint opens each validated secret file as root and exports
 * `CZ_SECRET_FD_<KEY>=<parent fd>`. `stdio: 'inherit'` only configures fds 0, 1
 * and 2; it is not a promise that unrelated inherited descriptors are absent.
 * Unknown `CZ_SECRET_FD_*` names are therefore rejected in required mode rather
 * than ignored, and a caller may pass an explicit key allowlist. Descriptors for
 * keys outside that allowlist are closed in this process and removed from the
 * child environment (see `options.keys`).
 *
 * This module turns the inherited descriptors into an explicit `stdio` array:
 *
 *   parent fd of key #0 -> child fd 3
 *   parent fd of key #1 -> child fd 4
 *   ...
 *
 * and rewrites `CZ_SECRET_FD_<KEY>` in the child environment to the child fd
 * number, so the Bash loader and the nested Node reader address the same
 * descriptor. The mapping is deterministic: keys are sorted, and child fd
 * numbers start at 3.
 *
 * Every mapped descriptor is validated before the child is created. If any
 * supplied descriptor is missing, unreadable, not a regular file, owned by a
 * non-root user, group/world accessible, outside COURTZON_SECRET_ROOT, or named
 * differently from the expected secret, planning throws and the caller must
 * fail closed. There is no pathname fallback.
 *
 * Descriptor ownership: mapped descriptors are inherited from the trusted
 * entrypoint and are not closed here. This process closes only descriptors that
 * an explicit key allowlist excludes, so they cannot reach the delegated child.
 */
import { closeSync } from 'node:fs';
import { SECRET_FILENAMES, validateInheritedFd } from './secret-file.js';
import { MANAGED_SECRET_KEYS } from './secret-env-keys.js';

export const SECRET_FD_PREFIX = 'CZ_SECRET_FD_';
export const FIRST_CHILD_FD = 3;

/**
 * Return the sorted known secret keys that have an inherited descriptor
 * variable. Unknown names are not returned; planSecretFdHandoff() rejects them
 * in required mode so they cannot be silently ignored.
 */
export function listInheritedDescriptorKeys(env = process.env) {
  return Object.keys(env)
    .filter((name) => name.startsWith(SECRET_FD_PREFIX) && name.length > SECRET_FD_PREFIX.length)
    .map((name) => name.slice(SECRET_FD_PREFIX.length))
    .filter((key) => SECRET_FILENAMES[key] !== undefined)
    .sort();
}

function listAllDescriptorKeys(env) {
  return Object.keys(env)
    .filter((name) => name.startsWith(SECRET_FD_PREFIX) && name.length > SECRET_FD_PREFIX.length)
    .map((name) => name.slice(SECRET_FD_PREFIX.length))
    .sort();
}

/**
 * Build the explicit stdio configuration and child environment for a delegated
 * shell engine. Throws (fail closed) when a supplied descriptor is invalid or
 * an unknown descriptor variable is present in required mode.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ keys?: string[] }} [options]
 *   `keys` restricts the handoff to an explicit allowlist. Descriptors for other
 *   known keys are closed in this process and removed from the child environment.
 */
export function planSecretFdHandoff(env = process.env, options = {}) {
  const baseEnv = { ...env };

  if (baseEnv.CZ_REQUIRE_FILE_SECRETS !== '1') {
    return { stdio: 'inherit', env: baseEnv, mapped: [], closed: [], explicit: false };
  }

  // Defense in depth: never forward a managed secret value to the delegated
  // shell engine, even if a caller forgot buildCliChildEnv().
  for (const key of MANAGED_SECRET_KEYS) {
    delete baseEnv[key];
  }

  const allKeys = listAllDescriptorKeys(baseEnv);
  const unknownKeys = allKeys.filter((key) => SECRET_FILENAMES[key] === undefined);
  if (unknownKeys.length > 0) {
    // A forged or out-of-contract descriptor name cannot select a secret, and
    // must not be ignored: ignoring it would leave the descriptor inheritable
    // and the environment ambiguous.
    throw new Error(
      `Unknown inherited secret descriptor variable: ${SECRET_FD_PREFIX}${unknownKeys[0]}`,
    );
  }

  const requestedKeys = Array.isArray(options.keys)
    ? new Set(options.keys)
    : null;
  const mappedKeys = requestedKeys
    ? allKeys.filter((key) => requestedKeys.has(key))
    : allKeys;

  const childEnv = { ...baseEnv };
  const enforceRootOwner = baseEnv.CZ_SECRET_ENFORCE_ROOT_OWNER === '1';
  const parentFds = [];
  const mapped = [];
  const closed = [];

  for (const key of mappedKeys) {
    const name = `${SECRET_FD_PREFIX}${key}`;
    const parentFd = validateInheritedFd(baseEnv[name], baseEnv.COURTZON_SECRET_ROOT, key, {
      enforceRootOwner,
    });
    const childFd = FIRST_CHILD_FD + parentFds.length;
    parentFds.push(parentFd);
    childEnv[name] = String(childFd);
    mapped.push({ name, key, parentFd, childFd });
  }

  // CZ-035-B G4-04/G4-07: an explicit allowlist also bounds descriptor
  // inheritance. Close descriptors the delegated engine does not need, unless
  // the same fd is already mapped for an allowed key.
  if (requestedKeys) {
    const allowedFds = new Set(parentFds);
    for (const key of allKeys) {
      if (requestedKeys.has(key)) continue;
      const name = `${SECRET_FD_PREFIX}${key}`;
      const rawFd = childEnv[name];
      const fd = Number(rawFd);

      if (Number.isInteger(fd) && fd >= FIRST_CHILD_FD && !allowedFds.has(fd)) {
        try {
          closeSync(fd);
          closed.push({ name, key, fd });
        } catch {
          /* already closed or not owned by this process */
        }
      }
      delete childEnv[name];
    }
  }

  if (mappedKeys.length === 0) {
    return { stdio: 'inherit', env: childEnv, mapped: [], closed, explicit: false };
  }

  return {
    stdio: ['inherit', 'inherit', 'inherit', ...parentFds],
    env: childEnv,
    mapped,
    closed,
    explicit: true,
  };
}
