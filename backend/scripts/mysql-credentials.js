/**
 * CZ-035-B — shared MySQL/MariaDB client credential handling.
 *
 * The `mysql` and `mariadb-dump` clients are third-party processes. They must
 * never receive database credentials through their environment (`MYSQL_PWD`
 * is visible through /proc/<pid>/environ) or their command line (visible
 * through /proc/<pid>/cmdline). Authentication is handed over through a
 * protected temporary option file:
 *
 *   - a fresh directory created atomically with mode 0700 (mkdtemp),
 *   - a `client.cnf` written with O_EXCL and mode 0600,
 *   - passed as the FIRST argument: `--defaults-extra-file=<path>`,
 *   - removed by the caller's cleanup() after the client exits.
 *
 * Option-file support is documented by both Oracle MySQL and MariaDB clients
 * and was verified locally against MariaDB 10.4.32 (`--print-defaults` parses
 * `[client] password`). The password is never logged.
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The client needs almost nothing from the parent environment. Building an
// explicit allowlist prevents DB_PASSWORD, BACKUP_ENCRYPTION_KEY,
// CZ_SECRET_FD_* and any other managed secret from leaking into a third-party
// child process.
const MYSQL_CHILD_ENV_PASSTHROUGH = Object.freeze([
  // Executable discovery (Unix + Windows).
  'PATH',
  'PATHEXT',
  'SystemRoot',
  'windir',
  'ComSpec',
  // Temporary directories some client builds use.
  'TEMP',
  'TMP',
  'TMPDIR',
  // Locale (message formatting only).
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  // Home / client configuration directory.
  'HOME',
  'USERPROFILE',
  'MYSQL_HOME',
  // Shared-library discovery for custom client installs.
  'LD_LIBRARY_PATH',
  'DYLD_LIBRARY_PATH',
]);

/**
 * Build the environment for a MySQL/MariaDB child process. Only the listed
 * non-secret variables are forwarded; the password is never placed in the
 * environment.
 */
export function buildMysqlChildEnv() {
  const env = {};
  for (const key of MYSQL_CHILD_ENV_PASSTHROUGH) {
    const value = process.env[key];
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  return env;
}

/**
 * Escape a value for a MySQL/MariaDB option file. Values are written inside
 * double quotes; the option parser interprets the documented escape sequences
 * (\\\\, \\", \\b, \\t, \\n, \\r).
 */
function escapeMysqlOptionValue(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\x08/g, '\\b')
    .replace(/\t/g, '\\t')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

/**
 * Create a protected temporary option file containing only the `[client]`
 * password. The directory is created atomically with mode 0700 and the file
 * with mode 0600; the caller must invoke cleanup() after the client exits.
 *
 * Failure strategy: if the file cannot be created with the required
 * permissions, throw (fail closed) instead of falling back to an environment
 * variable. If the process is killed with SIGKILL, cleanup cannot run; the
 * artifact stays inside the 0700 directory and is removed by the OS temp
 * cleaner or container teardown. No secret is ever logged.
 */
export function createMysqlOptionFile(password) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-mysql-cred-'));
  const file = join(dir, 'client.cnf');
  try {
    chmodSync(dir, 0o700);
    const content = `[client]\npassword="${escapeMysqlOptionValue(password ?? '')}"\n`;
    writeFileSync(file, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    chmodSync(file, 0o600);
  } catch (error) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
    throw new Error(
      `Could not create a protected MySQL credential file: ${error?.message ?? String(error)}`,
    );
  }
  let cleaned = false;
  return {
    path: file,
    cleanup() {
      if (cleaned) return;
      cleaned = true;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* best effort; the directory is 0700 and the file is 0600 */
      }
    },
  };
}
