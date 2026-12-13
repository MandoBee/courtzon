import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildMysqlChildEnv, createMysqlOptionFile } from '../../backend/scripts/mysql-credentials.js';

// CZ-035-B (F-M3): the mariadb-dump child must not receive credentials through
// its environment or argv. These tests inspect the shared helper and, on POSIX,
// run the real backup.js against a dummy `mariadb-dump` shim. No database is
// contacted and no real backup is produced.
const ROOT = resolve('.');
const BACKUP_JS = join(ROOT, 'backend', 'scripts', 'backup.js');
const skipPosix =
  process.platform === 'win32'
    ? 'requires a native POSIX shell for the dummy mariadb-dump shim'
    : false;

const MANAGED_KEYS = [
  'DB_PASSWORD',
  'BACKUP_ENCRYPTION_KEY',
  'MYSQL_ROOT_PASSWORD',
  'SESSION_SECRET',
  'CZ_REQUIRE_FILE_SECRETS',
  'COURTZON_SECRET_ROOT',
  'CZ_SECRET_ENFORCE_ROOT_OWNER',
  'CZ_SECRET_FD_DB_PASSWORD',
  'CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY',
  'MYSQL_PWD',
];

function withEnv(values, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('backup child env excludes every managed secret and MYSQL_PWD', () => {
  withEnv(
    {
      DB_PASSWORD: 'dummy-db-password',
      BACKUP_ENCRYPTION_KEY: 'dummy-encryption-key',
      MYSQL_ROOT_PASSWORD: 'dummy-root-password',
      SESSION_SECRET: 'dummy-session-secret',
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: '/run/secrets',
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      CZ_SECRET_FD_DB_PASSWORD: '3',
      CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY: '4',
      MYSQL_PWD: 'dummy-old-pwd',
      PATH: 'C:/custom-bin',
    },
    () => {
      const env = buildMysqlChildEnv();
      assert.equal(env.PATH, 'C:/custom-bin');
      for (const key of MANAGED_KEYS) {
        assert.equal(env[key], undefined, `${key} must not be forwarded`);
      }
      assert.equal(Object.keys(env).some((key) => key.startsWith('CZ_SECRET_FD_')), false);
    },
  );
});

test('createMysqlOptionFile writes a protected [client] file and removes it', () => {
  const credentials = createMysqlOptionFile('dummy-backup-password');
  try {
    assert.equal(existsSync(credentials.path), true);
    const content = readFileSync(credentials.path, 'utf8');
    assert.match(content, /^\[client\]/);
    assert.match(content, /password="dummy-backup-password"/);
    if (process.platform !== 'win32') {
      assert.equal(statSync(credentials.path).mode & 0o777, 0o600);
      assert.equal(statSync(dirname(credentials.path)).mode & 0o777, 0o700);
    }
  } finally {
    credentials.cleanup();
  }
  assert.equal(existsSync(credentials.path), false);
  assert.equal(existsSync(dirname(credentials.path)), false);
});

test('backup.js uses the approved option-file mechanism and never MYSQL_PWD', () => {
  const text = readFileSync(BACKUP_JS, 'utf8');
  assert.match(text, /from '\.\/mysql-credentials\.js'/);
  assert.match(text, /buildMysqlChildEnv/);
  assert.match(text, /createMysqlOptionFile/);
  assert.match(text, /execFileSync\('mariadb-dump', args/);
  assert.doesNotMatch(text, /MYSQL_PWD\s*:/);
  assert.doesNotMatch(text, /shell:\s*true/);
  assert.doesNotMatch(text, /\.\.\.process\.env/);
  assert.match(text, /--defaults-extra-file=\$\{credentials\.path\}/);
  assert.match(text, /finally \{\s*credentials\?\.cleanup\(\);\s*\}/s);
});

function writeShim(dir, { observe, exitCode }) {
  const shim = join(dir, 'mariadb-dump');
  const quotedObserve = observe.replace(/'/g, `'\\''`);
  const script = `#!/bin/sh
OBSERVE='${quotedObserve}'
{
  printf 'ARG0=%s\\n' "$1"
  printf 'ARGV=%s\\n' "$*"
  printf 'ENV_MYSQL_PWD=%s\\n' "\${MYSQL_PWD-<absent>}"
  printf 'ENV_DB_PASSWORD=%s\\n' "\${DB_PASSWORD-<absent>}"
  printf 'ENV_BACKUP_ENCRYPTION_KEY=%s\\n' "\${BACKUP_ENCRYPTION_KEY-<absent>}"
  printf 'ENV_SECRET_FDS=%s\\n' "$(env | grep '^CZ_SECRET_FD_' || true)"
  for a in "$@"; do
    case "$a" in
      --defaults-extra-file=*)
        f=\${a#--defaults-extra-file=}
        printf 'OPTION_FILE=%s\\n' "$f"
        printf 'OPTION_CONTENT_START\\n'
        cat "$f"
        printf 'OPTION_CONTENT_END\\n'
        ;;
    esac
  done
} > "$OBSERVE"
printf 'CREATE TABLE t (id INT);\\n'
exit ${exitCode}
`;
  writeFileSync(shim, script);
  chmodSync(shim, 0o755);
  return shim;
}

function runBackup({ dir, bin, backupDir, extraEnv = {} }) {
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CZ_REQUIRE_FILE_SECRETS: '0',
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_USER: 'tester',
    DB_NAME: 'courtzon_test',
    DB_PASSWORD: 'dummy-backup-password',
    BACKUP_DIR: backupDir,
    BACKUP_ENCRYPTION_KEY: 'dummy-backup-key',
    CZ_SECRET_FD_DB_PASSWORD: '9',
    CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY: '10',
    ...extraEnv,
  };
  delete env.DB_PASSWORD_FILE;
  delete env.BACKUP_ENCRYPTION_KEY_FILE;
  return spawnSync(process.execPath, [BACKUP_JS], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
}

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'cz-backup-cred-'));
  const bin = join(dir, 'bin');
  const backupDir = join(dir, 'backups');
  mkdirSync(bin);
  mkdirSync(backupDir);
  return { dir, bin, backupDir };
}

test('POSIX: backup.js reaches mariadb-dump through a protected option file', { skip: skipPosix }, () => {
  const { dir, bin, backupDir } = makeWorkspace();
  const observe = join(dir, 'observe.txt');
  writeShim(bin, { observe, exitCode: 0 });
  try {
    const result = runBackup({ dir, bin, backupDir });
    assert.equal(result.status, 0, result.stderr);
    const observed = readFileSync(observe, 'utf8');
    assert.match(observed, /^ARG0=--defaults-extra-file=/m);
    const argvLine = observed.match(/^ARGV=(.*)$/m)?.[1] ?? '';
    assert.equal(argvLine.includes('dummy-backup-password'), false);
    assert.equal(argvLine.includes('--password'), false);
    assert.match(observed, /^ENV_MYSQL_PWD=<absent>$/m);
    assert.match(observed, /^ENV_DB_PASSWORD=<absent>$/m);
    assert.match(observed, /^ENV_BACKUP_ENCRYPTION_KEY=<absent>$/m);
    assert.match(observed, /^ENV_SECRET_FDS=$/m);
    assert.match(observed, /OPTION_CONTENT_START\n\[client\]\npassword="dummy-backup-password"\nOPTION_CONTENT_END/);
    const optionPath = observed.match(/^OPTION_FILE=(.+)$/m)?.[1];
    assert.ok(optionPath, 'option file path was not observed');
    assert.equal(existsSync(optionPath), false);

    const files = readdirSync(backupDir).filter((name) => name.endsWith('.sql.gz'));
    assert.equal(files.length, 1);
    const dump = gunzipSync(readFileSync(join(backupDir, files[0]))).toString('utf8');
    assert.match(dump, /CREATE TABLE t \(id INT\);/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POSIX: backup.js cleans up the option file after a dump failure', { skip: skipPosix }, () => {
  const { dir, bin, backupDir } = makeWorkspace();
  const observe = join(dir, 'observe.txt');
  writeShim(bin, { observe, exitCode: 1 });
  try {
    const result = runBackup({ dir, bin, backupDir });
    assert.notEqual(result.status, 0);
    const observed = readFileSync(observe, 'utf8');
    const optionPath = observed.match(/^OPTION_FILE=(.+)$/m)?.[1];
    assert.ok(optionPath, 'option file path was not observed');
    assert.equal(existsSync(optionPath), false);
    assert.equal(readdirSync(backupDir).filter((name) => name.endsWith('.sql.gz')).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POSIX: credential creation failure prevents the dump child from starting', { skip: skipPosix }, () => {
  const { dir, bin, backupDir } = makeWorkspace();
  const observe = join(dir, 'observe.txt');
  writeShim(bin, { observe, exitCode: 0 });
  try {
    const missingTmp = join(dir, 'does-not-exist');
    const result = runBackup({
      dir,
      bin,
      backupDir,
      extraEnv: { TMPDIR: missingTmp, TMP: missingTmp, TEMP: missingTmp },
    });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(observe), false, 'the dump child must not start');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the TypeScript backup service never spreads process.env into mysqldump', () => {
  const text = readFileSync(
    join(ROOT, 'backend/src/infrastructure/backup/backup.service.ts'),
    'utf8',
  );

  assert.match(text, /from '\.\/dump-credentials\.js'/);
  assert.match(text, /buildDumpChildEnv\(\)/);
  assert.match(text, /createDumpOptionFile\(db\.password\)/);
  assert.match(text, /--defaults-extra-file/);
  assert.match(text, /credentialsSafeToRemove/);
  assert.match(text, /backup\.credential_cleanup_failed/);
  assert.match(text, /credentialDirectory: credentials\.directory/);
  assert.doesNotMatch(text, /\.\.\.process\.env/);
  assert.doesNotMatch(text, /MYSQL_PWD\s*:/);
});

test('the credential helper confirms absence with lstat, not existsSync', () => {
  const text = readFileSync(
    join(ROOT, 'backend/src/infrastructure/backup/dump-credentials.ts'),
    'utf8',
  );

  assert.match(text, /lstatSync\(/);
  assert.match(text, /code === 'ENOENT'/);
  assert.match(text, /SAFE_FS_ERROR_CODES/);
  assert.match(text, /SAFE_ERROR_NAMES/);
  assert.match(text, /confirmedRemoved/);
  assert.doesNotMatch(text, /existsSync\(dir\)/);
  assert.doesNotMatch(text, /error\.message/);
});
