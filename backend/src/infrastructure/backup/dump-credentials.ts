/**
 * CZ-035-B (G4-03): credential isolation for the third-party mysqldump process.
 *
 * The backend process environment contains SESSION_SECRET, DB_PASSWORD,
 * REDIS_PASSWORD, Paymob secrets, the backup encryption key and other managed
 * values that mysqldump has no use for. The child therefore receives an
 * explicit allowlist of non-secret variables only, and authentication is
 * handed over through a protected 0600 option file instead of MYSQL_PWD.
 *
 * Cleanup contract: a credential directory is considered removed ONLY after its
 * absence is confirmed with lstatSync(). ENOENT is confirmed absence; any other
 * error (EACCES, EPERM, EBUSY, ...) is UNCONFIRMED. A failed deletion is
 * reported with filtered metadata, never swallowed, and may be retried safely.
 * No file content is ever read, logged or returned.
 *
 * This mirrors backend/scripts/mysql-credentials.js. That module cannot be
 * imported from the compiled service: it lives outside the TypeScript rootDir
 * ("src"), is not emitted into dist/, and resolving it from dist would depend
 * on the container layout. The two allowlists are kept compatible by a test.
 */
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const DUMP_CHILD_ENV_PASSTHROUGH = Object.freeze([
  // Executable discovery (Unix + Windows).
  'PATH',
  'PATHEXT',
  'SystemRoot',
  'windir',
  'ComSpec',
  // Temporary directories used by the client.
  'TEMP',
  'TMP',
  'TMPDIR',
  // Locale (message formatting only) and timezone.
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TZ',
  // Home / client configuration directory.
  'HOME',
  'USERPROFILE',
  'MYSQL_HOME',
  // Shared-library discovery for custom client installs.
  'LD_LIBRARY_PATH',
  'DYLD_LIBRARY_PATH',
  // CA configuration for clients that consult OpenSSL defaults. The explicit
  // --ssl-ca argument is still used when DB_TLS_MODE=verify-ca.
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
] as const);

/**
 * Build the mysqldump child environment.
 *
 * Only the listed, non-secret variables are forwarded. The database password
 * is never part of the environment under any name.
 */
export function buildDumpChildEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of DUMP_CHILD_ENV_PASSTHROUGH) {
    const value = source[key];
    if (typeof value === 'string' && value.length > 0) {
      env[key] = value;
    }
  }
  return env;
}

/** Escape a value for a MySQL/MariaDB option file (documented escapes only). */
function escapeMysqlOptionValue(value: string): string {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\x08/g, '\\b')
    .replace(/\t/g, '\\t')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

/*
 * Strict metadata filtering. Filesystem error messages are never propagated:
 * they can contain paths or platform detail. Error names are restricted to a
 * fixed allowlist and unknown codes collapse to "UNKNOWN".
 */
const SAFE_FS_ERROR_CODES = new Set([
  'EACCES',
  'EPERM',
  'EBUSY',
  'EEXIST',
  'ENOENT',
  'ENOTDIR',
  'EISDIR',
  'EINVAL',
  'EMFILE',
  'ENFILE',
  'ENOSPC',
  'EROFS',
  'EIO',
  'ENOMEM',
  'ELOOP',
  'ENAMETOOLONG',
  'ETXTBSY',
  'EXDEV',
  'ENOTEMPTY',
]);

const SAFE_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'AbortError',
  'SystemError',
  'AggregateError',
]);

function safeErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const raw = (error as NodeJS.ErrnoException).code;
  if (typeof raw !== 'string') return undefined;
  return SAFE_FS_ERROR_CODES.has(raw) ? raw : 'UNKNOWN';
}

function safeErrorName(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return SAFE_ERROR_NAMES.has(error.name) ? error.name : 'Error';
}

interface DirectoryPresence {
  absent: boolean;
  errorCode?: string;
  errorName?: string;
}

/**
 * Confirm absence with lstatSync().
 *
 * Only ENOENT proves absence. existsSync() is not used here because it returns
 * false for permission errors as well, which would falsely confirm deletion of
 * a directory that still exists.
 */
function confirmDirectoryAbsence(dir: string): DirectoryPresence {
  try {
    lstatSync(dir);
    return { absent: false };
  } catch (error) {
    const code = safeErrorCode(error);
    if (code === 'ENOENT') {
      return { absent: true };
    }
    return { absent: false, errorCode: code, errorName: safeErrorName(error) };
  }
}

/**
 * Result of one cleanup attempt.
 *
 * `ok` is true only when the directory is CONFIRMED absent. `errorCode` and
 * `errorName` are filtered metadata; raw error messages are never returned.
 */
export interface DumpCredentialCleanupResult {
  ok: boolean;
  directoryAbsent: boolean;
  errorCode?: string;
  errorName?: string;
}

function removeDirectoryAndConfirm(dir: string): DumpCredentialCleanupResult {
  let errorCode: string | undefined;
  let errorName: string | undefined;

  try {
    rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    errorCode = safeErrorCode(error);
    errorName = safeErrorName(error);
  }

  const presence = confirmDirectoryAbsence(dir);
  if (presence.absent) {
    return { ok: true, directoryAbsent: true };
  }

  return {
    ok: false,
    directoryAbsent: false,
    errorCode: presence.errorCode ?? errorCode,
    errorName: presence.errorName ?? errorName,
  };
}

export interface DumpCredentialFile {
  /** Absolute path to the 0600 option file. The path itself is not a secret. */
  readonly path: string;
  /** The 0700 directory that owns the option file. Safe to log; contents are not. */
  readonly directory: string;
  /**
   * Attempt to remove the directory. Safe to call repeatedly:
   * - success is reported only after lstatSync() confirms ENOENT;
   * - a failed attempt can be retried (the confirmed latch is not set);
   * - no file content is ever read or logged.
   */
  cleanup(): DumpCredentialCleanupResult;
}

/**
 * Create a protected [client] option file for one mysqldump invocation.
 *
 * - the directory is created atomically with mode 0700 (mkdtemp),
 * - client.cnf is written with O_EXCL and mode 0600,
 * - the caller must call cleanup() ONLY after the child is confirmed closed.
 *
 * On any creation failure the same confirmed-deletion rules apply. If the
 * directory cannot be confirmed removed, the thrown error names only the
 * directory and filtered metadata. There is no fallback to MYSQL_PWD.
 */
export function createDumpOptionFile(password: string): DumpCredentialFile {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('createDumpOptionFile requires a non-empty database password');
  }

  let dir: string;
  try {
    dir = mkdtempSync(join(tmpdir(), 'cz-backup-cred-'));
  } catch (error) {
    throw new Error(
      `Could not create the protected mysqldump credential directory (reason: ${
        safeErrorCode(error) ?? safeErrorName(error) ?? 'unknown'
      })`,
    );
  }

  const file = join(dir, 'client.cnf');

  try {
    chmodSync(dir, 0o700);
    writeFileSync(
      file,
      `[client]\npassword="${escapeMysqlOptionValue(password)}"\n`,
      { encoding: 'utf8', mode: 0o600, flag: 'wx' },
    );
    chmodSync(file, 0o600);
  } catch (error) {
    const cleanup = removeDirectoryAndConfirm(dir);
    const directoryNote = cleanup.ok ? '' : ` (directory retained: ${dir})`;
    const reason =
      cleanup.errorCode ??
      cleanup.errorName ??
      safeErrorCode(error) ??
      safeErrorName(error) ??
      'unknown';

    // Never include the raw error message: it is not filtered and may carry
    // paths or platform-specific detail. The password is never part of this
    // message.
    throw new Error(
      `Could not create the protected mysqldump credential file${directoryNote} (reason: ${reason})`,
    );
  }

  let confirmedRemoved = false;

  return {
    path: file,
    directory: dir,
    cleanup(): DumpCredentialCleanupResult {
      if (confirmedRemoved) {
        return { ok: true, directoryAbsent: true };
      }

      const result = removeDirectoryAndConfirm(dir);
      if (result.ok) {
        confirmedRemoved = true;
      }
      return result;
    },
  };
}

/** Metadata-only view of a preserved credential directory. No contents. */
export interface CredentialDirectoryInfo {
  directory: string;
  modifiedAt: string;
  ageMs: number;
  mode: string | null;
  ownerUid: number | null;
}

/**
 * Read-only discovery of stale credential directories.
 *
 * This function NEVER deletes anything and NEVER reads file contents. It only
 * lists direct children of `baseDir` whose name starts with
 * "cz-backup-cred-", excludes symlinks and non-directories, and returns
 * metadata an operator can use before deciding to remove a directory manually.
 *
 * Age is reported for information only. There is deliberately no age-based
 * deletion rule: age does not prove that no mysqldump process still needs the
 * option file.
 */
export function listCredentialDirectories(
  baseDir: string = tmpdir(),
  now: number = Date.now(),
): CredentialDirectoryInfo[] {
  const prefix = 'cz-backup-cred-';
  const found: CredentialDirectoryInfo[] = [];
  let names: string[];

  try {
    names = readdirSync(baseDir);
  } catch {
    return found;
  }

  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const directory = join(baseDir, name);
    try {
      const stats = lstatSync(directory);
      if (stats.isSymbolicLink() || !stats.isDirectory()) continue;
      found.push({
        directory,
        modifiedAt: new Date(stats.mtimeMs).toISOString(),
        ageMs: Math.max(0, now - stats.mtimeMs),
        mode: (stats.mode & 0o777).toString(8).padStart(3, '0'),
        ownerUid: typeof process.getuid === 'function' ? stats.uid : null,
      });
    } catch {
      /* inaccessible entry: skip it rather than reading or deleting anything */
    }
  }

  return found.sort((a, b) => a.directory.localeCompare(b.directory));
}
