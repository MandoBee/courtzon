import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  chownSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F-M4-5 / remediation 6.12C): hiding CZ_SECRET_FD_* variables is not
// enough - the operating-system descriptor is inherited independently of the
// environment. These tests inspect actual descriptor accessibility with shell
// redirection probes (and /proc/self/fd on Linux), never database connections.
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
const SKIP_PROC =
  process.platform === 'linux' ? false : 'requires Linux /proc/self/fd semantics';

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
  const root = mkdtempSync(join(tmpdir(), 'cz-m412c-'));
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

// Probes descriptor numbers 3 and 4 without consuming them: `: <&N` only
// duplicates the descriptor, it does not read from the file.
const PROBE = `probe() {
  if ( : <&3 ) 2>/dev/null; then printf 'FD3=open\\n'; else printf 'FD3=closed\\n'; fi
  if ( : <&4 ) 2>/dev/null; then printf 'FD4=open\\n'; else printf 'FD4=closed\\n'; fi
}`;

// Node stand-in: logs descriptor accessibility per mode and emulates the two
// entry points. Descriptors 99 and 5 model validator failures (invalid value and
// a descriptor that points at an unrelated file).
function installNodeShim(ws) {
  const readerLog = join(ws.obs, 'reader.log');
  const cliLog = join(ws.obs, 'cli.log');
  const sequence = join(ws.obs, 'sequence.log');
  const optionDir = join(ws.tmp, 'cz-mysql-cred-shim');
  const stdinCopy = join(ws.obs, 'password.stdin');
  const optionFile = join(optionDir, 'client.cnf');
  writeShim(
    join(ws.bin, 'node'),
    `#!/bin/sh
${PROBE}
case "$1" in
  *mysql-option-file-cli.js)
    printf 'cli\\n' >> ${q(sh(sequence))}
    { printf 'MODE=cli\\n'; probe; ls -l /proc/self/fd 2>/dev/null || true; } >> ${q(sh(cliLog))}
    /usr/bin/mkdir -p ${q(sh(optionDir))} 2>/dev/null || mkdir -p ${q(sh(optionDir))}
    cat > ${q(sh(optionFile))}
    cp ${q(sh(optionFile))} ${q(sh(stdinCopy))} 2>/dev/null || true
    printf '%s' ${q(sh(optionFile))}
    ;;
  *read-secret-value.js)
    printf 'reader\\n' >> ${q(sh(sequence))}
    { printf 'MODE=reader\\n'; probe
      printf 'SELF_FDS:\\n'; ls -l /proc/self/fd 2>/dev/null || true
      printf 'PARENT_FDS:\\n'; ls -l /proc/\${PPID:-0}/fd 2>/dev/null || true
      /usr/bin/env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(readerLog))}
    if [ -f ${q(sh(join(ws.obs, 'reader-fail')))} ]; then exit 1; fi
    if [ "$2" = "--fd" ]; then
      case "$3" in 99|5) exit 1 ;; esac
      if ! ( : <&"$3" ) 2>/dev/null; then exit 1; fi
      _cz_data=$(cat <&"$3"; printf x)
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
  const sequence = join(ws.obs, 'sequence.log');
  const optionCopy = join(ws.obs, 'mysqldump-option.cnf');
  writeShim(
    join(ws.bin, 'mysqldump'),
    `#!/bin/sh
${PROBE}
printf 'mysqldump\\n' >> ${q(sh(sequence))}
{ printf 'MODE=mysqldump\\n'; probe; ls -l /proc/self/fd 2>/dev/null || true; /usr/bin/env; printf 'ARGV=%s\\n' "$*"; } >> ${q(sh(log))}
for a in "$@"; do
  case "$a" in
    --defaults-extra-file=*)
      f=\${a#--defaults-extra-file=}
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
    // CZ-035-B (6.12J): what the privileged parent publishes before handing off
    // descriptors. Tests that exercise the child lifecycle inherit this pair;
    // tests about preparation itself clear CZ_SECRET_TRUSTED_READY.
    CZ_SECRET_TRUSTED_READY: '1',
    CZ_SECRET_ENV_BIN: '/usr/bin/env',
    CZ_SECRET_NODE_BIN: `${sh(ws.bin)}/node`,
    TMPDIR: sh(ws.tmp),
    TMP: sh(ws.tmp),
    TEMP: sh(ws.tmp),
    ...extra,
  };
}

function runSnippet(ws, script, env = {}) {
  return spawnSync(SHELL, ['-c', script, sh(join(ws.repo, 'backend/scripts/probe.sh'))], {
    cwd: ws.repo,
    env: scriptEnv(ws, env),
    encoding: 'utf8',
    timeout: 30000,
  });
}

// Opens the given descriptors in the shell itself (Node marks the descriptors it
// opens close-on-exec, the shell does not) and then execs the real script.
function runScriptWithFds(ws, scriptRel, args, env, fds) {
  const open = fds.map(([number, file]) => `exec ${number}< ${q(sh(file))}`);
  const exec = `exec ${q(sh(join(ws.repo, scriptRel)))}${args.length ? ' ' + args.map((a) => q(sh(a))).join(' ') : ''}`;
  return spawnSync(SHELL, ['-c', [...open, exec].join('\n')], {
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

function requiredModeSecrets(extra = {}) {
  const env = secretEnv();
  delete env.DB_PASSWORD;
  delete env.DB_BACKUP_PASSWORD;
  return { ...env, ...extra };
}

// ── Static guard: the pre-load prologue must not fork ───────────────────────

function functionBody(source, name) {
  const start = source.indexOf(`${name}() {`);
  assert.ok(start > 0, `${name} not found`);
  const end = source.indexOf('\n}\n', start);
  assert.ok(end > start, `${name} body end not found`);
  // Comments describe the contract; they are not executed and may quote shell
  // syntax (for example backticks around `exec`).
  return source
    .slice(start, end + 2)
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
}

test('static: the descriptor hot path forks only for the reader', () => {
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');

  // These two run while a pending descriptor is open, so they must be fork-free.
  for (const name of ['cz_run_secret_reader', 'cz_export_secret_fds']) {
    const body = functionBody(loader, name);
    assert.doesNotMatch(body, /\$\(/, `${name} uses a command substitution`);
    assert.doesNotMatch(body, /`/, `${name} uses a backtick substitution`);
  }
  assert.match(functionBody(loader, 'cz_run_secret_reader'), /cz_resolve_reader_executables/);
  assert.doesNotMatch(functionBody(loader, 'cz_run_secret_reader'), /\bcz_resolve_path\b/);
  assert.doesNotMatch(functionBody(loader, 'cz_run_secret_reader'), /\bcz_resolve_trusted_path\b/);
  // CZ-035-B (6.12J): the executable chooser runs with a descriptor possibly
  // open, so it must not fork, stat, or scan a directory.
  const chooser = functionBody(loader, 'cz_resolve_reader_executables');
  assert.doesNotMatch(chooser, /\$\(/);
  assert.doesNotMatch(chooser, /`/);
  assert.doesNotMatch(chooser, /\bstat\b/);
  assert.doesNotMatch(chooser, /\bcommand -v\b/);
  assert.doesNotMatch(chooser, /\bcz_resolve_path\b/);
  assert.match(chooser, /cz_trusted_executable_acceptable/);
  // The handoff prepares the executables before it opens the first descriptor.
  const exportBody = functionBody(loader, 'cz_export_secret_fds');
  const prepareAt = exportBody.indexOf('cz_prepare_trusted_executables');
  const openAt = exportBody.indexOf('exec {_cz_fd}<');
  assert.ok(prepareAt > 0, 'the handoff must prepare trusted executables');
  assert.ok(openAt > prepareAt, 'preparation must precede descriptor opening');
  // CZ-035-B (6.12K): a directory verdict is not object integrity, so the
  // preparation additionally inspects the executable object and its ancestors.
  const prepareBody = functionBody(loader, 'cz_prepare_trusted_executables');
  assert.match(prepareBody, /cz_inspect_executable_object env/);
  assert.match(prepareBody, /cz_inspect_executable_object node/);
  assert.match(prepareBody, /cz_platform_reports_posix_modes/);
  // ...but the descriptor-bearing path must never do that: it would fork.
  for (const name of ['cz_resolve_reader_executables', 'cz_run_secret_reader']) {
    assert.doesNotMatch(functionBody(loader, name), /cz_inspect_executable_object/, `${name} must not stat`);
    assert.doesNotMatch(functionBody(loader, name), /\bcz_inspect_trusted_dir\b/, `${name} must not stat`);
  }
  // The validation tools are absolute, never resolved through PATH.
  assert.match(functionBody(loader, 'cz_inspect_trusted_dir'), /"\$cz_validation_tool_path"/);
  assert.doesNotMatch(functionBody(loader, 'cz_inspect_trusted_dir'), /[^_a-z]stat -c/);
  assert.match(loader, /cz_find_validation_tool\(\)/);
  assert.match(functionBody(loader, 'cz_inspect_executable_object'), /-f "\$_cz_obj_path"/);
  assert.match(functionBody(loader, 'cz_inspect_executable_object'), /cz_trusted_chain_is_safe/);
  // CZ-035-B (6.12L): the ORIGINAL path chain is checked before the symlink is
  // resolved, so a safe target behind a replaceable directory is not accepted.
  const objectBody = functionBody(loader, 'cz_inspect_executable_object');
  const originalChainAt = objectBody.indexOf('cz_trusted_chain_is_safe "$_cz_obj_dir"');
  const resolveAt = objectBody.indexOf('cz_find_validation_tool readlink');
  assert.ok(originalChainAt > 0, 'the original path chain must be validated');
  assert.ok(resolveAt > originalChainAt, 'the original chain must be checked before resolution');
  // A tool is cached only after its own object and chains were validated.
  const finderBody = functionBody(loader, 'cz_find_validation_tool');
  const validateAt = finderBody.indexOf('cz_validation_tool_is_trusted');
  const cacheAt = finderBody.indexOf('cz_trusted_stat_bin=$_cz_tool_candidate');
  assert.ok(validateAt > 0, 'the tool must be validated');
  assert.ok(cacheAt > validateAt, 'the tool must be validated before it is cached');
  assert.match(functionBody(loader, 'cz_validation_tool_is_trusted'), /cz_chain_of_dir_is_safe/);
  assert.match(functionBody(loader, 'cz_validation_tool_is_trusted'), /cz_find_bootstrap_tool stat/);
  // Preparation always discards inherited prepared values first, so a forged
  // environment cannot survive the privileged parent.
  assert.match(
    functionBody(loader, 'cz_prepare_trusted_executables'),
    /unset CZ_SECRET_ENV_BIN CZ_SECRET_NODE_BIN CZ_SECRET_TRUSTED_READY/,
  );
  // CZ-035-B (6.12M): identity evidence is mandatory. Every function that turns
  // an effective uid into a trust decision must validate it, and the ownership
  // comparison must not be skipped when the uid is empty.
  for (const name of [
    'cz_trusted_dir_mode_is_safe',
    'cz_mode_of_path_is_safe',
    'cz_inspect_trusted_dir',
    'cz_trusted_chain_is_safe',
    'cz_validation_tool_is_trusted',
  ]) {
    assert.match(functionBody(loader, name), /\*\[!0-9\]\*/, `${name}: the effective uid must be validated`);
  }
  assert.doesNotMatch(
    functionBody(loader, 'cz_trusted_dir_mode_is_safe'),
    /\[ -n "\$_cz_self" \]/,
    'an empty uid must not skip the ownership comparison',
  );
  assert.doesNotMatch(functionBody(loader, 'cz_run_secret_reader'), /\bcommand -v\b/);
  assert.match(functionBody(loader, 'cz_export_secret_fds'), /export "\$_cz_fd_name=\$_cz_fd"/);
  assert.match(loader, /cz_resolve_path\(\)/);
  assert.match(loader, /cz_resolve_trusted_path\(\)/);
  assert.match(loader, /cz_resolve_executable\(\)/);
  assert.match(functionBody(loader, 'cz_resolve_executable'), /cz_resolve_trusted_path/);
  // The working directory is never a candidate for the reader.
  assert.doesNotMatch(loader, /\$PWD\/backend\/scripts\/read-secret-value\.js/);
  // The reader is exec'd so the command-substitution shell BECOMES the reader:
  // exactly one process carries the descriptor while it runs.
  assert.match(functionBody(loader, 'cz_run_secret_reader'), /exec "\$_cz_env_bin" -i "\$@"/);
  // The inline sentinel is gone; only the reader emits it (H-1 / 6.12H).
  assert.doesNotMatch(loader, /printf x; exit/);
  assert.match(loader, /CZ_SECRET_TRUSTED_BIN_DEFAULT=/);
  assert.match(loader, /cz_validate_trusted_dir\(\)/);
  const readerSource = readFileSync(join(ROOT, 'backend/scripts/read-secret-value.js'), 'utf8');
  assert.match(readerSource, /process\.stdout\.write\('x'\)/);

  // The only substitution allowed in the loader's descriptor reads is the
  // reader invocation itself.
  for (const name of ['cz_read_inherited_descriptor', 'cz_load_file_secret']) {
    const body = functionBody(loader, name);
    const substitutions = body.match(/\$\([^)]*/g) ?? [];
    assert.equal(substitutions.length, 1, `${name}: unexpected command substitution`);
    assert.match(substitutions[0], /cz_run_secret_reader/, `${name}: only the reader may fork`);
  }
});

test('static: the pre-load prologue starts no child process', () => {
  const codeOnly = (source) =>
    source
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
  const externalCommand =
    /^\s*(date|dirname|mkdir|tee|sed|gzip|find|node|env|cat|pwd|ps|cut|stat|du|wc|tr|head|tail|rm|cp|mv|ls|chmod|ln)\b/m;
  for (const rel of ['backend/scripts/backup.sh', 'scripts/backup.sh', 'scripts/backup-cron.sh']) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    const loadAt = text.indexOf('cz_load_file_secret');
    assert.ok(loadAt > 0, `${rel}: missing secret load`);
    const preLoad = codeOnly(text.slice(0, loadAt));
    assert.doesNotMatch(preLoad, /\$\(/, `${rel}: command substitution before the secret is loaded`);
    assert.doesNotMatch(preLoad, /`/, `${rel}: backtick substitution before the secret is loaded`);
    assert.doesNotMatch(preLoad, externalCommand, `${rel}: external helper before the secret is loaded`);

    const closeAt = text.indexOf('cz_mysql_credentials_close_pending_secret');
    const cliAt = text.indexOf('CZ_MYSQL_CLI=');
    const dateAt = text.indexOf('TIMESTAMP=$(date');
    const mkdirAt = text.indexOf('mkdir -p');
    assert.ok(closeAt > loadAt, `${rel}: the descriptor must be closed after loading`);
    assert.ok(closeAt < cliAt, `${rel}: CZ_MYSQL_CLI is resolved before the descriptor is closed`);
    assert.ok(closeAt < dateAt, `${rel}: date runs before the descriptor is closed`);
    assert.ok(closeAt < mkdirAt, `${rel}: mkdir runs before the descriptor is closed`);
  }

  // The reader resolution inside the loader must not fork either: it runs while
  // the pending descriptor is still open.
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  assert.match(loader, /cz_resolve_secret_reader\(\)/);
  assert.doesNotMatch(loader, /\$\(cz_find_secret_reader/, 'reader resolution must not fork');
  assert.doesNotMatch(loader, /\$\(cz_required_mode/, 'mode detection must not fork');
});

// ── Test A: isolation primitive closes the descriptors it does not need ─────

test('A: hold_secrets closes unrelated descriptors and keeps the pending one', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const pendingFile = join(ws.root, 'pending.secret');
  const otherFile = join(ws.root, 'other.secret');
  writeFileSync(pendingFile, 'pending-descriptor-value\n');
  writeFileSync(otherFile, 'unrelated-descriptor-value\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
exec 3< ${q(sh(pendingFile))}
exec 4< ${q(sh(otherFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_SECRET_FD_SESSION_SECRET=4
export CZ_SECRET_FD_MYSQL_PWD=3
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'SHELL_FD3=%s\\n' "$( ( : <&3 ) 2>/dev/null && echo open || echo closed )"
printf 'SHELL_FD4=%s\\n' "$( ( : <&4 ) 2>/dev/null && echo open || echo closed )"
sh -c 'if ( : <&3 ) 2>/dev/null; then echo CHILD_FD3=open; else echo CHILD_FD3=closed; fi
if ( : <&4 ) 2>/dev/null; then echo CHILD_FD4=open; else echo CHILD_FD4=closed; fi'
printf 'VAR_PENDING=%s\\n' "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"
printf 'VAR_UNRELATED=%s\\n' "\${CZ_SECRET_FD_SESSION_SECRET-<unset>}"
printf 'VAR_COLLIDING=%s\\n' "\${CZ_SECRET_FD_MYSQL_PWD-<unset>}"
`,
    );
    assert.equal(result.status, 0, result.stderr);
    // The pending descriptor is still owned by the shell and reachable by the
    // reader; the unrelated one is closed, so no helper can open it. A
    // duplicated value for another key must not close the pending descriptor.
    assert.match(result.stdout, /^SHELL_FD3=open$/m);
    assert.match(result.stdout, /^SHELL_FD4=closed$/m);
    assert.match(result.stdout, /^CHILD_FD4=closed$/m, 'unrelated descriptor must not be inherited');
    assert.match(result.stdout, /^VAR_PENDING=3$/m);
    assert.match(result.stdout, /^VAR_UNRELATED=<unset>$/m);
    assert.match(result.stdout, /^VAR_COLLIDING=<unset>$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('A2: the real loader consumes the pending descriptor, then it is closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const pendingFile = join(ws.root, 'pending.secret');
  writeFileSync(pendingFile, 'fd-db-password\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(pendingFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
cz_load_file_secret DB_PASSWORD
cz_mysql_credentials_close_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"
printf 'VAR=%s\\n' "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"
printf 'PENDING=[%s]\\n' "$CZ_MYSQL_PENDING_SECRETS"
sh -c 'if ( : <&3 ) 2>/dev/null; then echo AFTER_FD3=open; else echo AFTER_FD3=closed; fi
if ( : <&4 ) 2>/dev/null; then echo AFTER_FD4=open; else echo AFTER_FD4=closed; fi'
`,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^VALUE=fd-db-password$/m, 'the shell keeps the loaded value');
    assert.match(result.stdout, /^VAR=<unset>$/m, 'the descriptor variable is gone');
    assert.match(result.stdout, /^PENDING=\[\s*\]$/m, 'the pending registration is gone');
    assert.match(result.stdout, /^AFTER_FD3=closed$/m, 'the consumed descriptor is closed');
    assert.match(result.stdout, /^AFTER_FD4=closed$/m);

    const reader = readLog(ws, 'reader');
    assert.match(reader, /^FD3=open$/m, 'the reader received the pending descriptor');
    assert.match(reader, /^FD4=closed$/m, 'the reader did not receive unrelated descriptors');
    assert.match(reader, /--fd 3 DB_PASSWORD/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test B: the intended reader, and only it, sees the pending descriptor ───

test('B: the real reader can read the pending descriptor and nothing else', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const readerLog = join(ws.obs, 'reader.log');
  const pendingFile = join(ws.root, 'pending.secret');
  const otherFile = join(ws.root, 'other.secret');
  writeFileSync(pendingFile, 'reader-only-value\n');
  writeFileSync(otherFile, 'must-not-be-read\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(pendingFile))}
exec 4< ${q(sh(otherFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_SECRET_FD_SESSION_SECRET=4
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export CZ_SECRET_ENFORCE_ROOT_OWNER=1
export SESSION_SECRET='dummy-session'
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
cz_load_file_secret DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"
`,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^VALUE=reader-only-value$/m);

    const reader = readFileSync(readerLog, 'utf8');
    assert.match(reader, /^FD3=open$/m);
    assert.match(reader, /^FD4=closed$/m, 'the reader must not inherit unrelated descriptors');
    assert.match(reader, /^CZ_SECRET_ENFORCE_ROOT_OWNER=1$/m);
    assertNoManagedSecrets(reader, 'secret reader');
    assert.doesNotMatch(reader, /must-not-be-read/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test C: /proc/self/fd evidence (Linux only) ─────────────────────────────

test('C: /proc/self/fd proves the descriptor reaches only the reader', { skip: SKIP_PROC }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'secret.fd');
  const otherFile = join(ws.root, 'other.fd');
  writeFileSync(secretFile, 'proc-value\n');
  writeFileSync(otherFile, 'other-value\n');
  try {
    const result = runScriptWithFds(
      ws,
      'scripts/backup.sh',
      ['--output', join(ws.repo, 'backups')],
      {
        ...requiredModeSecrets(),
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: sh(ws.secrets),
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        CZ_SECRET_FD_SESSION_SECRET: '4',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      [[3, secretFile], [4, otherFile]],
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const reader = readLog(ws, 'reader');
    const selfFds = reader.split('SELF_FDS:')[1]?.split('PARENT_FDS:')[0] ?? '';
    const parentFds = reader.split('PARENT_FDS:')[1] ?? '';

    // The reader (which is the exec'd command-substitution shell) sees the
    // pending descriptor and not the unrelated one.
    assert.match(selfFds, /3 -> \/.*secret\.fd/, 'the reader sees the pending descriptor');
    assert.doesNotMatch(selfFds, /other\.fd/, 'the reader must not see unrelated descriptors');

    // The owning backup shell still holds the descriptor it hands over, and
    // never the unrelated one (it was closed by hold_secrets).
    assert.match(parentFds, /secret\.fd/, 'the owning shell holds the descriptor');
    assert.doesNotMatch(parentFds, /other\.fd/, 'the unrelated descriptor is closed');

    for (const later of ['cli', 'mysqldump']) {
      const log = readLog(ws, later);
      assert.doesNotMatch(log, /secret\.fd/, `${later} must not see the consumed descriptor`);
      assert.doesNotMatch(log, /other\.fd/, `${later} must not see the unrelated descriptor`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test D: closure after successful loading ────────────────────────────────

test('D: closing is idempotent and the value stays usable', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const pendingFile = join(ws.root, 'pending.secret');
  writeFileSync(pendingFile, 'closed-value\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(pendingFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
cz_load_file_secret DB_PASSWORD
cz_mysql_credentials_close_pending_secret DB_PASSWORD
cz_mysql_credentials_close_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"
sh -c 'if ( : <&3 ) 2>/dev/null; then echo FD3=open; else echo FD3=closed; fi'
sh -c 'env' | grep '^DB_PASSWORD=' || printf 'CHILD_VALUE=none\\n'
`,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^VALUE=closed-value$/m);
    assert.match(result.stdout, /^FD3=closed$/m);
    assert.match(result.stdout, /^CHILD_VALUE=none$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test E: negative cases ──────────────────────────────────────────────────

test('E1: a missing descriptor with an unreadable secret fails closed', { skip: SKIP }, () => {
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
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.match(result.stderr, /is missing/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('E2: an invalid descriptor fails without a path fallback', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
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
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.doesNotMatch(readLog(ws, 'reader'), /\.js\s+\//, 'no path read may happen');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('E3: a closed descriptor fails closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export CZ_SECRET_FD_DB_PASSWORD=7
cz_load_file_secret DB_PASSWORD
printf 'LOADED=%s\\n' "\${DB_PASSWORD-<unset>}"
`,
    );
    assert.notEqual(result.status, 0, 'a closed descriptor must abort');
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.match(readLog(ws, 'reader'), /^FD3=/m, 'the reader still ran and rejected the descriptor');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('E4: a descriptor pointing at an unrelated file fails closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const otherFile = join(ws.root, 'other.secret');
  writeFileSync(otherFile, 'not-the-secret\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 5< ${q(sh(otherFile))}
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
export CZ_SECRET_FD_DB_PASSWORD=5
cz_load_file_secret DB_PASSWORD
printf 'LOADED=%s\\n' "\${DB_PASSWORD-<unset>}"
`,
    );
    // The shim rejects fd 5 exactly where secret-file.js would reject a
    // descriptor whose kernel path is not the expected secret.
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /^LOADED=/m);
    assert.doesNotMatch(readLog(ws, 'reader'), /not-the-secret/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('E5: a descriptor for an unregistered secret is closed and unusable', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const otherFile = join(ws.root, 'other.secret');
  writeFileSync(otherFile, 'unregistered\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
exec 4< ${q(sh(otherFile))}
export CZ_SECRET_FD_SESSION_SECRET=4
cz_mysql_credentials_pending_secret DB_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD
printf 'VAR=%s\\n' "\${CZ_SECRET_FD_SESSION_SECRET-<unset>}"
sh -c 'if ( : <&4 ) 2>/dev/null; then echo FD4=open; else echo FD4=closed; fi'
`,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^VAR=<unset>$/m);
    assert.match(result.stdout, /^FD4=closed$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('E6: multiple pending descriptors survive until each is closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const firstFile = join(ws.root, 'first.secret');
  const secondFile = join(ws.root, 'second.secret');
  writeFileSync(firstFile, 'first-value\n');
  writeFileSync(secondFile, 'second-value\n');
  try {
    const result = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/mysql-credentials.sh')))}
. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(firstFile))}
exec 4< ${q(sh(secondFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_SECRET_FD_DB_BACKUP_PASSWORD=4
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_mysql_credentials_pending_secret DB_PASSWORD DB_BACKUP_PASSWORD
cz_mysql_credentials_hold_secrets DB_PASSWORD DB_BACKUP_PASSWORD
printf 'BOTH=%s,%s\\n' "\${CZ_SECRET_FD_DB_PASSWORD-}" "\${CZ_SECRET_FD_DB_BACKUP_PASSWORD-}"
cz_load_file_secret DB_PASSWORD
cz_mysql_credentials_close_pending_secret DB_PASSWORD
printf 'AFTER_CLOSE_FIRST=%s\\n' "$( ( : <&3 ) 2>/dev/null && echo open || echo closed )"
printf 'AFTER_CLOSE_SECOND=%s\\n' "$( ( : <&4 ) 2>/dev/null && echo open || echo closed )"
printf 'REMAINING=[%s]\\n' "$CZ_MYSQL_PENDING_SECRETS"
cz_load_file_secret DB_BACKUP_PASSWORD
cz_mysql_credentials_close_pending_secret DB_BACKUP_PASSWORD
printf 'FIRST=%s SECOND=%s\\n' "$DB_PASSWORD" "$DB_BACKUP_PASSWORD"
`,
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^BOTH=3,4$/m);
    assert.match(result.stdout, /^AFTER_CLOSE_FIRST=closed$/m);
    assert.match(result.stdout, /^AFTER_CLOSE_SECOND=open$/m, 'the second pending descriptor stays open');
    assert.match(result.stdout, /^REMAINING=\[\s*DB_BACKUP_PASSWORD\s*\]$/m);
    assert.match(result.stdout, /^FIRST=first-value SECOND=second-value$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── Test F: the real backup scripts ─────────────────────────────────────────

for (const scenario of [
  {
    name: 'backend/scripts/backup.sh',
    script: 'backend/scripts/backup.sh',
    args: () => [],
    secretFile: 'db_password',
    env: () => ({}),
    fdEnv: (ws) => ({ CZ_SECRET_FD_DB_PASSWORD: '3', CZ_SECRET_FD_SESSION_SECRET: '4' }),
  },
  {
    name: 'scripts/backup.sh',
    script: 'scripts/backup.sh',
    args: (ws) => ['--output', join(ws.repo, 'backups')],
    secretFile: 'db_backup_password',
    env: () => ({}),
    fdEnv: () => ({ CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3', CZ_SECRET_FD_SESSION_SECRET: '4' }),
  },
  {
    name: 'scripts/backup-cron.sh',
    script: 'scripts/backup-cron.sh',
    args: () => [],
    secretFile: 'db_backup_password',
    env: (ws) => ({ COURTZON_DIR: sh(ws.repo) }),
    fdEnv: () => ({ CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3', CZ_SECRET_FD_SESSION_SECRET: '4' }),
  },
]) {
  test(`F: ${scenario.name} isolates descriptors across the workflow`, { skip: SKIP }, () => {
    const ws = makeWorkspace();
    installNodeShim(ws);
    installDumpShim(ws);
    const secretFile = join(ws.root, 'secret.fd');
    const otherFile = join(ws.root, 'other.fd');
    writeFileSync(secretFile, 'fd-backup-password\n');
    writeFileSync(otherFile, 'unrelated-descriptor\n');
    try {
      const result = runScriptWithFds(
        ws,
        scenario.script,
        scenario.args(ws),
        {
          ...requiredModeSecrets(),
          ...scenario.env(ws),
          ...scenario.fdEnv(ws),
          CZ_REQUIRE_FILE_SECRETS: '1',
          COURTZON_SECRET_ROOT: sh(ws.secrets),
          CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
          DB_HOST: '127.0.0.1',
          DB_PORT: '3306',
          DB_NAME: 'courtzon_test',
        },
        [[3, secretFile], [4, otherFile]],
      );
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

      // The reader is the first and only child that runs while the pending
      // descriptor is open.
      const sequence = readFileSync(join(ws.obs, 'sequence.log'), 'utf8').trim().split('\n');
      assert.equal(sequence[0], 'reader', 'the secret reader must be the first child process');

      const reader = readLog(ws, 'reader');
      assert.match(reader, /^FD3=open$/m, 'the reader must receive the pending descriptor');
      assert.match(reader, /^FD4=closed$/m, 'unrelated descriptors must be closed before the reader');
      assertNoManagedSecrets(reader, `${scenario.name} -> reader`);

      const cli = readLog(ws, 'cli');
      assert.match(cli, /^FD3=closed$/m, 'the descriptor must be closed before the option-file helper');
      assert.match(cli, /^FD4=closed$/m);
      assertNoManagedSecrets(cli, `${scenario.name} -> cli`);

      const dump = readLog(ws, 'mysqldump');
      assert.match(dump, /^FD3=closed$/m, 'the descriptor must be closed before mysqldump');
      assert.match(dump, /^FD4=closed$/m);
      assert.match(dump, /--defaults-extra-file=/);
      assertNoManagedSecrets(dump, `${scenario.name} -> mysqldump`);

      assert.equal(readFileSync(join(ws.obs, 'password.stdin'), 'utf8'), 'fd-backup-password');
      const archives = readdirSync(join(ws.repo, 'backups')).filter((name) => name.endsWith('.sql.gz'));
      assert.equal(archives.length, 1);
      const content = gunzipSync(readFileSync(join(ws.repo, 'backups', archives[0]))).toString('utf8');
      assert.match(content, /CREATE TABLE t \(id INT\);/);
      assertNoOptionDirs(ws);
    } finally {
      rmSync(ws.root, { recursive: true, force: true });
    }
  });
}

// ── Test F2: local mode closes the descriptor immediately ───────────────────

test('F2: local mode closes an inherited descriptor before any helper', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'secret.fd');
  writeFileSync(secretFile, 'unused-local-value\n');
  try {
    const result = runScriptWithFds(
      ws,
      'scripts/backup.sh',
      ['--output', join(ws.repo, 'backups')],
      {
        DB_BACKUP_PASSWORD: 'local-db-password',
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      [[3, secretFile]],
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    // Required mode is off, so the descriptor is never pending: the isolation
    // step closes it before the first helper exists.
    assert.match(readLog(ws, 'cli'), /^FD3=closed$/m);
    assert.match(readLog(ws, 'mysqldump'), /^FD3=closed$/m);
    assert.equal(readFileSync(join(ws.obs, 'password.stdin'), 'utf8'), 'local-db-password');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── H-1: byte-exact secret preservation ─────────────────────────────────────

const H1_CASES = [
  ['hello', 'hello', '68656c6c6f'],
  ['helloX', 'helloX', '68656c6c6f58'],
  ['x', 'x', '78'],
  ['password-ending-in-x', 'password-ending-in-x', Buffer.from('password-ending-in-x').toString('hex')],
  ['trailing space', 'trail ', Buffer.from('trail ').toString('hex')],
  ['single trailing LF', 'abc\n', '616263'],
  ['double trailing LF', 'abc\n\n', '6162630a'],
];

const HEX_PROBE = `printf 'HEX='; printf '%s' "$DB_PASSWORD" | od -An -v -tx1 | tr -d '[:space:]'; printf '\\n'`;

test('H-1: the secret bytes survive both reader paths', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  try {
    for (const [label, payload, hex] of H1_CASES) {
      const file = join(ws.root, `secret-${label.replace(/\W+/g, '-')}`);
      writeFileSync(file, payload);

      const pathRun = runSnippet(
        ws,
        `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export DB_PASSWORD_FILE=${q(sh(file))}
cz_load_file_secret DB_PASSWORD
${HEX_PROBE}`,
      );
      assert.equal(pathRun.status, 0, `${label} (path): ${pathRun.stderr}`);
      assert.match(pathRun.stdout, new RegExp(`^HEX=${hex}$`, 'm'), `path branch: ${label}`);

      const fdRun = runSnippet(
        ws,
        `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(file))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
${HEX_PROBE}`,
      );
      assert.equal(fdRun.status, 0, `${label} (fd): ${fdRun.stderr}`);
      assert.match(fdRun.stdout, new RegExp(`^HEX=${hex}$`, 'm'), `fd branch: ${label}`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('H-1: invalid input and reader failures cannot load a secret', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  try {
    // The real validator rejects these; the shell layer must not mask it.
    for (const [label, payload] of [
      ['empty', ''],
      ['whitespace only', '   \n'],
      ['carriage return', 'abc\r\n'],
    ]) {
      const file = join(ws.root, `bad-${label.replace(/\W+/g, '-')}`);
      writeFileSync(file, payload);
      const real = spawnSync(
        process.execPath,
        [join(ROOT, 'backend/scripts/read-secret-value.js'), file, 'DB_PASSWORD', '', '0'],
        { encoding: 'utf8', timeout: 20000 },
      );
      assert.notEqual(real.status, 0, `${label}: the real validator must reject it`);
    }

    // A reader that exits non-zero must abort the load, not yield a value.
    writeFileSync(join(ws.obs, 'reader-fail'), '1');
    const file = join(ws.root, 'secret-fail');
    writeFileSync(file, 'hello');
    const run = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export DB_PASSWORD_FILE=${q(sh(file))}
cz_load_file_secret DB_PASSWORD
printf 'LOADED\\n'`,
    );
    assert.notEqual(run.status, 0, 'a failing reader must abort');
    assert.doesNotMatch(run.stdout, /^LOADED$/m);
    assert.doesNotMatch(run.stdout, /^HEX=/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-1: the reader is never taken from the working directory ───────────────

test('M-1: a reader planted in the working directory is never selected', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const evil = join(ws.root, 'evil');
  mkdirSync(join(evil, 'backend', 'scripts'), { recursive: true });
  const planted = join(evil, 'backend', 'scripts', 'read-secret-value.js');
  writeFileSync(planted, '// planted reader\n');
  const secretFile = join(ws.root, 'secret');
  writeFileSync(secretFile, 'm1-value\n');
  try {
    const result = spawnSync(
      SHELL,
      [
        '-c',
        `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"`,
        sh(join(ws.repo, 'backend/scripts/probe.sh')),
      ],
      { cwd: evil, env: scriptEnv(ws, {}), encoding: 'utf8', timeout: 30000 },
    );
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /^VALUE=m1-value$/m);

    const log = readLog(ws, 'reader');
    assert.equal(log.includes(sh(planted)), false, 'the planted reader must never be used');
    const scriptReader = sh(join(ws.repo, 'backend/scripts/read-secret-value.js'));
    const deployedReader = '/app/scripts/read-secret-value.js';
    assert.equal(
      log.includes(scriptReader) || (existsSync(deployedReader) && log.includes(deployedReader)),
      true,
      'a fixed deployment or script-derived reader must be used',
    );
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-2: required mode never executes env/node from PATH ────────────────────

test('M-2: required mode ignores a poisoned PATH for env and node', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const poison = join(ws.root, 'poison');
  mkdirSync(poison);
  const poisonLog = join(ws.obs, 'poison.log');
  for (const name of ['env', 'node']) {
    writeShim(
      join(poison, name),
      `#!/bin/sh\nprintf '%s\\n' '${name}' >> ${q(sh(poisonLog))}\nexit 1\n`,
    );
  }
  const secretFile = join(ws.root, 'secret');
  writeFileSync(secretFile, 'trusted-value\n');
  const snippet = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
printf 'VALUE=%s\\n' "$DB_PASSWORD"`;
  const run = (extra) =>
    spawnSync(SHELL, ['-c', snippet, sh(join(ws.repo, 'backend/scripts/probe.sh'))], {
      cwd: ws.repo,
      env: scriptEnv(ws, {
        PATH: `${sh(poison)}:${process.env.PATH ?? ''}`,
        ...extra,
      }),
      encoding: 'utf8',
      timeout: 30000,
    });
  try {
    const ok = run({ CZ_SECRET_TRUSTED_BIN: `${sh(ws.bin)}:/usr/bin:/bin` });
    assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
    assert.match(ok.stdout, /^VALUE=trusted-value$/m);
    assert.equal(existsSync(poisonLog), false, 'the poisoned PATH binaries must not run');

    // CZ-035-B (6.12J): a child without prepared executables fails closed and
    // never falls back to PATH - the descriptor is already open, so no
    // directory search or mode-less judgement is allowed.
    const unprepared = run({ CZ_SECRET_TRUSTED_READY: '' });
    assert.notEqual(unprepared.status, 0, 'an unprepared child must fail closed');
    assert.doesNotMatch(unprepared.stdout, /^VALUE=/m);
    assert.match(unprepared.stderr, /no trusted executables were prepared/);
    assert.equal(existsSync(poisonLog), false, 'no PATH fallback is allowed');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── H-1: the reader's output contract ───────────────────────────────────────

test('H-1: the real reader emits the value plus exactly one sentinel', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const file = join(ws.root, 'contract.secret');
  try {
    for (const [payload, expected] of [
      ['abc\n', 'abcx'],
      ['abc\n\n', 'abc\nx'],
      ['abcx', 'abcxx'],
      ['abc ', 'abc x'],
    ]) {
      writeFileSync(file, payload);
      const run = spawnSync(
        process.execPath,
        [join(ROOT, 'backend/scripts/read-secret-value.js'), file, 'DB_PASSWORD', '', '0'],
        { encoding: 'utf8', timeout: 20000 },
      );
      assert.equal(run.status, 0, `${JSON.stringify(payload)}: ${run.stderr}`);
      assert.equal(run.stdout, expected, `reader contract for ${JSON.stringify(payload)}`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-2: trusted-directory override validation ──────────────────────────────

test('M-2b: an unsafe CZ_SECRET_TRUSTED_BIN is rejected', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  // Parent-side test: no descriptor is inherited, so the list is validated and
  // nothing may be prepared from it.
  const snippet = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
printf 'TRUSTED=[%s]\\n' "\${CZ_SECRET_TRUSTED_BIN:-}"
printf 'STRENGTH=[%s]\\n' "\${CZ_SECRET_TRUSTED_STRENGTH:-}"
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi`;
  try {
    for (const [label, value] of [
      ['relative path', 'backend/scripts'],
      ['relative with dots', './bin'],
      ['current directory', '.'],
      ['filesystem root', '/'],
      ['parent traversal', '/usr/../tmp'],
      ['trailing parent', '/tmp/..'],
      ['empty value', ''],
      ['not a directory', sh(join(ws.bin, 'node'))],
    ]) {
      const run = runSnippet(ws, snippet, { CZ_SECRET_TRUSTED_BIN: value, CZ_SECRET_TRUSTED_READY: '' });
      assert.equal(run.status, 0, `${label}: ${run.stderr}`);
      assert.match(run.stdout, /^TRUSTED=\[\]$/m, `${label}: the unsafe list must be cleared`);
      assert.match(run.stdout, /^STRENGTH=\[none\]$/m, `${label}: no evidence may be claimed`);
      assert.match(run.stdout, /^PREPARE_FAILED$/m, `${label}: nothing may be prepared`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-2c: a writable, non-owned trusted directory is rejected', { skip: SKIP_PROC }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'secret');
  writeFileSync(secretFile, 'abc\n');
  // On Linux /tmp is world-writable and root-owned, so an override pointing at
  // it must be refused and the planted binaries must never run.
  const envPath = '/tmp/env';
  const nodePath = '/tmp/node';
  const marker = join(ws.obs, 'tmp-poison.log');
  if (existsSync(envPath) || existsSync(nodePath)) {
    rmSync(ws.root, { recursive: true, force: true });
    return; // never clobber foreign files
  }
  writeShim(envPath, `#!/bin/sh\nprintf 'env' >> ${q(sh(marker))}\nexit 1\n`);
  writeShim(nodePath, `#!/bin/sh\nprintf 'node' >> ${q(sh(marker))}\nexit 1\n`);
  try {
    const run = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
printf 'LOADED\\n'`,
      { CZ_SECRET_TRUSTED_BIN: '/tmp', CZ_SECRET_TRUSTED_READY: '' },
    );
    assert.notEqual(run.status, 0, 'an unsafe override must fail closed');
    assert.doesNotMatch(run.stdout, /^LOADED$/m);
    assert.equal(existsSync(marker), false, 'planted /tmp binaries must not run');
  } finally {
    rmSync(envPath, { force: true });
    rmSync(nodePath, { force: true });
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-3: trusted-directory owner/mode policy ────────────────────────────────

// The policy function is the real implementation; only the platform probe is
// replaced here, because MSYS emulates POSIX modes. Linux integration for real
// directories is M-6.
test('M-3: the trusted-directory policy rejects group/world-writable and foreign owners', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const cases = [
    ['root-owned 755', '0', '755', '1000', 'safe'],
    ['self-owned 755', '1000', '755', '1000', 'safe'],
    ['leading-zero 0755', '0', '0755', '1000', 'safe'],
    ['setgid 2755', '0', '2755', '1000', 'safe'],
    ['group-writable 770', '1000', '770', '1000', 'unsafe'],
    ['group-writable 775', '1000', '775', '1000', 'unsafe'],
    ['world-writable 777', '1000', '777', '1000', 'unsafe'],
    ['sticky world-writable 1777', '0', '1777', '1000', 'unsafe'],
    ['foreign owner 755', '1000', '755', '1001', 'unsafe'],
    ['foreign owner and writable', '0', '1777', '0', 'unsafe'],
    ['malformed mode', '0', '7x5', '1000', 'unsafe'],
    ['missing mode', '0', '', '1000', 'unsafe'],
    ['non-numeric owner', 'root', '755', '1000', 'unsafe'],
    ['missing owner', '', '755', '1000', 'unsafe'],
  ];
  const script = [
    `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}`,
    ...cases.map(
      ([label, owner, mode, self]) => `if cz_trusted_dir_mode_is_safe ${q(owner)} ${q(mode)} ${q(self)}; then
  printf 'RESULT %s safe\\n' ${q(label)}
else
  printf 'RESULT %s unsafe\\n' ${q(label)}
fi`,
    ),
  ].join('\n');
  try {
    const run = runSnippet(ws, script);
    assert.equal(run.status, 0, run.stderr);
    for (const [label, , , , expected] of cases) {
      assert.match(run.stdout, new RegExp(`^RESULT ${label} ${expected}$`, 'm'), `${label}: ${run.stdout}`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// The fork-free descriptor probe is what keeps the stat(1) tier from running
// while a pending descriptor is open. It reads the environment only.
test('M-3b: an inherited descriptor is detected without forking', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
if cz_has_inherited_secret_fd; then printf 'FD=1\\n'; else printf 'FD=0\\n'; fi`;
  try {
    const clean = runSnippet(ws, script);
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /^FD=0$/m, 'no descriptor variable: nothing inherited');

    const inherited = runSnippet(ws, script, { CZ_SECRET_FD_DB_PASSWORD: '3' });
    assert.equal(inherited.status, 0, inherited.stderr);
    assert.match(inherited.stdout, /^FD=1$/m, 'an inherited descriptor variable must be detected');

    // Structural rejection still happens first when a descriptor is inherited.
    // CZ-035-B (6.12J): with a descriptor in hand the list is neither validated
    // nor used, and preparation is refused outright, so the child cannot
    // acquire mode-less evidence after the handoff.
    const deferred = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
printf 'STRENGTH=[%s]\\n' "\${CZ_SECRET_TRUSTED_STRENGTH:-}"
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi
if cz_resolve_reader_executables; then printf 'RESOLVED\\n'; else printf 'RESOLVE_FAILED\\n'; fi`,
      { CZ_SECRET_FD_DB_PASSWORD: '3', CZ_SECRET_TRUSTED_BIN: 'backend/scripts', CZ_SECRET_TRUSTED_READY: '' },
    );
    assert.equal(deferred.status, 0, deferred.stderr);
    assert.match(deferred.stdout, /^STRENGTH=\[deferred\]$/m, 'the list must be marked unusable');
    assert.match(deferred.stdout, /^PREPARE_FAILED$/m, 'preparation after the handoff must be refused');
    assert.match(deferred.stderr, /must be prepared before the secret descriptor handoff/);
    assert.match(deferred.stdout, /^RESOLVE_FAILED$/m, 'no executables may be chosen without preparation');
    assert.match(deferred.stderr, /no trusted executables were prepared/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-4: the compiled-in defaults are covered by the policy ─────────────────

test('M-4: the default trusted directories are the documented set and are validated', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const loader = readFileSync(join(ws.repo, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  // Static: the default is the compiled-in constant, not PATH and not the cwd.
  assert.match(loader, /CZ_SECRET_TRUSTED_BIN_DEFAULT='\/usr\/local\/bin:\/usr\/bin:\/bin'/);
  assert.doesNotMatch(loader, /CZ_SECRET_TRUSTED_BIN=\$PATH/);
  // Static: both the override and the defaults branches are validated, and both
  // are gated on the platform reporting real POSIX modes and on no pending
  // descriptor being inherited.
  const sourceAt = loader.indexOf("if [ -n \"${CZ_SECRET_TRUSTED_BIN+set}\" ]; then");
  assert.ok(sourceAt > 0, 'trusted-bin initialisation not found');
  const initBlock = loader.slice(sourceAt, loader.indexOf('cz_resolve_trusted_path() {', sourceAt));
  assert.match(initBlock, /cz_validate_trusted_dir "\$_cz_dir"/);
  assert.match(initBlock, /cz_inspect_trusted_dir "\$_cz_dir"/);
  // Static: the strength marker records what evidence exists, and the validator
  // refuses a descriptor-bearing call on a real-mode platform before it could
  // fork stat(1) with the descriptor open.
  assert.match(initBlock, /CZ_SECRET_TRUSTED_STRENGTH=deferred/);
  assert.match(initBlock, /CZ_SECRET_TRUSTED_STRENGTH=stat/);
  assert.match(initBlock, /CZ_SECRET_TRUSTED_STRENGTH=emulated/);
  const validator = functionBody(loader, 'cz_validate_trusted_dir');
  const platformAt = validator.indexOf('cz_platform_reports_posix_modes');
  const fdAt = validator.indexOf('cz_has_inherited_secret_fd');
  const statAt = validator.indexOf('cz_inspect_trusted_dir');
  assert.ok(platformAt > 0, 'the validator must consult the platform');
  assert.ok(fdAt > platformAt, 'the descriptor check must sit inside the real-mode branch');
  assert.ok(statAt > fdAt, 'stat(1) must only run after the descriptor check');

  // Behavioural: with no override the trusted list is exactly the default.
  const env = scriptEnv(ws);
  delete env.CZ_SECRET_TRUSTED_BIN;
  try {
    const run = spawnSync(
      SHELL,
      ['-c', `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}\nprintf 'TRUSTED=%s\\n' "$CZ_SECRET_TRUSTED_BIN"`, sh(join(ws.repo, 'backend/scripts/probe.sh'))],
      { cwd: ws.repo, env, encoding: 'utf8', timeout: 30000 },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^TRUSTED=\/usr\/local\/bin:\/usr\/bin:\/bin$/m, run.stdout);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-6: real directory modes (Linux) ───────────────────────────────────────

// Oracle for the documented policy: group/other write bits, or an owner that is
// neither root nor the effective user, disqualify a directory.
function modePolicySaysSafe(stats, selfUid) {
  const mode = stats.mode & 0o7777;
  if ((mode & 0o022) !== 0) return false;
  return stats.uid === 0 || (selfUid !== undefined && stats.uid === selfUid);
}

test('M-6: real directories are classified by owner and mode (Linux)', { skip: SKIP_PROC }, () => {
  const ws = makeWorkspace();
  const self = typeof process.getuid === 'function' ? process.getuid() : undefined;
  const make = (name, mode) => {
    const path = join(ws.root, name);
    mkdirSync(path);
    chmodSync(path, mode);
    return path;
  };
  const dirs = {
    safe700: make('safe700', 0o700),
    safe755: make('safe755', 0o755),
    group775: make('group775', 0o775),
    world777: make('world777', 0o777),
  };
  const linkTarget = make('linktarget', 0o755);
  const linkPath = join(ws.root, 'link755');
  symlinkSync(linkTarget, linkPath);

  const expectations = [
    ['safe700', dirs.safe700, modePolicySaysSafe(statSync(dirs.safe700), self)],
    ['safe755', dirs.safe755, modePolicySaysSafe(statSync(dirs.safe755), self)],
    ['group775', dirs.group775, modePolicySaysSafe(statSync(dirs.group775), self)],
    ['world777', dirs.world777, modePolicySaysSafe(statSync(dirs.world777), self)],
    // A symlink is never trusted, even when its target is safe.
    ['symlink', linkPath, false],
    // A root-owned, non-writable system directory is the accepted case.
    ['usr-bin', '/usr/bin', modePolicySaysSafe(statSync('/usr/bin'), self)],
    // /tmp is the canonical world-writable shared directory.
    ['tmp', '/tmp', modePolicySaysSafe(statSync('/tmp'), self)],
  ];
  const check = (path, label) => `if cz_validate_trusted_dir ${q(sh(path))}; then
  printf 'RESULT %s accepted\\n' ${q(label)}
else
  printf 'RESULT %s rejected\\n' ${q(label)}
fi`;
  const script = [
    `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}`,
    ...expectations.map(([label, path]) => check(path, label)),
    // CZ-035-B (6.12J): once a descriptor is inherited the stat(1) tier cannot
    // run without forking the descriptor into an unrelated child, so the answer
    // is "not trusted" instead of a builtin guess.
    `export CZ_SECRET_FD_DB_PASSWORD=3`,
    check(dirs.group775, 'group775-with-inherited-fd'),
  ].join('\n');
  try {
    const run = runSnippet(ws, script);
    assert.equal(run.status, 0, run.stderr);
    for (const [label, , expected] of expectations) {
      assert.match(
        run.stdout,
        new RegExp(`^RESULT ${label} ${expected ? 'accepted' : 'rejected'}$`, 'm'),
        `${label}: ${run.stdout}\n${run.stderr}`,
      );
    }
    // The weaker tier must not accept what it cannot inspect: with a descriptor
    // open on a real-mode platform the validator refuses the directory.
    assert.match(run.stdout, /^RESULT group775-with-inherited-fd rejected$/m, run.stdout);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-7: the initialised key lists cannot drift apart', () => {
  const loader = readFileSync(join(ROOT, 'backend/scripts/load-file-secrets.sh'), 'utf8');
  const forList = (name) => {
    const body = functionBody(loader, name);
    const match = /for _cz_\w+ in([\s\S]*?)\n\s*do\b/.exec(body);
    assert.ok(match, `${name}: for-list not found`);
    return match[1].replace(/\\/g, ' ').trim().split(/\s+/);
  };
  const probed = forList('cz_has_inherited_secret_fd');
  const exported = forList('cz_export_secret_fds');
  const loaded = forList('cz_load_file_secrets');
  assert.deepEqual(probed, exported, 'the descriptor probe and the handoff must list the same keys');
  assert.deepEqual(loaded, exported, 'the loader and the handoff must list the same keys');
  assert.ok(probed.includes('DB_PASSWORD'), 'DB_PASSWORD must be managed');
});

// ── M-8: parent-side preparation (6.12J) ────────────────────────────────────

test('M-8: preparation publishes absolute, validated executables for the child', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
printf 'STRENGTH=[%s]\\n' "\${CZ_SECRET_TRUSTED_STRENGTH:-}"
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi
printf 'READY=[%s]\\n' "\${CZ_SECRET_TRUSTED_READY:-}"
printf 'ENV=[%s]\\n' "\${CZ_SECRET_ENV_BIN:-}"
printf 'NODE=[%s]\\n' "\${CZ_SECRET_NODE_BIN:-}"
[ -x "\${CZ_SECRET_ENV_BIN:-}" ] && printf 'ENV_EXEC=1\\n' || printf 'ENV_EXEC=0\\n'
[ -x "\${CZ_SECRET_NODE_BIN:-}" ] && printf 'NODE_EXEC=1\\n' || printf 'NODE_EXEC=0\\n'`;
  try {
    const run = runSnippet(ws, script, { CZ_SECRET_TRUSTED_READY: '' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^PREPARED$/m, run.stderr);
    assert.match(run.stdout, /^READY=\[1\]$/m);
    const env = /^ENV=\[(.*)\]$/m.exec(run.stdout)?.[1] ?? '';
    const node = /^NODE=\[(.*)\]$/m.exec(run.stdout)?.[1] ?? '';
    // Absolute, correctly named, executable, and inside the trusted set.
    assert.match(env, /^\/.*\/env$/, `env path: ${env}`);
    assert.equal(node, `${sh(ws.bin)}/node`, `node path: ${node}`);
    assert.match(run.stdout, /^ENV_EXEC=1$/m);
    assert.match(run.stdout, /^NODE_EXEC=1$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-8b: preparation fails closed when the trusted set has no executables', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const emptyBin = join(ws.root, 'emptybin');
  mkdirSync(emptyBin);
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi
printf 'READY=[%s]\\n' "\${CZ_SECRET_TRUSTED_READY:-}"
printf 'NODE=[%s]\\n' "\${CZ_SECRET_NODE_BIN:-}"`;
  try {
    const run = runSnippet(ws, script, {
      CZ_SECRET_TRUSTED_BIN: sh(emptyBin),
      CZ_SECRET_TRUSTED_READY: '',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^PREPARE_FAILED$/m, run.stdout);
    assert.match(run.stdout, /^READY=\[\]$/m, 'nothing may be published');
    assert.match(run.stdout, /^NODE=\[\]$/m, 'no path may leak out');
    assert.match(run.stderr, /trusted env is not available|node is required/);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-9: preparation is refused once a descriptor is open', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'pending.secret');
  writeFileSync(secretFile, 'pending\n');
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi
if ( : <&3 ) 2>/dev/null; then printf 'FD3=open\\n'; else printf 'FD3=closed\\n'; fi`;
  try {
    const run = runSnippet(ws, script, { CZ_SECRET_TRUSTED_READY: '' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^PREPARE_FAILED$/m, run.stdout);
    assert.match(run.stderr, /must be prepared before the secret descriptor handoff/);
    // No fork happened, so the caller's descriptor is still usable.
    assert.match(run.stdout, /^FD3=open$/m);
    assert.equal(existsSync(join(ws.obs, 'sequence.log')), false, 'no child may run during preparation');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-10: a descriptor without prepared executables fails closed and never reads', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'pending.secret');
  writeFileSync(secretFile, 'pending-value\n');
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
printf 'LOADED\\n'
printf 'VALUE=[%s]\\n' "\${DB_PASSWORD:-}"`;
  try {
    const run = runSnippet(ws, script, { CZ_SECRET_TRUSTED_READY: '' });
    // The loader exits non-zero (fail closed) before anything is printed.
    assert.notEqual(run.status, 0, run.stdout);
    assert.doesNotMatch(run.stdout, /LOADED|VALUE=/);
    assert.match(run.stderr, /no trusted executables were prepared/);
    assert.equal(existsSync(join(ws.obs, 'sequence.log')), false, 'the reader must never start');
    assert.equal(existsSync(join(ws.obs, 'reader.log')), false, 'the reader must never see the descriptor');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

test('M-11: altered prepared executables are rejected without running', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const secretFile = join(ws.root, 'pending.secret');
  writeFileSync(secretFile, 'pending-value\n');
  const poison = join(ws.root, 'poison');
  mkdirSync(poison);
  const marker = join(ws.obs, 'poison-ran.log');
  for (const name of ['evil', 'node-not-exec']) {
    writeShim(join(poison, name), `#!/bin/sh\nprintf '%s\\n' '${name}' >> ${q(sh(marker))}\nexit 0\n`);
  }
  chmodSync(join(poison, 'node-not-exec'), 0o644);
  mkdirSync(join(poison, 'node'));
  const realEnv = '/usr/bin/env';
  const goodNode = join(ws.bin, 'node');
  const cases = [
    ['relative node', realEnv, 'bin/node'],
    ['node with parent traversal', realEnv, '/usr/bin/../bin/node'],
    ['node with wrong basename', realEnv, join(poison, 'evil')],
    ['node is a directory', realEnv, join(poison, 'node')],
    ['node is empty', realEnv, ''],
    ['env with wrong basename', '/bin/sh', goodNode],
  ];
  // MSYS emulates the executable bit, so "not executable" can only be asserted
  // where the platform reports real permissions.
  if (process.platform === 'linux') {
    cases.splice(3, 0, ['node is not executable', realEnv, join(poison, 'node-not-exec')]);
  }
  try {
    for (const [label, envBin, nodeBin] of cases) {
      const run = runSnippet(
        ws,
        `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD
printf 'LOADED\\n'
printf 'VALUE=[%s]\\n' "\${DB_PASSWORD:-}"`,
        { CZ_SECRET_TRUSTED_READY: '1', CZ_SECRET_ENV_BIN: envBin, CZ_SECRET_NODE_BIN: nodeBin },
      );
      assert.notEqual(run.status, 0, `${label}: ${run.stdout}`);
      assert.doesNotMatch(run.stdout, /LOADED|VALUE=/, `${label}: ${run.stdout}`);
      assert.match(run.stderr, /prepared trusted executables are unusable/, label);
      assert.equal(existsSync(marker), false, `${label}: the planted binary must not run`);
      assert.equal(existsSync(join(ws.obs, 'sequence.log')), false, `${label}: the reader must not start`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-12: executable-object inspection (6.12K) ──────────────────────────────

// Real function, real filesystem. On an emulated-mode platform the structural
// checks are real; the mode discrimination is M-13 (Linux only).
test('M-12: object inspection rejects structural escapes and ignores a poisoned PATH', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const poison = join(ws.root, 'poison');
  mkdirSync(poison);
  // A fake stat that would report every object as world-writable.
  writeShim(join(poison, 'stat'), `#!/bin/sh\nprintf '0 777\\n'\nexit 0\n`);
  writeShim(join(poison, 'readlink'), `#!/bin/sh\nexit 1\n`);
  const bin = sh(ws.bin);
  const script = [
    `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}`,
    `check() { if cz_inspect_executable_object "$1" "$2"; then printf 'RC=ok verdict=%s label=%s\\n' "\${cz_exe_verdict}" "$3"; else printf 'RC=fail label=%s\\n' "$3"; fi; }`,
    `check node ${q(`${bin}/node`)} good`,
    `check node ${q(bin)} directory`,
    `check node ${q('node')} relative`,
    `check node ${q(`${bin}/../bin/node`)} traversal`,
    `check node ${q(`${bin}/absent`)} missing`,
    `if cz_find_validation_tool stat; then printf 'STAT_TOOL=%s\\n' "$cz_validation_tool_path"; fi`,
    `if cz_find_validation_tool readlink; then printf 'READLINK_TOOL=%s\\n' "$cz_validation_tool_path"; fi`,
  ].join('\n');
  try {
    const run = runSnippet(ws, script, { PATH: `${sh(poison)}:${process.env.PATH ?? ''}` });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^RC=ok verdict=ok label=good$/m, run.stdout);
    for (const label of ['directory', 'relative', 'traversal', 'missing']) {
      assert.match(run.stdout, new RegExp(`^RC=fail label=${label}$`, 'm'), `${label}: ${run.stdout}`);
    }
    // The validation tools come from the compiled-in directories, never PATH.
    const statTool = /^STAT_TOOL=(.*)$/m.exec(run.stdout)?.[1] ?? '';
    const readlinkTool = /^READLINK_TOOL=(.*)$/m.exec(run.stdout)?.[1] ?? '';
    assert.match(statTool, /^\/.*\/stat$/, `stat tool: ${statTool}`);
    assert.match(readlinkTool, /^\/.*\/readlink$/, `readlink tool: ${readlinkTool}`);
    assert.doesNotMatch(statTool, /poison/, 'the fake stat in PATH must never be used');
    assert.match(run.stdout, /^RC=ok verdict=ok label=good$/m, 'a fake `stat` would have reported 777/unsafe');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-13: real object and ancestor integrity (Linux only) ───────────────────

// Oracle for the documented rule: the resolved object and every one of its
// ancestor directories must be free of group/other write bits and owned by root
// or by this user.
function objectChainIsSafe(filePath, selfUid) {
  const real = realpathSync(filePath);
  const object = statSync(real);
  if ((object.mode & 0o022) !== 0) return false;
  if (object.uid !== 0 && object.uid !== selfUid) return false;
  let dir = real.slice(0, real.lastIndexOf('/')) || '/';
  const chain = [];
  for (;;) {
    chain.push(dir);
    if (dir === '/') break;
    const parent = dir.slice(0, dir.lastIndexOf('/')) || '/';
    if (parent === dir) break;
    dir = parent;
  }
  for (const path of chain) {
    const stats = statSync(path);
    if ((stats.mode & 0o022) !== 0) return false;
    if (stats.uid !== 0 && stats.uid !== selfUid) return false;
  }
  return true;
}

test('M-13: object and ancestor permissions decide trust (Linux)', { skip: SKIP_PROC }, () => {
  // The workspace must live outside a world-writable parent: the ancestor rule
  // rejects anything under /tmp by design, which is the point of the check.
  const root = mkdtempSync(join(homedir(), '.cz-m413-'));
  chmodSync(root, 0o700);
  const self = typeof process.getuid === 'function' ? process.getuid() : undefined;
  const mk = (name, mode) => {
    const path = join(root, name);
    mkdirSync(path, { recursive: true });
    chmodSync(path, mode);
    return path;
  };
  const shim = (path) => {
    writeFileSync(path, '#!/bin/sh\nexit 0\n');
    chmodSync(path, 0o755);
    return path;
  };
  const safeDir = mk('safe', 0o755);
  const groupDir = mk('groupwrite', 0o775);
  const worldDir = mk('worldwrite', 0o777);
  const fileSafe = shim(join(safeDir, 'node'));
  const fileGroupWritable = shim(join(safeDir, 'node-group'));
  chmodSync(fileGroupWritable, 0o775);
  const fileWorldWritable = shim(join(safeDir, 'node-world'));
  chmodSync(fileWorldWritable, 0o777);
  const groupFile = shim(join(groupDir, 'node'));
  const worldFile = shim(join(worldDir, 'node'));
  const linkInside = join(safeDir, 'node-link');
  symlinkSync(fileSafe, linkInside);
  const linkOutside = join(safeDir, 'node-outside');
  symlinkSync(worldFile, linkOutside);
  const cases = [
    ['safe-file', fileSafe],
    ['group-writable-file', fileGroupWritable],
    ['world-writable-file', fileWorldWritable],
    ['group-writable-parent', groupFile],
    ['world-writable-parent', worldFile],
    ['symlink-to-safe-target', linkInside],
    ['symlink-to-world-writable-target', linkOutside],
    ['root-owned-system-env', '/usr/bin/env'],
  ];
  const script = [
    `. ${q(sh(join(ROOT, 'backend/scripts/load-file-secrets.sh')))}`,
    ...cases.map(
      ([label, path]) => `if cz_inspect_executable_object node ${q(sh(path))}; then
  printf 'RESULT %s rc=0 verdict=%s\\n' ${q(label)} "\${cz_exe_verdict}"
else
  printf 'RESULT %s rc=1\\n' ${q(label)}
fi`,
    ),
  ].join('\n');
  try {
    const run = spawnSync(SHELL, ['-c', script, sh(join(ROOT, 'backend/scripts/probe.sh'))], {
      cwd: root,
      env: {
        ...baseEnv(),
        PATH: '/usr/bin:/bin',
        CZ_SECRET_TRUSTED_BIN: '/usr/local/bin:/usr/bin:/bin',
      },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    for (const [label, path] of cases) {
      const expected = objectChainIsSafe(path, self) ? 'rc=0 verdict=ok' : 'rc=0 verdict=unsafe';
      assert.match(
        run.stdout,
        new RegExp(`^RESULT ${label} ${expected}$`, 'm'),
        `${label} (${path}): ${run.stdout}\n${run.stderr}`,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('M-13b: an executable owned by an unrelated account is rejected (Linux, root only)', { skip: SKIP_PROC }, (t) => {
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) {
    t.skip('requires root to create a file owned by another account');
    return;
  }
  const root = mkdtempSync(join(homedir(), '.cz-m413b-'));
  chmodSync(root, 0o700);
  const dir = join(root, 'bin');
  mkdirSync(dir, { mode: 0o755 });
  const file = join(dir, 'node');
  writeFileSync(file, '#!/bin/sh\nexit 0\n');
  chmodSync(file, 0o755);
  chownSync(file, 65534, 65534);
  const script = `. ${q(sh(join(ROOT, 'backend/scripts/load-file-secrets.sh')))}
if cz_inspect_executable_object node ${q(sh(file))}; then
  printf 'RESULT rc=0 verdict=%s\\n' "\${cz_exe_verdict}"
else
  printf 'RESULT rc=1\\n'
fi`;
  try {
    const run = spawnSync(SHELL, ['-c', script, sh(join(ROOT, 'backend/scripts/probe.sh'))], {
      cwd: root,
      env: { ...baseEnv(), PATH: '/usr/bin:/bin', CZ_SECRET_TRUSTED_BIN: '/usr/local/bin:/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^RESULT rc=0 verdict=unsafe$/m, run.stdout);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── M-14: pathname re-resolution between preparation and execution ──────────

// Documents the residual: the handoff carries a pathname, so the object that
// runs is whatever that path resolves to at exec time. Integrity therefore rests
// on no non-root writer existing anywhere on the path (root at prepare time),
// not on an inode binding. Executing the replacement here is the expected,
// asserted outcome.
test('M-14: the executed object is the pathname at exec time, not the prepared inode (Linux)', { skip: SKIP_PROC }, () => {
  const root = mkdtempSync(join(homedir(), '.cz-m414-'));
  chmodSync(root, 0o700);
  const bin = join(root, 'bin');
  mkdirSync(bin, { mode: 0o755 });
  const node = join(bin, 'node');
  const marker = join(root, 'replacement.log');
  writeFileSync(node, '#!/bin/sh\nexit 0\n');
  chmodSync(node, 0o755);
  // The test owns the directory, so (like a compromised same-uid process in a
  // self-owned trusted directory) it can replace the executable.
  writeFileSync(node, `#!/bin/sh\nprintf 'REPLACEMENT-RAN\\n' >> ${q(sh(marker))}\nexit 1\n`);
  const script = `. ${q(sh(join(ROOT, 'backend/scripts/load-file-secrets.sh')))}
export CZ_SECRET_TRUSTED_READY=1
export CZ_SECRET_ENV_BIN=/usr/bin/env
export CZ_SECRET_NODE_BIN=${q(sh(node))}
if cz_trusted_executable_acceptable node "$CZ_SECRET_NODE_BIN"; then printf 'ACCEPTED\\n'; else printf 'REJECTED\\n'; fi
CZ_SECRET_TRUSTED_READY=1 CZ_SECRET_ENV_BIN=/usr/bin/env CZ_SECRET_NODE_BIN=${q(sh(node))} \
  /usr/bin/env -i PATH=/usr/bin:/bin "$CZ_SECRET_NODE_BIN" --probe >/dev/null 2>&1 || true
if [ -f ${q(sh(marker))} ]; then printf 'REPLACEMENT_EXECUTED\\n'; else printf 'ORIGINAL_EXECUTED\\n'; fi`;
  try {
    const run = spawnSync(SHELL, ['-c', script, sh(join(ROOT, 'backend/scripts/probe.sh'))], {
      cwd: root,
      env: { ...baseEnv(), PATH: '/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^ACCEPTED$/m, run.stdout);
    assert.match(run.stdout, /^REPLACEMENT_EXECUTED$/m, run.stdout);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// A structurally valid forged path is accepted by the child: the descriptor
// path cannot re-verify provenance, so environment integrity is a prerequisite.
test('M-15: a structurally valid forged prepared path is accepted (documented residual)', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const forged = join(ws.root, 'forged');
  mkdirSync(forged);
  const marker = join(ws.obs, 'forged-ran.log');
  writeShim(join(forged, 'node'), `#!/bin/sh\nprintf 'FORGED-RAN\\n' >> ${q(sh(marker))}\nexit 0\n`);
  const secretFile = join(ws.root, 'pending.secret');
  writeFileSync(secretFile, 'pending-value\n');
  try {
    const run = runSnippet(
      ws,
      `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
exec 3< ${q(sh(secretFile))}
export CZ_SECRET_FD_DB_PASSWORD=3
export CZ_REQUIRE_FILE_SECRETS=1
export COURTZON_SECRET_ROOT=${q(sh(ws.secrets))}
cz_load_file_secret DB_PASSWORD && printf 'VALUE=[%s]\\n' "\${DB_PASSWORD:-}"
printf 'DONE\\n'`,
      { CZ_SECRET_TRUSTED_READY: '1', CZ_SECRET_ENV_BIN: '/usr/bin/env', CZ_SECRET_NODE_BIN: sh(join(forged, 'node')) },
    );
    // The forged interpreter runs and dictates the "secret" (here: nothing).
    assert.equal(existsSync(marker), true, 'the forged path is accepted by design');
    assert.match(run.stdout, /^VALUE=\[\]$/m, run.stdout);
    assert.match(run.stdout, /^DONE$/m, run.stdout);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-16: original path chain (6.12L) ───────────────────────────────────────

// A safe symlink target behind a replaceable directory must not be accepted: the
// child executes the ORIGINAL path, which an attacker could swap.
test('M-16: a safe target behind a replaceable original parent is rejected (Linux)', { skip: SKIP_PROC }, () => {
  const root = mkdtempSync(join(homedir(), '.cz-m416-'));
  chmodSync(root, 0o700);
  const self = typeof process.getuid === 'function' ? process.getuid() : undefined;
  const mk = (rel, mode) => {
    const path = join(root, rel);
    mkdirSync(path, { recursive: true });
    chmodSync(path, mode);
    return path;
  };
  const safeTargetDir = mk('safe/target', 0o755);
  const safeTarget = join(safeTargetDir, 'node');
  writeFileSync(safeTarget, '#!/bin/sh\nexit 0\n');
  chmodSync(safeTarget, 0o755);
  const safeLinkDir = mk('safe/linkdir', 0o755);
  const safeLink = join(safeLinkDir, 'node');
  symlinkSync(safeTarget, safeLink);
  const replaceableParent = mk('replaceable', 0o775);
  const replaceableLinkDir = join(replaceableParent, 'linkdir');
  mkdirSync(replaceableLinkDir, { mode: 0o755 });
  const replaceableLink = join(replaceableLinkDir, 'node');
  symlinkSync(safeTarget, replaceableLink);
  const cases = [
    ['safe-original-chain', safeLink],
    ['replaceable-original-parent', replaceableLink],
  ];
  const script = [
    `. ${q(sh(join(ROOT, 'backend/scripts/load-file-secrets.sh')))}`,
    ...cases.map(
      ([label, path]) => `if cz_inspect_executable_object node ${q(sh(path))}; then
  printf 'RESULT %s rc=0 verdict=%s\\n' ${q(label)} "\${cz_exe_verdict}"
else
  printf 'RESULT %s rc=1\\n' ${q(label)}
fi`,
    ),
  ].join('\n');
  try {
    const run = spawnSync(SHELL, ['-c', script, sh(join(ROOT, 'backend/scripts/probe.sh'))], {
      cwd: root,
      env: { ...baseEnv(), PATH: '/usr/bin:/bin', CZ_SECRET_TRUSTED_BIN: '/usr/local/bin:/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    for (const [label, path] of cases) {
      const originalSafe = objectChainIsSafe(join(path, '..'), self);
      const expected = originalSafe ? 'rc=0 verdict=ok' : 'rc=0 verdict=unsafe';
      assert.match(
        run.stdout,
        new RegExp(`^RESULT ${label} ${expected}$`, 'm'),
        `${label} (${path}): ${run.stdout}\n${run.stderr}`,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── M-17: prepared-value provenance through the real sequence (6.12L) ───────

// The privileged parent always overwrites prepared values, and a failed
// preparation leaves nothing behind, so a forged environment cannot be handed to
// a descriptor-bearing child through cz_export_secret_fds().
test('M-17: preparation overwrites forged prepared values and clears them on failure', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  const emptyBin = join(ws.root, 'emptybin');
  mkdirSync(emptyBin);
  const script = `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
export CZ_SECRET_TRUSTED_READY=1
export CZ_SECRET_ENV_BIN=/tmp/forged/node
export CZ_SECRET_NODE_BIN=/tmp/forged/node
if cz_prepare_trusted_executables; then printf 'PREPARED\\n'; else printf 'PREPARE_FAILED\\n'; fi
printf 'READY=[%s]\\nENV=[%s]\\nNODE=[%s]\\n' "\${CZ_SECRET_TRUSTED_READY:-}" "\${CZ_SECRET_ENV_BIN:-}" "\${CZ_SECRET_NODE_BIN:-}"`;
  const failedScript = script.replace(
    'if cz_prepare_trusted_executables',
    'CZ_SECRET_TRUSTED_BIN=' + q(sh(emptyBin)) + '\nif cz_prepare_trusted_executables',
  );
  try {
    const ok = runSnippet(ws, script);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^PREPARED$/m, ok.stdout);
    assert.match(ok.stdout, /^READY=\[1\]$/m);
    assert.doesNotMatch(ok.stdout, /forged/, 'the forged values must be replaced');
    assert.match(ok.stdout, /^ENV=\[\/usr\/bin\/env\]$/m, ok.stdout);
    assert.match(ok.stdout, new RegExp(`^NODE=\\[${sh(ws.bin)}/node\\]$`, 'm'), ok.stdout);

    const failed = runSnippet(ws, failedScript);
    assert.equal(failed.status, 0, failed.stderr);
    assert.match(failed.stdout, /^PREPARE_FAILED$/m, failed.stdout);
    assert.match(failed.stdout, /^READY=\[\]$/m, 'a failed preparation must publish nothing');
    assert.match(failed.stdout, /^ENV=\[\]$/m);
    assert.match(failed.stdout, /^NODE=\[\]$/m);
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-18: validation-tool bootstrap (6.12L) ─────────────────────────────────

test('M-18: a validation tool is rejected unless it is the expected absolute executable', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const bin = sh(ws.bin);
  const trustedDirs = ['/usr/local/bin', '/usr/bin', '/bin'];
  const findTool = (name) => {
    const found = trustedDirs.map((dir) => join(dir, name)).find((candidate) => existsSync(candidate));
    assert.ok(found, `host must provide a trusted ${name}`);
    return found;
  };
  const statTool = findTool('stat');
  const idTool = findTool('id');
  const readlinkTool = findTool('readlink');
  const script = [
    `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}`,
    `check() { if cz_validation_tool_is_trusted "$2" "$1"; then printf 'ACCEPT %s\\n' "$1:$2"; else printf 'REJECT %s\\n' "$1:$2"; fi; }`,
    `check stat ${q(statTool)}`,
    `check id ${q(idTool)}`,
    `check readlink ${q(readlinkTool)}`,
    `check stat stat`,
    `check stat ${q(bin)}`,
    `check stat ${q(`${bin}/absent`)}`,
    `check stat /usr/bin/env`,
  ].join('\n');
  try {
    const run = runSnippet(ws, script);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^ACCEPT stat:\/.*\/stat$/m, run.stdout);
    assert.match(run.stdout, /^ACCEPT id:\/.*\/id$/m, run.stdout);
    assert.match(run.stdout, /^ACCEPT readlink:\/.*\/readlink$/m, run.stdout);
    for (const label of [`stat:stat`, `stat:${bin}`, `stat:${bin}/absent`, 'stat:/usr/bin/env']) {
      assert.match(run.stdout, new RegExp(`^REJECT ${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'), run.stdout);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-19: identity evidence is mandatory (6.12M) ────────────────────────────

test('M-19: an unavailable or malformed effective uid never accepts an owner', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const cases = [
    ['root with empty uid', '0', '755', '', 'rejected'],
    ['foreign with empty uid', '1000', '755', '', 'rejected'],
    ['self with empty uid', '1000', '755', '', 'rejected'],
    ['root with root uid', '0', '755', '0', 'safe'],
    ['self with own uid', '1000', '755', '1000', 'safe'],
    ['root with other uid', '0', '755', '1000', 'safe'],
    ['foreign with root uid', '1000', '755', '0', 'rejected'],
    ['root with malformed uid', '0', '755', 'abc', 'rejected'],
    ['foreign with malformed uid', '1000', '755', '12x', 'rejected'],
    ['root with blank uid', '0', '755', ' ', 'rejected'],
    ['group-writable with empty uid', '0', '770', '', 'rejected'],
    ['world-writable with own uid', '1000', '1777', '1000', 'rejected'],
  ];
  const script = [
    `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}`,
    ...cases.map(
      ([label, owner, mode, self]) => `if cz_trusted_dir_mode_is_safe ${q(owner)} ${q(mode)} ${q(self)}; then
  printf 'RESULT %s safe\\n' ${q(label)}
else
  printf 'RESULT %s rejected\\n' ${q(label)}
fi`,
    ),
  ].join('\n');
  try {
    const run = runSnippet(ws, script);
    assert.equal(run.status, 0, run.stderr);
    for (const [label, , , , expected] of cases) {
      assert.match(run.stdout, new RegExp(`^RESULT ${label} ${expected}$`, 'm'), `${label}: ${run.stdout}`);
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-20: a broken id(1) cannot become a trust decision (6.12M) ─────────────

test('M-20: a failing, empty or malformed id makes tool and path validation fail closed', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  const fake = join(ws.root, 'fakebin');
  mkdirSync(fake);
  const realUid = (spawnSync(SHELL, ['-c', 'id -u'], { encoding: 'utf8' }).stdout ?? '').trim();
  assert.match(realUid, /^\d+$/, 'the host must report a numeric uid for the positive case');
  const variants = [
    ['exit-nonzero', '#!/bin/sh\nexit 1\n'],
    ['empty-output', '#!/bin/sh\nexit 0\n'],
    ['malformed-output', `#!/bin/sh\nprintf 'abc\\n'\nexit 0\n`],
    ['blank-output', `#!/bin/sh\nprintf ' \\n'\nexit 0\n`],
    ['valid-output', `#!/bin/sh\nprintf '${realUid}\\n'\nexit 0\n`],
  ];
  const snippet = (variant) => `. ${q(sh(join(ws.repo, 'backend/scripts/load-file-secrets.sh')))}
CZ_SECRET_TRUSTED_BIN_DEFAULT=${q(`${sh(fake)}:/usr/bin:/bin`)}
cz_trusted_stat_bin=
cz_trusted_id_bin=
cz_trusted_readlink_bin=
if cz_find_validation_tool stat; then printf 'TOOL=trusted\\n'; else printf 'TOOL=rejected\\n'; fi
if cz_inspect_trusted_dir /usr/bin; then printf 'DIR=decided:%s\\n' "\${cz_trusted_dir_verdict}"; else printf 'DIR=unknown\\n'; fi
if cz_trusted_chain_is_safe /usr/bin; then printf 'CHAIN=safe\\n'; else printf 'CHAIN=failed\\n'; fi`;
  try {
    for (const [label, body] of variants) {
      writeShim(join(fake, 'id'), body);
      const run = runSnippet(ws, snippet(label));
      assert.equal(run.status, 0, `${label}: ${run.stderr}`);
      if (label === 'valid-output') {
        assert.match(run.stdout, /^TOOL=trusted$/m, `${label}: ${run.stdout}`);
        assert.match(run.stdout, /^DIR=decided:ok$/m, `${label}: ${run.stdout}`);
        assert.match(run.stdout, /^CHAIN=safe$/m, `${label}: ${run.stdout}`);
      } else {
        assert.match(run.stdout, /^TOOL=rejected$/m, `${label}: ${run.stdout}`);
        assert.match(run.stdout, /^DIR=unknown$/m, `${label}: ${run.stdout}`);
        assert.match(run.stdout, /^CHAIN=failed$/m, `${label}: ${run.stdout}`);
      }
    }
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});

// ── M-21: real preparation fails closed without identity (Linux) ────────────

test('M-21: preparation fails closed when identity evidence is unavailable (Linux)', { skip: SKIP_PROC }, () => {
  const root = mkdtempSync(join(homedir(), '.cz-m421-'));
  chmodSync(root, 0o700);
  const fake = join(root, 'fakebin');
  mkdirSync(fake, { mode: 0o755 });
  writeFileSync(join(fake, 'id'), '#!/bin/sh\nexit 1\n');
  chmodSync(join(fake, 'id'), 0o755);
  const script = `. ${q(sh(join(ROOT, 'backend/scripts/load-file-secrets.sh')))}
export CZ_REQUIRE_FILE_SECRETS=1
CZ_SECRET_TRUSTED_BIN_DEFAULT=${q(`${sh(fake)}:/usr/bin:/bin`)}
cz_trusted_stat_bin=
cz_trusted_id_bin=
cz_trusted_readlink_bin=
if cz_validate_trusted_dir /usr/bin; then printf 'DIR=accepted\\n'; else printf 'DIR=rejected\\n'; fi
if cz_prepare_trusted_executables; then printf 'PREPARE=ok\\n'; else printf 'PREPARE=failed\\n'; fi
if cz_inspect_executable_object node /usr/bin/env; then printf 'OBJ=rc0:%s\\n' "\${cz_exe_verdict}"; else printf 'OBJ=rc1\\n'; fi`;
  try {
    const run = spawnSync(SHELL, ['-c', script, sh(join(ROOT, 'backend/scripts/probe.sh'))], {
      cwd: root,
      env: { ...baseEnv(), PATH: '/usr/bin:/bin', CZ_SECRET_TRUSTED_BIN: '/usr/local/bin:/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^DIR=rejected$/m, run.stdout);
    assert.match(run.stdout, /^PREPARE=failed$/m, run.stdout);
    assert.match(run.stdout, /^(OBJ=rc1|OBJ=rc0:unsafe)$/m, run.stdout);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ── Test G: cleanup on failure ──────────────────────────────────────────────

test('G: a failing dump still closes descriptors and removes the option directory', { skip: SKIP }, () => {
  const ws = makeWorkspace();
  installNodeShim(ws);
  installDumpShim(ws);
  const secretFile = join(ws.root, 'secret.fd');
  writeFileSync(secretFile, 'fd-backup-password\n');
  writeFileSync(join(ws.obs, 'fail'), '1');
  try {
    const result = runScriptWithFds(
      ws,
      'scripts/backup.sh',
      ['--output', join(ws.repo, 'backups')],
      {
        ...requiredModeSecrets(),
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: sh(ws.secrets),
        CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
        CZ_SECRET_FD_DB_BACKUP_PASSWORD: '3',
        DB_HOST: '127.0.0.1',
        DB_PORT: '3306',
        DB_NAME: 'courtzon_test',
      },
      [[3, secretFile]],
    );
    assert.notEqual(result.status, 0);
    assert.match(readLog(ws, 'mysqldump'), /^FD3=closed$/m);
    assertNoOptionDirs(ws);
    assertNoManagedSecrets(readLog(ws, 'reader'), 'failure -> reader');
  } finally {
    rmSync(ws.root, { recursive: true, force: true });
  }
});
