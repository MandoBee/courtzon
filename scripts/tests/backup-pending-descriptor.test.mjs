import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F-M4-4 / remediation 6.12B): a pending inherited secret descriptor
// must survive the isolation step that removes every managed secret, and it
// must still never be exported to a child process. The suite runs the real
// scripts against controlled shims; no database is contacted and no real backup
// is produced.
const ROOT = resolve('.');

function findShell() {
  if (process.platform !== 'win32') return 'sh';
  const candidates = [
    process.env.CZ_BASH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const SHELL = findShell();
const SKIP = SHELL ? false : 'no POSIX shell available in this environment';

const MANAGED = [
  'SESSION_SECRET',
  'DB_PASSWORD',
  'REDIS_PASSWORD',
  'PAYMOB_API_KEY',
  'PAYMOB_SECRET',
  'PAYMOB_HMAC_SECRET',
  'METRICS_TOKEN',
  'S3_SECRET_KEY',
  'BACKUP_ENCRYPTION_KEY',
  'DB_BACKUP_PASSWORD',
  'API_DOCS_TOKEN',
  'MAIL_PASS',
  'MYSQL_ROOT_PASSWORD',
  'MYSQL_PASSWORD',
  'GRAFANA_PASSWORD',
  'SUPER_ADMIN_PASSWORD',
  'JWT_SECRET',
  'SECRET_KEY',
  'MYSQL_PWD',
];

function toShellPath(value) {
  const posix = String(value).replace(/\\/g, '/');
  if (process.platform !== 'win32') return posix;
  const drive = /^([A-Za-z]):\/(.*)$/.exec(posix);
  return drive ? `/${drive[1].toLowerCase()}/${drive[2]}` : posix;
}
const sh = toShellPath;
const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

function baseEnv() {
  const env = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? '',
    SystemRoot: process.env.SystemRoot ?? '',
    windir: process.env.windir ?? '',
    TEMP: process.env.TEMP ?? '',
    TMP: process.env.TMP ?? '',
  };
  if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR;
  return env;
}

function writeShim(path, body) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

const COPIED_FILES = [
  'backend/scripts/mysql-credentials.sh',
  'backend/scripts/mysql-credentials.js',
  'backend/scripts/mysql-option-file-cli.js',
  'backend/scripts/load-file-secrets.sh',
  'backend/scripts/read-secret-value.js',
  'backend/scripts/secret-file.js',
  'backend/scripts/backup.sh',
  'scripts/backup.sh',
  'scripts/backup-cron.sh',
];

// Root of a temporary project mirror used by every integration test.
function makeWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'cz-m412b-'));
  const repo = join(root, 'repo');
  const bin = join(root, 'bin');
  const obs = join(root, 'obs');
  const tmp = join(root, 'tmp');
  const secrets = join(root, 'secrets');
  for (const dir of [
    join(repo, 'backend', 'scripts'),
    join(repo, 'scripts'),
    join(repo, 'backend', 'uploads'),
    join(repo, 'backups'),
    join(secrets, 'backend'),
    bin,
    obs,
    tmp,
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  for (const rel of COPIED_FILES) {
    copyFileSync(join(ROOT, rel), join(repo, rel));
  }
  return { root, repo, bin, obs, tmp, secrets };
}

// Records its own environment and stands in for the two Node entry points used
// by the credential paths (the secret reader and the option-file CLI).
// A descriptor value of 99 models an invalid descriptor, and any path-based read
// leaves a marker so a silent fallback is detectable.
function installNodeShim(ws) {
  const log = join(ws.obs, 'node.log');
  const pathReadMarker = join(ws.obs, 'path-read.txt');
  const optionDir = join(ws.tmp, 'cz-mysql-cred-shim');
  const stdinCopy = join(ws.obs, 'password.stdin');
  const optionFile = join(optionDir, 'client.cnf');
  writeShim(
    join(ws.bin, 'node'),
    `#!/bin/sh
{ printf 'TOOL=node\\n'; env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(log))}
case "$1" in
  *mysql-option-file-cli.js)
    /usr/bin/mkdir -p ${q(sh(optionDir))} 2>/dev/null || mkdir -p ${q(sh(optionDir))}
    cat > ${q(sh(optionFile))}
    cp ${q(sh(optionFile))} ${q(sh(stdinCopy))} 2>/dev/null || true
    printf '%s' ${q(sh(optionFile))}
    ;;
  *read-secret-value.js)
    if [ "$2" = "--fd" ]; then
      if [ "$3" = "99" ]; then exit 1; fi
      if ( : <&"$3" ) 2>/dev/null; then _cz_data=$(cat <&"$3"; printf x); else exit 1; fi
    else
      printf '%s\\n' "$2" >> ${q(sh(pathReadMarker))}
      _cz_data=$(cat "$2"; printf x)
    fi
    _cz_data=\${_cz_data%x}
    case "$_cz_data" in
      *"
") _cz_data=\${_cz_data%"
"} ;;
    esac
    printf '%s' "$_cz_data"
    # CZ-035-B (H-1 / 6.12H): the reader appends its own sentinel.
    printf x
    ;;
  *)
    exit 1
    ;;
esac
`,
  );
  return { pathReadMarker };
}

function installDumpShim(ws) {
  const log = join(ws.obs, 'mysqldump.log');
  const optionCopy = join(ws.obs, 'mysqldump-option.cnf');
  writeShim(
    join(ws.bin, 'mysqldump'),
    `#!/bin/sh
{ printf 'TOOL=mysqldump\\n'; env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(log))}
for a in "$@"; do
  case "$a" in
    --defaults-extra-file=*)
      f=\${a#--defaults-extra-file=}
      printf 'OPTION_PATH=%s\\n' "$f" >> ${q(sh(log))}
      cp "$f" ${q(sh(optionCopy))} 2>/dev/null || true
      ;;
  esac
done
if [ -f ${q(sh(join(ws.obs, 'fail')))} ]; then exit 1; fi
printf 'CREATE TABLE t (id INT);\\n'
`,
  );
}

function readLog(ws, name) {
  const file = join(ws.obs, `${name}.log`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function assertNoManagedSecrets(text, label) {
  for (const key of MANAGED) {
    assert.doesNotMatch(text, new RegExp(`^${key}=`, 'm'), `${label} inherited ${key}`);
  }
  assert.doesNotMatch(text, /^CZ_SECRET_FD_/m, `${label} inherited a descriptor variable`);
}

function assertNoOptionDirs(ws) {
  const leftovers = readdirSync(ws.tmp).filter((name) => name.startsWith('cz-mysql-cred-'));
  assert.deepEqual(leftovers, [], `temporary credential directories left behind: ${leftovers.join(', ')}`);
}

function scriptEnv(ws, extra) {
  return {
    ...baseEnv(),
    PATH: `${sh(ws.bin)}:${process.env.PATH ?? ''}`,
    // Required mode resolves env/node only from this trusted directory list.
    CZ_SECRET_TRUSTED_BIN: `${sh(ws.bin)}:/usr/bin:/bin`,
    // CZ-035-B (6.12J): paths prepared by the privileged parent before handoff.
    CZ_SECRET_TRUSTED_READY: '1',
    CZ_SECRET_ENV_BIN: '/usr/bin/env',
    CZ_SECRET_NODE_BIN: `${sh(ws.bin)}/node`,
    TMPDIR: sh(ws.tmp),
    TMP: sh(ws.tmp),
    TEMP: sh(ws.tmp),
    ...extra,
  };
}

// Runs a shell snippet with the workspace PATH (used for the library-level
// integration tests). The second positional argument is `$0`, so reader
// resolution is anchored to the project tree instead of the working directory.
function runSnippet(ws, script, env = {}) {
  return spawnSync(SHELL, ['-c', script, sh(join(ws.repo, 'backend/scripts/probe.sh'))], {
    cwd: ws.repo,
    env: scriptEnv(ws, env),
    encoding: 'utf8',
    timeout: 30000,
  });
}

// Runs a real backup script with an inherited descriptor opened by the shell
// itself (Node marks the descriptors it opens close-on-exec, the shell does not).
function runScriptWithFd(ws, scriptRel, args, env, fdFile, fdNumber = 3) {
  const command = [
    `exec ${fdNumber}< ${q(sh(fdFile))}`,
    `exec ${q(sh(join(ws.repo, scriptRel)))}${args.length ? ' ' + args.map((a) => q(sh(a))).join(' ') : ''}`,
  ].join('\n');
  return spawnSync(SHELL, ['-c', command], {
    cwd: ws.repo,
    env: scriptEnv(ws, env),
    encoding: 'utf8',
    timeout: 60000,
  });
}

function secretEnv(extra = {}) {
  return {
    DB_PASSWORD: 'caller-db-password',
    DB_BACKUP_PASSWORD: 'caller-backup-password',
    SESSION_SECRET: 'caller-session-secret',
    BACKUP_ENCRYPTION_KEY: 'caller-backup-key',
    MYSQL_PWD: 'caller-legacy-pwd',
    ...extra,
  };
}

// Required mode rejects any direct password value (that is the existing
// fail-closed contract), so the descriptor tests must not inject one.
function requiredModeSecrets(extra = {}) {
  const env = secretEnv();
  delete env.DB_PASSWORD;
  delete env.DB_BACKUP_PASSWORD;
  return { ...env, ...extra };
}

// ── Test A: backend workflow with a required inherited descriptor ────────────

test('A: required mode loads through the pending descriptor after isolation', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'db_password.fd');
  writeFileSync(secretFile, 'fd-db-password\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_SECRET_FD_SESSION_SECRET=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export CZ_SECRET_ENFORCE_ROOT_OWNER=1
export SESSION_SECRET='dummy-session'
export BACKUP_ENCRYPTION_KEY='dummy-key'
export MYSQL_PWD='dummy-pwd'
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'PENDING=%s\\n' "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"
printf 'UNRELATED=%s\\n' "\${CZ_SECRET_FD_SESSION_SECRET-<unset>}"
printf 'VALUE_VAR=%s\\n' "\${SESSION_SECRET-<unset>}"
sh -c 'env' | grep '^CZ_SECRET_FD_' || printf 'CHILD_FDS=none\\n'
cz_load_file_secret DB_PASSWORD
printf 'LOADED=%s\\n' "$DB_PASSWORD"
`,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    // The descriptor survived isolation as a shell variable ...
    assert.match(result.stdout, /^PENDING=3$/m);
    // ... the unrelated descriptor and value did not ...
    assert.match(result.stdout, /^UNRELATED=<unset>$/m);
    assert.match(result.stdout, /^VALUE_VAR=<unset>$/m);
    // ... and no child process inherited a descriptor variable.
    assert.match(result.stdout, /^CHILD_FDS=none$/m);
    // The load succeeded through the descriptor (the path file does not exist).
    assert.match(result.stdout, /^LOADED=fd-db-password$/m);

    const log = readFileSync(join(ws.obs, 'node.log'), 'utf8');
    assert.match(log, /--fd 3 DB_PASSWORD/, 'the reader must receive the pending descriptor');
    assert.match(log, /^CZ_SECRET_ENFORCE_ROOT_OWNER=1$/m, 'the policy flag is forwarded');
    assertNoManagedSecrets(log, 'secret reader');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test B: real scripts/backup.sh with a pending descriptor ────────────────

test('B: scripts/backup.sh uses the pending descriptor and a stdin-only password', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'db_backup_password.fd');
  writeFileSync(secretFile, 'fd-backup-password\n');
  try {
    const result = runScriptWithFd(
      ws,
      'scripts/backup.sh',
      ['--output', join(ws.repo, 'backups')],
      {
        ...requiredModeSecrets(),
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: sh(ws.secrets),
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      secretFile,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const nodeLog = readLog(ws, 'node');
    assert.match(nodeLog, /--fd 3 DB_BACKUP_PASSWORD/, 'the pending descriptor must survive isolation');
    assert.match(nodeLog, /mysql-option-file-cli\.js/, 'the option-file helper must run');
    assertNoManagedSecrets(nodeLog, 'scripts/backup.sh -> node');

    const dumpLog = readLog(ws, 'mysqldump');
    assert.match(dumpLog, /^ARGV=--defaults-extra-file=/m);
    assertNoManagedSecrets(dumpLog, 'scripts/backup.sh -> mysqldump');

    // The password reaches the option file only through stdin.
    assert.equal(readFileSync(join(ws.obs, 'password.stdin'), 'utf8'), 'fd-backup-password');
    assert.equal(readFileSync(join(ws.obs, 'mysqldump-option.cnf'), 'utf8'), 'fd-backup-password');

    const archives = readdirSync(join(ws.repo, 'backups')).filter((name) => name.endsWith('.sql.gz'));
    assert.equal(archives.length, 1);
    const dump = gunzipSync(readFileSync(join(ws.repo, 'backups', archives[0]))).toString('utf8');
    assert.match(dump, /CREATE TABLE t \(id INT\);/);
    assertNoOptionDirs(ws);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test C: real scripts/backup-cron.sh with a pending descriptor ───────────

test('C: cron backup uses the pending descriptor and cleans up', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'db_backup_password.fd');
  writeFileSync(secretFile, 'fd-cron-password\n');
  try {
    const result = runScriptWithFd(
      ws,
      'scripts/backup-cron.sh',
      [],
      {
        ...requiredModeSecrets(),
        COURTZON_DIR: sh(ws.repo),
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: sh(ws.secrets),
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      secretFile,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const nodeLog = readLog(ws, 'node');
    assert.match(nodeLog, /--fd 3 DB_BACKUP_PASSWORD/);
    assertNoManagedSecrets(nodeLog, 'backup-cron.sh -> node');
    assertNoManagedSecrets(readLog(ws, 'mysqldump'), 'backup-cron.sh -> mysqldump');
    assert.equal(readFileSync(join(ws.obs, 'password.stdin'), 'utf8'), 'fd-cron-password');
    assertNoOptionDirs(ws);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test D: negative cases ──────────────────────────────────────────────────

test('D1: required mode without a descriptor fails closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export DB_PASSWORD_FILE=${q(sh(join(ws.secrets, 'backend', 'db_password')))}
cz_load_file_secret DB_PASSWORD
printf 'LOADED=%s\\n' "\${DB_PASSWORD-<unset>}"
`,
    );
    assert.notEqual(result.status, 0, 'a missing required secret must abort');
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.match(result.stderr, /is missing/, result.stderr);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('D2: an invalid descriptor fails closed without a path fallback', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const { pathReadMarker } = installNodeShim(ws);
  // The path file exists and is readable: a silent fallback would succeed.
  writeFileSync(join(ws.secrets, 'backend', 'db_password'), 'path-password\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export DB_PASSWORD_FILE=${q(sh(join(ws.secrets, 'backend', 'db_password')))}
export CZ_SECRET_FD_DB_PASSWORD=99
cz_load_file_secret DB_PASSWORD
printf 'LOADED=%s\\n' "\${DB_PASSWORD-<unset>}"
`,
    );
    assert.notEqual(result.status, 0, 'an invalid descriptor must abort');
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.equal(existsSync(pathReadMarker), false, 'no path read may happen after a descriptor failure');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('D3: a descriptor for an unrelated secret is removed, not preserved', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
export CZ_SECRET_FD_SESSION_SECRET=3
export CZ_SECRET_FD_DB_PASSWORD=4
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'PENDING=%s\\n' "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"
printf 'UNRELATED=%s\\n' "\${CZ_SECRET_FD_SESSION_SECRET-<unset>}"
sh -c 'env' | grep '^CZ_SECRET_FD_' || printf 'CHILD_FDS=none\\n'
`,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^PENDING=4$/m, 'only the selected pending descriptor survives');
    assert.match(result.stdout, /^UNRELATED=<unset>$/m, 'the unrelated descriptor must be removed');
    assert.match(result.stdout, /^CHILD_FDS=none$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test E: an already-loaded secret ────────────────────────────────────────

test('E: an already-loaded secret stays usable but is not exported to children', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'loaded_secret');
  writeFileSync(secretFile, 'already-loaded-value\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export DB_PASSWORD_FILE=${q(sh(secretFile))}
cz_load_file_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'SHELL_VALUE=%s\\n' "$DB_PASSWORD"
sh -c 'env' | grep '^DB_PASSWORD=' || printf 'CHILD_VALUE=none\\n'
sh -c 'env' | grep '^CZ_SECRET_FD_' || printf 'CHILD_FDS=none\\n'
`,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^SHELL_VALUE=already-loaded-value$/m, 'the shell keeps the value');
    assert.match(result.stdout, /^CHILD_VALUE=none$/m, 'children must not inherit the value');
    assert.match(result.stdout, /^CHILD_FDS=none$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test F: cleanup on failure with a pending descriptor ────────────────────

test('F: a failing dump still removes the credential directory', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'db_backup_password.fd');
  writeFileSync(secretFile, 'fd-backup-password\n');
  writeFileSync(join(ws.obs, 'fail'), '1');
  try {
    const result = runScriptWithFd(
      ws,
      'scripts/backup.sh',
      ['--output', join(ws.repo, 'backups')],
      {
        ...requiredModeSecrets(),
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: sh(ws.secrets),
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      secretFile,
    );
    assert.notEqual(result.status, 0, 'a failed dump must not report success');
    assertNoOptionDirs(ws);
    assertNoManagedSecrets(readLog(ws, 'node'), 'failure path -> node');
    assertNoManagedSecrets(readLog(ws, 'mysqldump'), 'failure path -> mysqldump');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});
