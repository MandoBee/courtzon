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

// CZ-035-B (F-M4-3 / remediation 6.12A): backup secrets must not reach helper
// processes before the cleanup stage. The suite runs the real scripts against a
// controlled `node` stand-in and a dummy `mysqldump`; no database is contacted
// and no real backup is produced.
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
// MSYS reserves /usr/bin ahead of any caller-supplied PATH entry, so recording
// shims for date/mkdir/tee can only be installed on a native POSIX system.
const SKIP_TOOL_SHIMS =
  process.platform === 'win32'
    ? 'MSYS puts /usr/bin before the caller PATH; tool shims need native POSIX'
    : false;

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

function makeWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'cz-m412-'));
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
function installNodeShim(ws) {
  const log = join(ws.obs, 'node.log');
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
      if ( : <&"$3" ) 2>/dev/null; then _cz_data=$(cat <&"$3"; printf x); else exit 1; fi
    else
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

function runScript(ws, scriptRel, args, env) {
  const firstLine = readFileSync(join(ws.repo, scriptRel), 'utf8').split(/\r?\n/, 1)[0] ?? '';
  const interpreter = firstLine.includes('bash')
    ? (process.platform === 'win32' ? SHELL : 'bash')
    : SHELL;
  return spawnSync(interpreter, [sh(join(ws.repo, scriptRel)), ...args], {
    cwd: ws.repo,
    env: {
      ...baseEnv(),
      PATH: `${sh(ws.bin)}:${process.env.PATH ?? ''}`,
      TMPDIR: sh(ws.tmp),
      TMP: sh(ws.tmp),
      TEMP: sh(ws.tmp),
      ...env,
    },
    encoding: 'utf8',
    timeout: 60000,
  });
}

// An .env that deliberately uses explicit `export` lines: the worst case the
// isolation step has to neutralise, because plain assignments never export.
function writeEnvFile(ws) {
  writeFileSync(
    join(ws.repo, '.env'),
    [
      'DB_HOST=127.0.0.1',
      'DB_PORT=3306',
      'DB_USER=root',
      'DB_NAME=courtzon_env_db',
      'DB_PASSWORD=env-db-password',
      'DB_BACKUP_PASSWORD=env-backup-password',
      'export SESSION_SECRET=env-session-secret',
      'export BACKUP_ENCRYPTION_KEY=env-backup-key',
      'export MYSQL_PWD=env-legacy-pwd',
      '',
    ].join('\n'),
  );
}

function secretEnv(extra = {}) {
  return {
    DB_PASSWORD: 'caller-db-password',
    DB_BACKUP_PASSWORD: 'caller-backup-password',
    SESSION_SECRET: 'caller-session-secret',
    BACKUP_ENCRYPTION_KEY: 'caller-backup-key',
    MYSQL_ROOT_PASSWORD: 'caller-root-password',
    MYSQL_PASSWORD: 'caller-mysql-password',
    MYSQL_PWD: 'caller-legacy-pwd',
    CZ_SECRET_FD_DB_PASSWORD: '9',
    CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY: '8',
    ...extra,
  };
}

// ── Static guards ────────────────────────────────────────────────────────────

test('static: scripts isolate the environment before the first helper', () => {
  const backend = readFileSync(join(ROOT, 'backend/scripts/backup.sh'), 'utf8');
  assert.doesNotMatch(backend, /^\s*set -a\b/m, 'backend/scripts/backup.sh must not export the whole .env');
  assert.doesNotMatch(backend, /dirname "\$0"/);

  for (const rel of ['backend/scripts/backup.sh', 'scripts/backup.sh', 'scripts/backup-cron.sh']) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    assert.match(text, /cz_mysql_credentials_hold_secrets/);
    const holdAt = text.indexOf('cz_mysql_credentials_hold_secrets');
    const dateAt = text.indexOf('TIMESTAMP=$(date');
    const mkdirAt = text.indexOf('mkdir -p');
    assert.ok(holdAt > 0 && holdAt < dateAt, `${rel}: hold_secrets must precede date`);
    assert.ok(holdAt < mkdirAt, `${rel}: hold_secrets must precede mkdir`);
    const loaderCall = text.indexOf('cz_load_file_secret');
    if (loaderCall > 0) {
      const after = text.slice(loaderCall, loaderCall + 400);
      assert.match(after, /cz_mysql_credentials_hold_secrets/, `${rel}: export not dropped after load`);
    }
  }
});

test('static: the reader is spawned with an explicit allowlist', () => {
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  assert.match(loader, /cz_secret_reader_allowlist='PATH /);
  assert.match(loader, /CZ_SECRET_ENFORCE_ROOT_OWNER/);
  assert.match(loader, /"\$_cz_env_bin" -i "\$@"/);
  assert.match(loader, /cz_run_secret_reader node "\$_cz_inh_reader" --fd/);
  assert.match(loader, /cz_run_secret_reader node "\$_cz_reader"/);
  assert.doesNotMatch(loader, /\$\(node /, 'the reader must not be spawned through command substitution');
  assert.doesNotMatch(loader, /\n\s*node "\$_cz_reader"/, 'the reader must not be spawned directly');
  assert.doesNotMatch(loader, /\n\s*node "\$_cz_inh_reader"/, 'the fd reader must not be spawned directly');
  assert.doesNotMatch(loader, /dirname "\$0"/);
});

// ── Runtime: isolation primitive ─────────────────────────────────────────────

test('runtime: hold_secrets keeps the value but removes it from child environments', { skip: SKIP }, () => {
  const lib = join(ROOT, 'backend/scripts/mysql-credentials.sh');
  const value = `p@ss w"x\\y$z' & | ; *`;
  const result = spawnSync(
    SHELL,
    [
      '-c',
      `. ${q(sh(lib))}
DB_PASSWORD=${q(value)}
export DB_PASSWORD
${Object.entries(secretEnv())
  .filter(([key]) => key !== 'DB_PASSWORD')
  .map(([key, envValue]) => `export ${key}=${q(envValue)}`)
  .join('\n')}
cz_mysql_credentials_hold_secrets DB_PASSWORD
sh -c 'env'
printf 'PARENT_VALUE=%s\\n' "$DB_PASSWORD"
`,
    ],
    { cwd: ROOT, env: baseEnv(), encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const childOutput = result.stdout.split('PARENT_VALUE=')[0];
  assertNoManagedSecrets(childOutput, 'child of hold_secrets');
  assert.equal(childOutput.includes(value), false, 'the value must not reach the child');
  assert.match(result.stdout, /^PARENT_VALUE=/m, 'the parent keeps the value');
  // The parent still holds the exact value.
  assert.equal(
    result.stdout.split('PARENT_VALUE=')[1].split('\n')[0].startsWith('p@ss w"x'),
    true,
  );
});

// ── Runtime: the three backup scripts ────────────────────────────────────────

for (const scenario of [
  {
    name: 'backend/scripts/backup.sh',
    script: 'backend/scripts/backup.sh',
    args: () => [],
    secretFile: 'db_password',
    password: 'file-db-password',
    extraEnv: () => ({}),
  },
  {
    name: 'scripts/backup.sh',
    script: 'scripts/backup.sh',
    args: (ws) => ['--output', join(ws.repo, 'backups')],
    secretFile: 'db_backup_password',
    password: 'file-backup-password',
    extraEnv: () => ({}),
  },
  {
    name: 'scripts/backup-cron.sh',
    script: 'scripts/backup-cron.sh',
    args: () => [],
    secretFile: 'db_backup_password',
    password: 'file-backup-password',
    extraEnv: (ws) => ({ COURTZON_DIR: sh(ws.repo) }),
  },
]) {
  test(`runtime: ${scenario.name} isolates reader, client and .env secrets`, { skip: SKIP }, () => {
    const ws = makeWorkspace();
    installNodeShim(ws);
    installDumpShim(ws);
    writeEnvFile(ws);
    writeFileSync(join(ws.secrets, 'backend', scenario.secretFile), `${scenario.password}\n`);
    try {
      const result = runScript(ws, scenario.script, scenario.args(ws), {
        ...secretEnv(),
        ...scenario.extraEnv(ws),
        COURTZON_SECRET_ROOT: sh(ws.secrets),
      });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

      const nodeLog = readLog(ws, 'node');
      assert.match(nodeLog, /read-secret-value\.js/, 'the secret reader must have run');
      assert.match(nodeLog, /mysql-option-file-cli\.js/, 'the option-file helper must have run');
      assertNoManagedSecrets(nodeLog, `${scenario.name} -> node`);

      const dumpLog = readLog(ws, 'mysqldump');
      assert.match(dumpLog, /^ARGV=--defaults-extra-file=/m, 'option file must be the first argument');
      assert.match(dumpLog, /^OPTION_PATH=\/.*cz-mysql-cred-[^/]+\/client\.cnf$/m);
      assert.match(dumpLog, /courtzon_env_db/);
      assertNoManagedSecrets(dumpLog, `${scenario.name} -> mysqldump`);

      // The password reached the option file through stdin, unchanged.
      assert.equal(readFileSync(join(ws.obs, 'password.stdin'), 'utf8'), scenario.password);
      assert.equal(readFileSync(join(ws.obs, 'mysqldump-option.cnf'), 'utf8'), scenario.password);

      // The backup itself still works and keeps the roles rewrite.
      const archives = readdirSync(join(ws.repo, 'backups')).filter((name) => name.endsWith('.sql.gz'));
      assert.equal(archives.length, 1);
      const dump = gunzipSync(readFileSync(join(ws.repo, 'backups', archives[0]))).toString('utf8');
      assert.match(dump, /CREATE TABLE t \(id INT\);/);

      assertNoOptionDirs(ws);
      assert.equal(existsSync(join(ws.obs, 'fail')), false);
    } finally {
      rmSync(ws.root, { recursive: true, force: true });
    }
  });
}

test('runtime: a failing dump still removes the credential file', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  writeFileSync(join(ws.obs, 'fail'), '1');
  try {
    const result = runScript(ws, 'scripts/backup.sh', ['--output', join(ws.repo, 'backups')], {
      ...secretEnv(),
      DB_HOST: '127.0.0.1',
      DB_PORT: '3306',
      DB_NAME: 'courtzon_test',
    });
    assert.notEqual(result.status, 0, 'a failed dump must not report success');
    assertNoOptionDirs(ws);
    assertNoManagedSecrets(readLog(ws, 'node'), 'failure path -> node');
    assertNoManagedSecrets(readLog(ws, 'mysqldump'), 'failure path -> mysqldump');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Runtime: every pre-cleanup helper (native POSIX only) ────────────────────

function resolveTools() {
  const tools = {};
  for (const name of ['date', 'mkdir', 'tee', 'sed', 'gzip', 'find', 'du', 'cut', 'stat', 'wc']) {
    const result = spawnSync(SHELL, ['-c', `command -v ${name}`], {
      encoding: 'utf8',
      env: baseEnv(),
      timeout: 10000,
    });
    tools[name] = result.status === 0 ? result.stdout.trim() : '';
  }
  return tools;
}

function installToolShims(ws, tools) {
  for (const name of Object.keys(tools)) {
    writeShim(
      join(ws.bin, name),
      `#!/bin/sh\n{ printf 'TOOL=${name}\\n'; env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(join(ws.obs, `${name}.log`)))}\nexec ${q(sh(tools[name]))} "$@"\n`,
    );
  }
}

test('POSIX: pre-cleanup helper processes inherit no managed secret', { skip: SKIP_TOOL_SHIMS }, () => {
  const tools = resolveTools();
  for (const scenario of [
    {
      script: 'backend/scripts/backup.sh',
      args: () => [],
      file: 'db_password',
      password: 'file-db-password',
      tools: ['date', 'mkdir', 'sed', 'gzip', 'find', 'du', 'cut'],
    },
    {
      script: 'scripts/backup.sh',
      args: (ws) => ['--output', join(ws.repo, 'backups')],
      file: 'db_backup_password',
      password: 'file-backup-password',
      tools: ['date', 'mkdir', 'tee', 'sed', 'gzip', 'find', 'du', 'cut', 'stat', 'wc'],
    },
    {
      script: 'scripts/backup-cron.sh',
      args: () => [],
      file: 'db_backup_password',
      password: 'file-backup-password',
      tools: ['date', 'mkdir', 'gzip', 'find', 'du', 'cut'],
      extraEnv: (ws) => ({ COURTZON_DIR: sh(ws.repo) }),
    },
  ]) {
    const ws = makeWorkspace();
    installToolShims(ws, tools);
    installNodeShim(ws);
    installDumpShim(ws);
    writeEnvFile(ws);
    writeFileSync(join(ws.secrets, 'backend', scenario.file), `${scenario.password}\n`);
    try {
      const result = runScript(ws, scenario.script, scenario.args(ws), {
        ...secretEnv(),
        ...(scenario.extraEnv ? scenario.extraEnv(ws) : {}),
        COURTZON_SECRET_ROOT: sh(ws.secrets),
      });
      assert.equal(result.status, 0, `${scenario.script}: ${result.stdout}\n${result.stderr}`);
      for (const tool of Object.keys(tools)) {
        const log = readLog(ws, tool);
        if (scenario.tools.includes(tool)) {
          assert.notEqual(log, '', `${scenario.script}: ${tool} was not invoked`);
        }
        if (log !== '') {
          assertNoManagedSecrets(log, `${scenario.script} -> ${tool}`);
        }
      }
      assertNoOptionDirs(ws);
    } finally {
      rmSync(ws.root, { recursive: true, force: true });
    }
  }
});

// ── Runtime: the secret reader in isolation ──────────────────────────────────

function makeReaderWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'cz-m412-reader-'));
  const bin = join(root, 'bin');
  const obs = join(root, 'obs');
  mkdirSync(join(root, 'backend', 'scripts'), { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(obs, { recursive: true });
  copyFileSync(join(ROOT, 'backend/scripts/read-secret-value.js'), join(root, 'backend/scripts/read-secret-value.js'));
  const secretFile = join(root, 'db_password');
  writeFileSync(secretFile, 'file-secret-value\n');
  const log = join(obs, 'reader.log');
  writeShim(
    join(bin, 'node'),
    `#!/bin/sh
{ printf 'TOOL=node\\n'; env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(log))}
case "$2" in
  --fd) cat <&"$3" ;;
  *) cat "$2" ;;
esac
`,
  );
  return { root, bin, obs, secretFile, log };
}

test('runtime: the reader child receives only the allowlist', { skip: SKIP }, () => {
  const ws = makeReaderWorkspace();
  const loader = join(ROOT, 'backend/scripts/load-file-secrets.sh');
  try {
    const run = spawnSync(
      SHELL,
      [
        '-c',
        `. ${q(sh(loader))}
DB_PASSWORD_FILE=${q(sh(ws.secretFile))}
export DB_PASSWORD_FILE
${Object.entries(secretEnv({ CZ_SECRET_ENFORCE_ROOT_OWNER: '1' }))
  .map(([key, value]) => `export ${key}=${q(value)}`)
  .join('\n')}
cz_load_file_secret DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"
`,
        sh(join(ws.root, 'backend/scripts/probe.sh')),
      ],
      {
        cwd: ws.root,
        env: { ...baseEnv(), PATH: `${sh(ws.bin)}:${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^VALUE=file-secret-value$/m);

    const log = readFileSync(ws.log, 'utf8');
    assertNoManagedSecrets(log, 'secret reader');
    assert.match(log, /^CZ_SECRET_ENFORCE_ROOT_OWNER=1$/m, 'policy flag must be forwarded');
    assert.match(log, /read-secret-value\.js/);
    assert.match(log, /^PATH=/m, 'runtime variables must still be present');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('runtime: the inherited descriptor survives the sanitized spawn', { skip: SKIP }, () => {
  const ws = makeReaderWorkspace();
  const loader = join(ROOT, 'backend/scripts/load-file-secrets.sh');
  try {
    const run = spawnSync(
      SHELL,
      [
        '-c',
        `. ${q(sh(loader))}
exec 3< ${q(sh(ws.secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_SECRET_ENFORCE_ROOT_OWNER=1
export DB_PASSWORD='caller-db-password'
export SESSION_SECRET='caller-session-secret'
export MYSQL_PWD='caller-legacy-pwd'
if cz_read_inherited_descriptor DB_PASSWORD 3; then
  printf 'FD_VALUE=%s\\n' "$_cz_fd_value"
else
  printf 'FD_FAILED\\n'
fi
`,
        sh(join(ws.root, 'backend/scripts/probe.sh')),
      ],
      {
        cwd: ws.root,
        env: { ...baseEnv(), PATH: `${sh(ws.bin)}:${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        timeout: 30000,
      },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^FD_VALUE=file-secret-value$/m, 'the inherited descriptor must survive env -i');

    const log = readFileSync(ws.log, 'utf8');
    assertNoManagedSecrets(log, 'fd reader');
    assert.match(log, /^ARGV=.*--fd 3 DB_PASSWORD\s*$/m, 'the fd number travels on argv');
    assert.match(log, /^CZ_SECRET_ENFORCE_ROOT_OWNER=1$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});
