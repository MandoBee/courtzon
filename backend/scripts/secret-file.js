/**
 * CZ-035-B — hardened secret-file validation.
 *
 * Trust boundary:
 * - Required mode canonicalizes the secret root and enforces expected basenames.
 * - On Linux, traversal is pinned with directory file descriptors via
 *   /proc/self/fd and O_NOFOLLOW, then the final file is opened O_NOFOLLOW,
 *   validated with fstat, and read from the same descriptor.
 * - No environment "loaded" marker is trusted.
 *
 * Privilege-drop hand-off (M1-01):
 * - The trusted entrypoint reads and validates every required secret as root
 *   before dropping privileges, then keeps each validated file open on an
 *   inherited descriptor and exports CZ_SECRET_FD_<KEY>=<fd>.
 * - A CLI that runs as the unprivileged app user consumes that descriptor
 *   instead of reopening the root-only file. Possession of an open descriptor
 *   to an unreadable file is kernel-enforced proof of a prior privileged open,
 *   so an environment variable alone cannot forge it: this module re-verifies
 *   the descriptor with fstat and the kernel-resolved /proc/self/fd path.
 * - The raw KEY value in the environment is never accepted as proof.
 *
 * Windows fallback:
 * - O_NOFOLLOW and /proc/self/fd are not available. The fallback performs
 *   canonical-realpath containment and lstat checks, but cannot provide the
 *   same parent-directory race resistance. It is documented, not claimed equal.
 */
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  readlinkSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';

// Hard upper bound for a secret file. Secrets are short values (tokens,
// passwords, keys); a larger file is a misconfiguration and is rejected before
// allocating a buffer.
const MAX_SECRET_BYTES = 64 * 1024;

export const SECRET_FILENAMES = Object.freeze({
  SESSION_SECRET: 'session_secret',
  DB_PASSWORD: 'db_password',
  REDIS_PASSWORD: 'redis_password',
  PAYMOB_API_KEY: 'paymob_api_key',
  PAYMOB_SECRET: 'paymob_secret',
  PAYMOB_HMAC_SECRET: 'paymob_hmac_secret',
  PAYMOB_PUBLIC_KEY: 'paymob_public_key',
  PAYMOB_MERCHANT_ID: 'paymob_merchant_id',
  METRICS_TOKEN: 'metrics_token',
  S3_SECRET_KEY: 's3_secret_key',
  BACKUP_ENCRYPTION_KEY: 'backup_encryption_key',
  DB_BACKUP_PASSWORD: 'db_backup_password',
  DB_MIGRATION_PASSWORD: 'db_migration_password',
  API_DOCS_TOKEN: 'api_docs_token',
  MAIL_PASS: 'mail_pass',
  SUPER_ADMIN_PASSWORD: 'super_admin_password',
});

function fail(message) {
  throw new Error(message);
}

/**
 * Lexical root validation for the inherited-descriptor path.
 *
 * This must not touch the filesystem: the secret root is typically a
 * root-only 0700 directory, and an unprivileged CLI process cannot traverse it
 * (realpath would fail with EACCES). The descriptor's identity is proven by
 * fstat plus the kernel-resolved /proc/self/fd target, not by re-reading the
 * root directory.
 */
function validateRootLexical(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    fail('COURTZON_SECRET_ROOT is required');
  }
  if (!path.isAbsolute(root)) {
    fail('COURTZON_SECRET_ROOT must be an absolute path');
  }
  if (root.split(/[\\/]/).includes('..')) {
    fail('COURTZON_SECRET_ROOT must not contain ..');
  }
  return path.resolve(root);
}

function canonicalRoot(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    fail('COURTZON_SECRET_ROOT is required');
  }
  if (!path.isAbsolute(root)) {
    fail('COURTZON_SECRET_ROOT must be an absolute path');
  }
  if (root.split(/[\\/]/).includes('..')) {
    fail('COURTZON_SECRET_ROOT must not contain ..');
  }
  let stat;
  try {
    stat = lstatSync(root);
  } catch {
    fail('COURTZON_SECRET_ROOT is missing');
  }
  if (stat.isSymbolicLink()) {
    fail('COURTZON_SECRET_ROOT must not be a symlink');
  }
  if (!stat.isDirectory()) {
    fail('COURTZON_SECRET_ROOT is not a directory');
  }
  try {
    return realpathSync(root);
  } catch {
    fail('COURTZON_SECRET_ROOT is not accessible');
  }
}

function validateCandidate(rootReal, filePath, key) {
  const expected = SECRET_FILENAMES[key];
  if (!expected) {
    fail(`No secret filename mapping exists for ${key}`);
  }
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    fail(`${key}_FILE is required`);
  }
  if (!path.isAbsolute(filePath)) {
    fail(`${key}_FILE must be an absolute path`);
  }
  if (filePath.split(/[\\/]/).includes('..')) {
    fail(`${key}_FILE must not contain ..`);
  }
  if (path.basename(filePath) !== expected) {
    fail(`${key}_FILE must be named ${expected}`);
  }

  let stat;
  try {
    stat = lstatSync(filePath);
  } catch {
    fail(`${key}_FILE file is missing`);
  }
  if (stat.isSymbolicLink()) {
    fail(`${key}_FILE must not be a symlink`);
  }
  if (!stat.isFile()) {
    fail(`${key}_FILE is not a regular file`);
  }

  const relative = path.relative(rootReal, filePath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail(`${key}_FILE must be inside COURTZON_SECRET_ROOT`);
  }

  let current = rootReal;
  for (const componentName of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, componentName);
    let component;
    try {
      component = lstatSync(current);
    } catch {
      fail(`${key}_FILE path is missing`);
    }
    if (component.isSymbolicLink()) {
      fail(`${key}_FILE path must not contain symlinks`);
    }
  }

  let resolved;
  try {
    resolved = realpathSync(filePath);
  } catch {
    fail(`${key}_FILE is not accessible`);
  }
  const resolvedRelative = path.relative(rootReal, resolved);
  if (resolvedRelative.startsWith('..') || path.isAbsolute(resolvedRelative)) {
    fail(`${key}_FILE escapes COURTZON_SECRET_ROOT`);
  }
  return resolved;
}

function validateContent(value, key) {
  if (value.endsWith('\n')) {
    value = value.slice(0, -1);
  }
  if (value.includes('\r')) {
    fail(`${key}_FILE file contains CR`);
  }
  if (value.length === 0) {
    fail(`${key}_FILE file is empty`);
  }
  if (value.includes('\u00A0') || value.includes('\u2003')) {
    fail(`${key}_FILE file contains rejected Unicode whitespace`);
  }
  // ASCII whitespace policy only; other Unicode is meaningful content.
  if (!/[^\t\n\f\v ]/.test(value)) {
    fail(`${key}_FILE file contains only whitespace`);
  }
  return value;
}

/**
 * Read a descriptor from offset zero with positional reads (pread semantics).
 *
 * `readSync(..., position)` never advances the descriptor's shared file offset,
 * so the same descriptor can be resolved repeatedly and by a forked/exec'd
 * child without seeing an empty value. Descriptors are never closed here; the
 * caller owns them.
 */
function readDescriptorFromStart(fd, key) {
  const stat = fstatSync(fd);
  if (!stat.isFile()) {
    fail(`${key}_FILE is not a regular file`);
  }
  if (stat.size > MAX_SECRET_BYTES) {
    fail(`${key}_FILE is too large`);
  }
  const buffer = Buffer.alloc(stat.size);
  let total = 0;
  while (total < buffer.length) {
    const bytes = readSync(fd, buffer, total, buffer.length - total, total);
    if (bytes === 0) break;
    total += bytes;
  }
  return validateContent(buffer.subarray(0, total).toString('utf8'), key);
}

function readFdValue(fd, key, { enforceMode }) {
  const stat = fstatSync(fd);
  if (!stat.isFile()) {
    fail(`${key}_FILE is not a regular file`);
  }
  if (enforceMode && process.platform !== 'win32') {
    if ((stat.mode & 0o077) !== 0) {
      fail(`${key}_FILE has group/world permissions`);
    }
    // Host provisioning (scripts/preflight-secret-files.sh) requires
    // root:root for every service-owned secret file. The application enforces
    // the same owner only when the deployment opts in, because host-side CLI
    // tooling may legitimately run under the deploying account.
    if (process.env.CZ_SECRET_ENFORCE_ROOT_OWNER === '1' && stat.uid !== 0) {
      fail(`${key}_FILE is not owned by root`);
    }
  }
  return readDescriptorFromStart(fd, key);
}

function readFromPath(filePath, key, { enforceMode }) {
  let fd;
  try {
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
    try {
      fd = openSync(filePath, flags);
    } catch {
      fail(`${key}_FILE is not readable`);
    }
    return readFdValue(fd, key, { enforceMode });
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function openDirectoryAt(parentFd, name, key) {
  let fd;
  try {
    fd = openSync(
      `/proc/self/fd/${parentFd}/${name}`,
      constants.O_RDONLY |
        (constants.O_DIRECTORY ?? 0) |
        (constants.O_NOFOLLOW ?? 0),
    );
  } catch (error) {
    let isSymlink = error?.code === 'ELOOP';
    if (!isSymlink) {
      try {
        isSymlink = lstatSync(`/proc/self/fd/${parentFd}/${name}`).isSymbolicLink();
      } catch {
        /* diagnostic only; the open already failed closed */
      }
    }
    if (isSymlink) {
      fail(
        `${key}_FILE path must not contain symlinks ` +
          `(secret directory component is not accessible: ${name})`,
      );
    }
    fail(`secret directory component is not accessible: ${name}`);
  }
  const stat = fstatSync(fd);
  if (!stat.isDirectory()) {
    closeSync(fd);
    fail(`secret directory component is not a directory: ${name}`);
  }
  return fd;
}

function openFileAt(parentFd, name, key) {
  let fd;
  try {
    fd = openSync(
      `/proc/self/fd/${parentFd}/${name}`,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
  } catch (error) {
    if (error?.code === 'ELOOP') {
      fail(`${key}_FILE must not be a symlink`);
    }
    fail(`${key}_FILE is not readable`);
  }
  return fd;
}

/**
 * Validate a descriptor inherited from the trusted entrypoint without reading
 * it. The descriptor number is caller-supplied, so its identity is re-derived
 * from the kernel: fstat proves the type/mode/owner and /proc/self/fd proves the
 * resolved path is the expected basename inside COURTZON_SECRET_ROOT.
 *
 * Root binding (F7): the descriptor is only honoured when root ownership is
 * enforced and the kernel reports uid 0. An unprivileged caller cannot create a
 * root-owned file or open the root-only secret, so possession of a descriptor
 * that passes these checks is proof of a trusted root open. Turning the policy
 * flag off does not create a bypass: the descriptor is then rejected outright.
 *
 * Returns the validated descriptor number. Throws (fails closed) on any
 * mismatch; callers must not fall back to pathname reading.
 */
export function validateInheritedFd(rawFd, root, key, options = {}) {
  const expected = SECRET_FILENAMES[key];
  if (!expected) {
    fail(`No secret filename mapping exists for ${key}`);
  }
  if (process.platform !== 'linux') {
    fail(`${key}_FILE inherited descriptor is only supported on Linux`);
  }
  const enforceRootOwner =
    options.enforceRootOwner ?? process.env.CZ_SECRET_ENFORCE_ROOT_OWNER === '1';
  if (!enforceRootOwner) {
    fail(`${key}_FILE inherited descriptor requires CZ_SECRET_ENFORCE_ROOT_OWNER=1`);
  }
  const fd = Number(rawFd);
  if (!Number.isInteger(fd) || fd < 3 || fd > 65535) {
    fail(`${key}_FILE inherited descriptor is invalid`);
  }
  let stat;
  try {
    stat = fstatSync(fd);
  } catch {
    fail(`${key}_FILE inherited descriptor is not open`);
  }
  if (!stat.isFile()) {
    fail(`${key}_FILE inherited descriptor is not a regular file`);
  }
  let target;
  try {
    target = readlinkSync(`/proc/self/fd/${fd}`);
  } catch {
    fail(`${key}_FILE inherited descriptor path is unavailable`);
  }
  if (typeof target !== 'string' || !path.isAbsolute(target)) {
    fail(`${key}_FILE inherited descriptor path is not absolute`);
  }
  if (path.basename(target) !== expected) {
    fail(`${key}_FILE inherited descriptor must reference ${expected}`);
  }
  const rootPath = validateRootLexical(root);
  const relative = path.relative(rootPath, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail(`${key}_FILE inherited descriptor is outside COURTZON_SECRET_ROOT`);
  }
  if ((stat.mode & 0o077) !== 0) {
    fail(`${key}_FILE has group/world permissions`);
  }
  if (stat.uid !== 0) {
    fail(`${key}_FILE inherited descriptor is not owned by root`);
  }
  return fd;
}

/**
 * Validate and read an inherited descriptor. Uses a positional read, so the
 * descriptor's shared offset is never consumed and repeated resolutions (or a
 * child process) read the same bytes.
 */
export function readInheritedFd(rawFd, root, key, options = {}) {
  const fd = validateInheritedFd(rawFd, root, key, options);
  return readDescriptorFromStart(fd, key);
}

/**
 * Linux race-resistant traversal. Root and every parent component are pinned
 * by directory descriptors. Final file is opened O_NOFOLLOW and read from the
 * same descriptor.
 */
function readPinned(root, filePath, key) {
  const expected = SECRET_FILENAMES[key];
  if (!expected) fail(`No secret filename mapping exists for ${key}`);
  if (typeof root !== 'string' || !path.isAbsolute(root)) {
    fail('COURTZON_SECRET_ROOT must be an absolute path');
  }
  if (root.split(/[\\/]/).includes('..')) {
    fail('COURTZON_SECRET_ROOT must not contain ..');
  }
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
    fail(`${key}_FILE must be an absolute path`);
  }
  if (filePath.split(/[\\/]/).includes('..')) {
    fail(`${key}_FILE must not contain ..`);
  }
  if (path.basename(filePath) !== expected) {
    fail(`${key}_FILE must be named ${expected}`);
  }

  const rootPath = path.resolve(root);
  // Path-based diagnostic only: the authoritative protection is that the
  // traversal below opens every component with O_NOFOLLOW from a pinned parent.
  // A symlinked root therefore fails closed either here or at the first open.
  let rootStat;
  try {
    rootStat = lstatSync(rootPath);
  } catch {
    fail('COURTZON_SECRET_ROOT is missing');
  }
  if (rootStat.isSymbolicLink()) {
    fail('COURTZON_SECRET_ROOT must not be a symlink');
  }
  if (!rootStat.isDirectory()) {
    fail('COURTZON_SECRET_ROOT is not a directory');
  }
  const relative = path.relative(rootPath, filePath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    fail(`${key}_FILE must be inside COURTZON_SECRET_ROOT`);
  }

  let rootFd;
  let fileFd;
  let currentFd;
  try {
    const rootParts = rootPath.split(path.sep).filter(Boolean);
    rootFd = openSync(
      path.parse(rootPath).root || path.sep,
      constants.O_RDONLY |
        (constants.O_DIRECTORY ?? 0) |
        (constants.O_NOFOLLOW ?? 0),
    );
    currentFd = rootFd;
    for (const componentName of rootParts) {
      const nextFd = openDirectoryAt(currentFd, componentName, key);
      if (currentFd !== rootFd) closeSync(currentFd);
      currentFd = nextFd;
    }

    const parts = relative.split(path.sep).filter(Boolean);
    for (let index = 0; index < parts.length - 1; index += 1) {
      const nextFd = openDirectoryAt(currentFd, parts[index], key);
      if (currentFd !== rootFd) closeSync(currentFd);
      currentFd = nextFd;
    }

    const fileName = parts[parts.length - 1];
    fileFd = openFileAt(currentFd, fileName, key);
    return readFdValue(fileFd, key, { enforceMode: true });
  } finally {
    if (fileFd !== undefined) closeSync(fileFd);
    if (currentFd !== undefined && currentFd !== rootFd) closeSync(currentFd);
    if (rootFd !== undefined) closeSync(rootFd);
  }
}

export function readSecretFile(filePath, key, { enforceMode = false, root } = {}) {
  if (!enforceMode) {
    return readFromPath(filePath, key, { enforceMode: false });
  }
  if (process.platform === 'linux') {
    return readPinned(root, filePath, key);
  }
  // Documented fallback: no /proc/self/fd or reliable O_NOFOLLOW on Windows.
  return readFromPath(validateCandidate(canonicalRoot(root), filePath, key), key, {
    enforceMode: true,
  });
}

/**
 * True when a configured file path is missing or effectively inaccessible.
 * Mirrors the shell loader's local-mode `[ -f ... ]` fallback: a missing
 * optional file may fall back to the direct value, while an existing but
 * invalid file (symlink, wrong content, wrong permissions) still fails.
 */
function pathUnavailable(filePath) {
  try {
    lstatSync(filePath);
    return false;
  } catch (error) {
    return ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error?.code);
  }
}

/**
 * Resolve one secret from its explicit file when configured. In required mode
 * a required key without a file fails. Direct values are local-only and only
 * when no file is configured. A configured file always wins.
 */
export function resolveSecret(env, key, { required = true } = {}) {
  const fileKey = `${key}_FILE`;
  const inheritedFdKey = `CZ_SECRET_FD_${key}`;
  const filePath = env[fileKey];
  const inheritedFd = env[inheritedFdKey];
  const requiredMode = env.CZ_REQUIRE_FILE_SECRETS === '1';

  if (requiredMode) {
    if (!env.COURTZON_SECRET_ROOT) {
      fail('COURTZON_SECRET_ROOT is required when CZ_REQUIRE_FILE_SECRETS=1');
    }
    // Prefer the descriptor proven by the trusted entrypoint. It is validated
    // against the kernel, never against the environment value itself.
    if (typeof inheritedFd === 'string' && inheritedFd.trim() !== '') {
      return readInheritedFd(inheritedFd, env.COURTZON_SECRET_ROOT, key);
    }
    if (typeof filePath === 'string' && filePath.trim() !== '') {
      return readSecretFile(filePath, key, {
        enforceMode: true,
        root: env.COURTZON_SECRET_ROOT,
      });
    }
    if (required) {
      fail(`${fileKey} is required when CZ_REQUIRE_FILE_SECRETS=1`);
    }
    return undefined;
  }

  if (typeof filePath === 'string' && filePath.trim() !== '') {
    // CZ-035-B (F-A2): local-mode compatibility. The shell loader keeps the
    // direct value when an optional file is missing; mirror that here without
    // weakening required mode. An existing-but-invalid file still fails.
    if (pathUnavailable(filePath)) {
      const direct = env[key];
      if (typeof direct === 'string' && direct !== '') {
        return direct;
      }
    }
    return readSecretFile(filePath, key, { enforceMode: false });
  }
  const direct = env[key];
  return typeof direct === 'string' && direct !== '' ? direct : undefined;
}
