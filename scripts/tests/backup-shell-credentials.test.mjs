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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// CZ-035-B (F-M4): the shell backup scripts must hand credentials to
// mysqldump through a protected option file, never MYSQL_PWD or argv, and the
// dump child must not inherit other managed secrets. POSIX integration uses a
// dummy `mysqldump` shim; no database is contacted and no real backup is made.
const ROOT = resolve('.');
const CLI = join(ROOT, 'backend', 'scripts', 'mysql-option-file-cli.js');
const SKIP_POSIX =
  process.platform === 'win32'
    ? 'requires a native POSIX shell for the dummy mysqldump shim'
    : false;

test('credential CLI reads the password from stdin and prints only the path', () => {
  const password = 'dummy"p\\a@ss';
  const result = spawnSync(process.execPath, [CLI], {
    input: password,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  const optionPath = result.stdout;
  assert.notEqual(optionPath, '');
  assert.equal(result.stdout.includes(password), false);
  assert.equal(result.stderr.includes(password), false);
  try {
    const content = readFileSync(optionPath, 'utf8');
    assert.equal(content, '[client]\npassword="dummy\\"p\\\\a@ss"\n');
  } finally {
    rmSync(dirname(optionPath), { recursive: true, force: true });
  }
});

test('all three shell backup scripts use the approved credential mechanism', () => {
  for (const rel of ['backend/scripts/backup.sh', 'scripts/backup.sh', 'scripts/backup-cron.sh']) {
    const text = readFileSync(rel, 'utf8');
    assert.match(text, /mysql-credentials\.sh/);
    assert.match(
      text,
      /CZ_MYSQL_CLI="\$\(dirname "\$MYSQL_CRED_LIB"\)\/mysql-option-file-cli\.js"/,
    );
    assert.match(text, /cz_mysql_credentials_init_from_var/);
    assert.match(text, /cz_mysql_credentials_cleanup/);
    assert.match(text, /cz_mysql_credentials_unset_source/);
    assert.match(text, /cz_mysql_client mysqldump --defaults-extra-file="\$CZ_MYSQL_OPTION_FILE"/);
    assert.doesNotMatch(text, /MYSQL_PWD=/);
  }
  assert.match(readFileSync('scripts/backup-cron.sh', 'utf8'), /COURTZON_DIR="\$\{COURTZON_DIR:-\/opt\/courtzon\}"/);
});

function writeShim(bin, observe, exitCode) {
  const shim = join(bin, 'mysqldump');
  const quoted = observe.replace(/'/g, `'\\''`);
  const script = `#!/bin/sh
OBSERVE='${quoted}'
{
  printf 'ARG0=%s\\n' "$1"
  printf 'ARGV=%s\\n' "$*"
  printf 'ENV_MYSQL_PWD=%s\\n' "\${MYSQL_PWD-<absent>}"
  printf 'ENV_DB_PASSWORD=%s\\n' "\${DB_PASSWORD-<absent>}"
  printf 'ENV_DB_BACKUP_PASSWORD=%s\\n' "\${DB_BACKUP_PASSWORD-<absent>}"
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
}

function makeWorkspace(password = 'dummy-backup-password') {
  const dir = mkdtempSync(join(tmpdir(), 'cz-backup-shell-'));
  const bin = join(dir, 'bin');
  const backupDir = join(dir, 'backups');
  const root = join(dir, 'secrets');
  mkdirSync(bin);
  mkdirSync(backupDir);
  mkdirSync(join(root, 'backend'), { recursive: true });
  for (const name of ['db_password', 'db_backup_password']) {
    const file = join(root, 'backend', name);
    writeFileSync(file, `${password}\n`);
    chmodSync(file, 0o400);
  }
  const observe = join(dir, 'observe.txt');
  return { dir, bin, backupDir, root, observe };
}

function baseEnv({ bin, root, backupDir, extra = {} }) {
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CZ_REQUIRE_FILE_SECRETS: '1',
    COURTZON_SECRET_ROOT: root,
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_USER: 'tester',
    DB_NAME: 'courtzon_test',
    DB_BACKUP_USER: 'tester',
    BACKUP_ENCRYPTION_KEY: 'dummy-encryption-key',
    CZ_SECRET_FD_DB_PASSWORD: '3',
    CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY: '4',
    BACKUP_DIR: backupDir,
    ...extra,
  };
  for (const key of [
    'DB_PASSWORD',
    'DB_BACKUP_PASSWORD',
    'DB_PASSWORD_FILE',
    'DB_BACKUP_PASSWORD_FILE',
    'MYSQL_PWD',
  ]) {
    if (!(key in extra)) delete env[key];
  }
  return env;
}

function assertObserved(observed, password) {
  assert.match(observed, /^ARG0=--defaults-extra-file=/m);
  const argv = observed.match(/^ARGV=(.*)$/m)?.[1] ?? '';
  assert.equal(argv.includes(password), false);
  assert.equal(argv.includes('--password'), false);
  assert.match(observed, /^ENV_MYSQL_PWD=<absent>$/m);
  assert.match(observed, /^ENV_DB_PASSWORD=<absent>$/m);
  assert.match(observed, /^ENV_DB_BACKUP_PASSWORD=<absent>$/m);
  assert.match(observed, /^ENV_BACKUP_ENCRYPTION_KEY=<absent>$/m);
  assert.match(observed, /^ENV_SECRET_FDS=$/m);
  assert.match(observed, /OPTION_CONTENT_START\n\[client\]\npassword="[^"]*"\nOPTION_CONTENT_END/);
}

test('POSIX: backend/scripts/backup.sh uses the option file and cleans up', { skip: SKIP_POSIX }, () => {
  const password = 'dummy"p\\a@ss';
  const { dir, bin, backupDir, root, observe } = makeWorkspace(password);
  writeShim(bin, observe, 0);
  try {
    const result = spawnSync('sh', [join(ROOT, 'backend', 'scripts', 'backup.sh'), backupDir], {
      cwd: ROOT,
      env: baseEnv({ bin, root, backupDir }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    const observed = readFileSync(observe, 'utf8');
    assertObserved(observed, password);
    assert.match(observed, /password="dummy\\"p\\\\a@ss"/);
    const optionPath = observed.match(/^OPTION_FILE=(.+)$/m)?.[1];
    assert.ok(optionPath);
    assert.equal(existsSync(optionPath), false);
    assert.equal(readdirSync(backupDir).filter((name) => name.endsWith('.sql.gz')).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POSIX: scripts/backup.sh uses the option file and propagates failure', { skip: SKIP_POSIX }, () => {
  const { dir, bin, backupDir, root, observe } = makeWorkspace();
  writeShim(bin, observe, 1);
  try {
    const result = spawnSync('bash', [join(ROOT, 'scripts', 'backup.sh'), '--output', backupDir], {
      cwd: ROOT,
      env: baseEnv({ bin, root, backupDir }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(result.status, 0);
    const observed = readFileSync(observe, 'utf8');
    assertObserved(observed, 'dummy-backup-password');
    const optionPath = observed.match(/^OPTION_FILE=(.+)$/m)?.[1];
    assert.ok(optionPath);
    assert.equal(existsSync(optionPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POSIX: scripts/backup-cron.sh uses the option file and cleans up', { skip: SKIP_POSIX }, () => {
  const { dir, bin, backupDir, root, observe } = makeWorkspace();
  writeShim(bin, observe, 0);
  const cronDir = join(dir, 'courtzon');
  mkdirSync(cronDir, { recursive: true });
  symlinkSync(join(ROOT, 'backend', 'scripts'), join(cronDir, 'backend', 'scripts'), 'dir');
  mkdirSync(join(cronDir, 'backups'), { recursive: true });
  try {
    const result = spawnSync('bash', [join(ROOT, 'scripts', 'backup-cron.sh')], {
      cwd: ROOT,
      env: baseEnv({ bin, root, backupDir, extra: { COURTZON_DIR: cronDir } }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    const observed = readFileSync(observe, 'utf8');
    assertObserved(observed, 'dummy-backup-password');
    const optionPath = observed.match(/^OPTION_FILE=(.+)$/m)?.[1];
    assert.ok(optionPath);
    assert.equal(existsSync(optionPath), false);
    assert.equal(readdirSync(join(cronDir, 'backups')).filter((name) => name.endsWith('.sql.gz')).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POSIX: secure credential creation failure prevents mysqldump from starting', { skip: SKIP_POSIX }, () => {
  const { dir, bin, backupDir, root, observe } = makeWorkspace();
  writeShim(bin, observe, 0);
  try {
    const missingTmp = join(dir, 'missing-tmp');
    const result = spawnSync('sh', [join(ROOT, 'backend', 'scripts', 'backup.sh'), backupDir], {
      cwd: ROOT,
      env: baseEnv({ bin, root, backupDir, extra: { TMPDIR: missingTmp, TMP: missingTmp, TEMP: missingTmp } }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(observe), false, 'mysqldump must not start');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
