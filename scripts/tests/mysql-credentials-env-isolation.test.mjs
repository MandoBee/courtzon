import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F-M4-1/F-M4-2): the shell credential helper must sanitize the
// environment with shell builtins only, and must spawn the Node helper / MySQL
// client with an explicit allowlist. Every test below uses dummy secrets and a
// controlled shell shim; no database is contacted and no backup is executed.
const ROOT = resolve('.');
const LIB = join(ROOT, 'backend', 'scripts', 'mysql-credentials.sh');

// Browser/Windows paths become POSIX paths for Git Bash/MSYS; a no-op on Linux.
function toShellPath(value) {
  const posix = String(value).replace(/\\/g, '/');
  if (process.platform !== 'win32') return posix;
  const drive = /^([A-Za-z]):\/(.*)$/.exec(posix);
  return drive ? `/${drive[1].toLowerCase()}/${drive[2]}` : posix;
}
const sp = toShellPath;
const q = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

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

// Deliberately minimal child environment: no REAL environment variables (and
// therefore no real secrets) are inherited by the shells under test.
function shellEnv() {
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

function runShell(script) {
  return spawnSync(SHELL, ['-c', script], {
    cwd: ROOT,
    env: shellEnv(),
    encoding: 'utf8',
    timeout: 30000,
  });
}

function writeShim(path, body) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

function readEnvDump(path) {
  const text = readFileSync(path, 'utf8');
  const names = new Set(
    text
      .split('\n')
      .filter(Boolean)
      .map((line) => line.slice(0, line.indexOf('=')))
      .filter((name) => name !== ''),
  );
  return { text, names };
}

function secretExports() {
  const lines = MANAGED.map((key) => `export ${key}='dummy-${key.toLowerCase()}'`);
  // Every descriptor the trusted entrypoint can generate for a managed key.
  lines.push(...MANAGED.map((key) => `export CZ_SECRET_FD_${key}='7'`));
  return lines.join('\n    ');
}

// ── Static ───────────────────────────────────────────────────────────────────

function functionBody(src, name) {
  const start = src.indexOf(`${name}() {`);
  assert.ok(start > 0, `${name} not found`);
  const end = src.indexOf('\n}\n', start);
  assert.ok(end > start, `${name} body end not found`);
  return src.slice(start, end + 3);
}

// Comments document why enumeration is avoided; they must not trip the checks.
function codeOnly(src) {
  return src
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
}

test('static: no process enumerates the environment before sanitization', () => {
  const src = readFileSync(LIB, 'utf8');
  const code = codeOnly(src);
  assert.doesNotMatch(src, /compgen/);
  assert.doesNotMatch(code, /\$\(\s*env\b/);
  assert.doesNotMatch(code, /\|\s*sed\b/);
  assert.doesNotMatch(code, /(^|\||\$\(\s*)awk\b/m);
  // The sanitizer is called before any child process inside init_from_var.
  assert.match(src, /CZ_MYSQL_MANAGED_SECRETS='SESSION_SECRET /);
  assert.match(src, /CZ_SECRET_FD_\$_cz_name/);
});

test('static: the cleanup path uses builtins only, no command substitution', () => {
  const lib = readFileSync(LIB, 'utf8');
  const body = codeOnly(functionBody(lib, 'cz_mysql_credentials_unset_source'));
  assert.doesNotMatch(lib, /compgen/);
  assert.doesNotMatch(body, /\$\(/, 'command substitution in cleanup');
  assert.doesNotMatch(body, /`/, 'backtick substitution in cleanup');
  assert.doesNotMatch(body.replace(/\|\|/g, ''), /\|/, 'pipeline in cleanup');
  assert.doesNotMatch(body, /compgen/);
  assert.match(body, /unset "\$_cz_name" "CZ_SECRET_FD_\$_cz_name"/);
  // Only the loop header, the `unset` call, `done` and the trailing builtin may
  // appear: no external command can run during cleanup.
  const commands = body
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) =>
        line !== '' &&
        line !== 'done' &&
        line !== '}' &&
        line !== 'return 0' &&
        !line.startsWith('for ') &&
        !line.startsWith('unset ') &&
        !line.endsWith('() {'),
    );
  assert.deepEqual(commands, [], `unexpected commands in cleanup: ${commands.join(' | ')}`);
});

test('static: the managed key list matches the authoritative source', () => {
  const lib = readFileSync(LIB, 'utf8');
  const keysSource = readFileSync(join(ROOT, 'backend', 'scripts', 'secret-env-keys.js'), 'utf8');
  const block = /MANAGED_SECRET_KEYS = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(keysSource);
  assert.ok(block, 'MANAGED_SECRET_KEYS not found in secret-env-keys.js');
  const authoritative = [...block[1].matchAll(/'([A-Z0-9_]+)'/g)].map((match) => match[1]);
  const shellList = /CZ_MYSQL_MANAGED_SECRETS='([^']*)'/.exec(lib)?.[1]?.trim().split(/\s+/);
  assert.ok(shellList && shellList.length > 0, 'CZ_MYSQL_MANAGED_SECRETS not found');

  // Both lists are consumed as an unordered set of names to unset/delete.
  // Compare unique membership (and reject accidental duplicates) rather than
  // array order; MYSQL_PWD is part of the authoritative list itself.
  const authoritativeSet = new Set(authoritative);
  const shellSet = new Set(shellList);
  assert.equal(authoritativeSet.size, authoritative.length, 'duplicate key in MANAGED_SECRET_KEYS');
  assert.equal(shellSet.size, shellList.length, 'duplicate key in CZ_MYSQL_MANAGED_SECRETS');
  assert.ok(authoritativeSet.has('MYSQL_PWD'), 'MYSQL_PWD must remain managed');
  assert.ok(shellSet.has('MYSQL_PWD'), 'MYSQL_PWD must remain managed');
  assert.deepEqual([...shellSet].sort(), [...authoritativeSet].sort());
});

test('static: the library stays POSIX sh compatible', () => {
  const code = codeOnly(readFileSync(LIB, 'utf8'));
  assert.doesNotMatch(code, /\[\[/);
  assert.doesNotMatch(code, /\$\{!/);
  assert.doesNotMatch(code, /\b(declare|compgen|local|function)\b/);
  assert.doesNotMatch(code, /\+=/);
});

test('static: the helper and the client run under an explicit allowlist', () => {
  const src = readFileSync(LIB, 'utf8');
  assert.match(src, /CZ_MYSQL_CHILD_ENV_ALLOWLIST='PATH /);
  assert.match(src, /exec "\$_cz_env_bin" -i "\$@"/);
  assert.match(src, /_cz_env_bin=\$\(command -v env/);
  assert.match(src, /_cz_abs=\$\(command -v "\$_cz_cmd"/);
  // The password is only ever produced by printf into the pipeline.
  assert.match(src, /\| cz_mysql_env "\$_cz_node" "\$_cz_cli"/);
  assert.doesNotMatch(src, /MYSQL_PWD=/);
});

test('static: init_from_var sanitizes before spawning the helper', () => {
  const src = readFileSync(LIB, 'utf8');
  const initStart = src.indexOf('cz_mysql_credentials_init_from_var() {');
  const initEnd = src.indexOf('cz_mysql_client() {', initStart);
  assert.ok(initStart > 0 && initEnd > initStart, 'init_from_var block not found');
  const body = src.slice(initStart, initEnd);
  const sanitizeAt = body.indexOf('cz_mysql_credentials_unset_source');
  const spawnAt = body.indexOf('cz_mysql_env "$_cz_node"');
  assert.ok(sanitizeAt > 0, 'init_from_var does not sanitize the environment');
  assert.ok(spawnAt > sanitizeAt, 'the helper is spawned before sanitization');
});

test('static: the three backup scripts still use the option-file mechanism', () => {
  for (const rel of ['backend/scripts/backup.sh', 'scripts/backup.sh', 'scripts/backup-cron.sh']) {
    const text = readFileSync(rel, 'utf8');
    assert.match(text, /cz_mysql_credentials_init_from_var/);
    assert.match(text, /cz_mysql_client mysqldump --defaults-extra-file="\$CZ_MYSQL_OPTION_FILE"/);
    assert.match(text, /cz_mysql_credentials_cleanup/);
  }
});

// ── Runtime (POSIX shell) ────────────────────────────────────────────────────

test('runtime: the credential helper only receives the allowlist', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-helper-'));
  const observe = join(dir, 'helper-env.txt');
  const optionDir = join(dir, 'cz-mysql-cred-shim');
  const optionFile = join(optionDir, 'client.cnf');
  const shim = join(dir, 'node-shim');
  const cli = join(dir, 'cli.js');
  writeFileSync(cli, '// dummy\n');
  writeShim(
    shim,
    `#!/bin/sh\n{ env; } > ${q(sp(observe))}\nmkdir -p ${q(sp(optionDir))}\ncat > ${q(sp(optionFile))}\nprintf '%s' ${q(sp(optionFile))}\n`,
  );

  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    ${secretExports()}
    export CZ_SECRET_FD_OUT_OF_CONTRACT='9'
    CZ_NODE_BIN=${q(sp(shim))}
    CZ_MYSQL_CLI=${q(sp(cli))}
    cz_mysql_credentials_init_from_var DB_PASSWORD || exit 3
    _opt=$CZ_MYSQL_OPTION_FILE
    printf 'OPTION_BODY=%s\\n' "$(cat "$_opt")"
    cz_mysql_credentials_cleanup
    if [ -e "$_opt" ]; then printf 'CLEANED=no\\n'; else printf 'CLEANED=yes\\n'; fi
    `);
    assert.equal(result.status, 0, result.stderr);

    const dump = readEnvDump(observe);
    for (const key of MANAGED) {
      assert.equal(dump.names.has(key), false, `helper inherited ${key}`);
    }
    for (const name of dump.names) {
      assert.doesNotMatch(name, /^CZ_SECRET_FD_/, `helper inherited ${name}`);
    }
    assert.equal(dump.names.has('PATH'), true, 'allowlist lost PATH');
    assert.equal(dump.names.has('HOME'), true, 'allowlist lost HOME');

    // The password still travels on stdin and is delivered unchanged.
    assert.match(result.stdout, /^OPTION_BODY=dummy-db_password$/m);
    assert.equal(result.stdout.includes('dummy-backup_password'), false);
    assert.match(result.stdout, /^CLEANED=yes$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: the password survives stdin with special characters', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-special-'));
  const optionDir = join(dir, 'cz-mysql-cred-special');
  const optionFile = join(optionDir, 'client.cnf');
  const captured = join(dir, 'captured.txt');
  const shim = join(dir, 'node-shim');
  const cli = join(dir, 'cli.js');
  writeFileSync(cli, '// dummy\n');
  writeShim(
    shim,
    `#!/bin/sh\nmkdir -p ${q(sp(optionDir))}\ncat > ${q(sp(optionFile))}\ncp ${q(sp(optionFile))} ${q(sp(captured))}\nprintf '%s' ${q(sp(optionFile))}\n`,
  );
  const password = `p@ss"w\\rd #$x\`y'z & | ; space`;

  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    DB_PASSWORD=${q(password)}
    export DB_PASSWORD
    CZ_NODE_BIN=${q(sp(shim))}
    CZ_MYSQL_CLI=${q(sp(cli))}
    cz_mysql_credentials_init_from_var DB_PASSWORD || exit 3
    cz_mysql_credentials_cleanup
    printf 'OK\\n'
    `);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(captured, 'utf8'), password);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: unset_source removes managed secrets without spawning a process', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-unset-'));
  const bin = join(dir, 'bin');
  const marker = join(dir, 'spawned.txt');
  mkdirSync(bin);
  // Any external process started during cleanup would leave a marker.
  for (const name of ['env', 'sed', 'awk']) {
    writeShim(join(bin, name), `#!/bin/sh\nprintf '%s\\n' '${name}' >> ${q(sp(marker))}\nexit 1\n`);
  }

  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    ${secretExports()}
    _cz_orig_path=$PATH
    PATH=${q(sp(bin))}:$_cz_orig_path
    export PATH
    cz_mysql_credentials_unset_source
    if [ -e ${q(sp(marker))} ]; then printf 'SPAWNED=yes\\n'; else printf 'SPAWNED=no\\n'; fi
    PATH=$_cz_orig_path
    export PATH
    env
    `);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^SPAWNED=no$/m, 'cleanup spawned a child process');

    for (const key of MANAGED) {
      assert.doesNotMatch(result.stdout, new RegExp(`^${key}=`, 'm'), `${key} survived unset_source`);
      assert.doesNotMatch(
        result.stdout,
        new RegExp(`^CZ_SECRET_FD_${key}=`, 'm'),
        `descriptor for ${key} survived unset_source`,
      );
      assert.equal(
        result.stdout.includes(`dummy-${key.toLowerCase()}`),
        false,
        `${key} value leaked`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: other backup children inherit no secrets after cleanup', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-children-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const tools = ['sed', 'gzip', 'find', 'aws', 'rclone'];
  for (const tool of tools) {
    writeShim(
      join(bin, tool),
      `#!/bin/sh\n{ env; printf 'CMD=${tool}\\n'; } > ${q(sp(join(dir, `${tool}.env`)))}\n`,
    );
  }

  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    ${secretExports()}
    PATH=${q(sp(bin))}:$PATH
    export PATH
    cz_mysql_credentials_unset_source
    sed -n p </dev/null
    gzip </dev/null >/dev/null
    find . -maxdepth 0
    aws s3 ls
    rclone about r2:
    printf 'DONE\\n'
    `);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^DONE$/m);

    for (const tool of tools) {
      const dump = readEnvDump(join(dir, `${tool}.env`));
      for (const key of MANAGED) {
        assert.equal(dump.names.has(key), false, `${tool} inherited ${key}`);
      }
      for (const name of dump.names) {
        assert.doesNotMatch(name, /^CZ_SECRET_FD_/, `${tool} inherited ${name}`);
      }
      assert.match(dump.text, new RegExp(`^CMD=${tool}$`, 'm'));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: cz_mysql_client starts its target with the allowlist', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-client-'));
  const bin = join(dir, 'bin');
  const observe = join(dir, 'client-env.txt');
  mkdirSync(bin);
  writeShim(
    join(bin, 'mysqldump'),
    `#!/bin/sh\n{ env; printf 'ARGV=%s\\n' "$*"; } > ${q(sp(observe))}\nprintf 'dumped\\n'\n`,
  );

  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    ${secretExports()}
    export CZ_SECRET_FD_OUT_OF_CONTRACT='9'
    PATH=${q(sp(bin))}:$PATH
    export PATH
    cz_mysql_credentials_unset_source
    cz_mysql_client mysqldump --defaults-extra-file=/tmp/x.cnf --single-transaction demo_db
    `);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^dumped$/m);

    const dump = readEnvDump(observe);
    for (const key of MANAGED) {
      assert.equal(dump.names.has(key), false, `client inherited ${key}`);
    }
    for (const name of dump.names) {
      assert.doesNotMatch(name, /^CZ_SECRET_FD_/, `client inherited ${name}`);
    }
    assert.equal(dump.names.has('PATH'), true, 'client lost PATH');
    assert.match(
      dump.text,
      /^ARGV=--defaults-extra-file=\/tmp\/x\.cnf --single-transaction demo_db$/m,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: unresolvable helper fails closed without leaking a secret', { skip: SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-m4-closed-'));
  const cli = join(dir, 'cli.js');
  writeFileSync(cli, '// dummy\n');
  try {
    const result = runShell(`
    . ${q(sp(LIB))}
    DB_PASSWORD='dummy-db_password'
    export DB_PASSWORD
    CZ_NODE_BIN='cz-not-a-real-node-binary'
    CZ_MYSQL_CLI=${q(sp(cli))}
    cz_mysql_credentials_init_from_var DB_PASSWORD || printf 'INIT_FAILED\\n'
    printf 'OPTION_FILE=%s\\n' "\${CZ_MYSQL_OPTION_FILE:-<unset>}"
    `);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^INIT_FAILED$/m);
    assert.match(result.stdout, /^OPTION_FILE=<unset>$/m);
    assert.equal(result.stdout.includes('dummy-db_password'), false);
    assert.equal(result.stderr.includes('dummy-db_password'), false);
    assert.match(result.stderr, /node is required/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime: unresolvable client fails closed without leaking a secret', { skip: SKIP }, () => {
  const result = runShell(`
    . ${q(sp(LIB))}
    DB_PASSWORD='dummy-db_password'
    export DB_PASSWORD
    cz_mysql_client cz-not-a-real-mysql-client --defaults-extra-file=/tmp/x.cnf db || printf 'CLIENT_FAILED:%s\\n' "$?"
    `);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^CLIENT_FAILED:127$/m);
  assert.equal(result.stdout.includes('dummy-db_password'), false);
  assert.equal(result.stderr.includes('dummy-db_password'), false);
});
