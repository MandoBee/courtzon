import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The loader is POSIX sh and is exercised in CI/Linux and in the container.
// On Windows without a POSIX shell the focused test is skipped with a reason.
const isWindows = process.platform === 'win32';
const skipReason = isWindows
  ? 'POSIX sh is not available in this Windows environment; run this test in CI/Linux or the backend container'
  : false;

const helper = resolve('backend/scripts/load-file-secrets.sh');
const wrapper = resolve('backend/scripts/with-file-secrets.sh');

function quoteShell(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function runLoader({ key, file, direct, requireFile = '0', extraEnv = {} }) {
  const script = [
    `. ${quoteShell(helper)}`,
    `cz_load_file_secret ${key}`,
    `printf '%s' "\${${key}-}"`,
  ].join('\n');
  const env = { ...process.env, ...extraEnv, CZ_REQUIRE_FILE_SECRETS: requireFile };
  if (file) env[`${key}_FILE`] = file;
  if (direct !== undefined) env[key] = direct;
  return spawnSync('sh', ['-c', script, helper], { env, encoding: 'utf8' });
}

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-file-secrets-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('loads a file and removes exactly one trailing newline', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'session');
    writeFileSync(file, 'secret-value\n');
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'secret-value');
  });
});

test('preserves leading and trailing spaces', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'session');
    writeFileSync(file, '  spaced value  \n');
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '  spaced value  ');
  });
});

test('missing required file fails closed without printing the secret', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const missing = join(dir, 'missing');
    const result = runLoader({
      key: 'SESSION_SECRET',
      file: missing,
      direct: 'do-not-print-this-value',
      requireFile: '1',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct SESSION_SECRET is forbidden|SESSION_SECRET_FILE file is missing/);
    assert.doesNotMatch(result.stderr, /do-not-print-this-value/);
  });
});

test('missing file keeps the direct value for local development', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const missing = join(dir, 'missing');
    const result = runLoader({
      key: 'SESSION_SECRET',
      file: missing,
      direct: 'local-dev-value',
      requireFile: '0',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'local-dev-value');
  });
});

test('unreadable file fails closed', { skip: skipReason || (process.getuid?.() === 0) }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'session');
    writeFileSync(file, 'secret-value\n');
    chmodSync(file, 0o000);
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE file is not readable/);
    assert.doesNotMatch(result.stderr, /secret-value/);
  });
});

test('symlinked secret file fails closed', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const target = join(dir, 'target');
    const link = join(dir, 'link');
    writeFileSync(target, 'dummy-value\n');
    symlinkSync(target, link);
    const result = runLoader({ key: 'SESSION_SECRET', file: link });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE file must not be a symlink/);
    assert.doesNotMatch(result.stderr, /dummy-value/);
  });
});

test('loads additional file-backed secrets', { skip: skipReason }, () => {
  withTempDir((dir) => {
    for (const key of ['S3_SECRET_KEY', 'BACKUP_ENCRYPTION_KEY', 'DB_BACKUP_PASSWORD', 'API_DOCS_TOKEN', 'MAIL_PASS']) {
      const file = join(dir, key.toLowerCase());
      writeFileSync(file, `${key.toLowerCase()}-value\n`);
      const result = runLoader({ key, file });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, `${key.toLowerCase()}-value`);
    }
  });
});

test('empty file fails without printing a value', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'empty');
    writeFileSync(file, '');
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE file is empty/);
  });
});

test('CRLF file fails because the loader only strips one LF', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'crlf');
    writeFileSync(file, 'secret-value\r\n');
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE file contains CR/);
    assert.doesNotMatch(result.stderr, /secret-value/);
  });
});

test('whitespace-only file fails without printing a value', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 'spaces');
    writeFileSync(file, '   \n');
    const result = runLoader({ key: 'SESSION_SECRET', file });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE file contains only whitespace/);
  });
});

test('required mode rejects an empty _FILE even when a direct value exists', { skip: skipReason }, () => {
  withTempDir(() => {
    const result = runLoader({
      key: 'S3_SECRET_KEY',
      direct: 'dummy-direct-value',
      requireFile: '1',
      extraEnv: { STORAGE_PROVIDER: 's3' },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct S3_SECRET_KEY is forbidden|S3_SECRET_KEY_FILE is required/);
    assert.doesNotMatch(result.stderr, /dummy-direct-value/);
  });
});

test('required mode rejects a core secret with an empty _FILE', { skip: skipReason }, () => {
  withTempDir(() => {
    const result = runLoader({
      key: 'SESSION_SECRET',
      requireFile: '1',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SESSION_SECRET_FILE is required/);
  });
});

test('required mode rejects direct secrets even when a file path exists', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const file = join(dir, 's3');
    writeFileSync(file, 'file-value\n');
    const result = runLoader({
      key: 'S3_SECRET_KEY',
      file,
      direct: 'dummy-direct-value',
      requireFile: '1',
      extraEnv: { STORAGE_PROVIDER: 's3' },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct S3_SECRET_KEY is forbidden/);
    assert.doesNotMatch(result.stderr, /dummy-direct-value|file-value/);
  });
});

test('enabled optional feature without a file fails', { skip: skipReason }, () => {
  withTempDir(() => {
    const result = runLoader({
      key: 'S3_SECRET_KEY',
      requireFile: '1',
      extraEnv: { STORAGE_PROVIDER: 's3' },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /S3_SECRET_KEY_FILE is required/);
  });
});

test('disabled optional feature without a file is accepted', { skip: skipReason }, () => {
  withTempDir(() => {
    const result = runLoader({
      key: 'S3_SECRET_KEY',
      requireFile: '1',
      extraEnv: { STORAGE_PROVIDER: 'local' },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
  });
});

test('backup secret is required unless backup is explicitly disabled', { skip: skipReason }, () => {
  withTempDir(() => {
    const required = runLoader({
      key: 'BACKUP_ENCRYPTION_KEY',
      requireFile: '1',
      extraEnv: { CZ_SECRET_BACKUP_ENABLED: '1' },
    });
    assert.notEqual(required.status, 0);
    assert.match(required.stderr, /BACKUP_ENCRYPTION_KEY_FILE is required/);

    const disabled = runLoader({
      key: 'BACKUP_ENCRYPTION_KEY',
      requireFile: '1',
      extraEnv: { CZ_SECRET_BACKUP_ENABLED: '0' },
    });
    assert.equal(disabled.status, 0, disabled.stderr);
  });
});

test('independent wrapper fails closed in required mode without paths', { skip: skipReason }, () => {
  const result = spawnSync('sh', [wrapper, 'sh', '-c', 'exit 0'], {
    env: { ...process.env, CZ_REQUIRE_FILE_SECRETS: '1' },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /_FILE is required when CZ_REQUIRE_FILE_SECRETS=1/);
});

test('SUPER_ADMIN bootstrap requires a file in required mode and loads it', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const missing = runLoader({
      key: 'SUPER_ADMIN_PASSWORD',
      requireFile: '1',
      extraEnv: { CZ_BOOTSTRAP_MODE: '1' },
    });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /SUPER_ADMIN_PASSWORD_FILE is required/);

    const file = join(dir, 'super_admin_password');
    writeFileSync(file, 'bootstrap-value\n');
    chmodSync(file, 0o400);
    const valid = runLoader({
      key: 'SUPER_ADMIN_PASSWORD',
      file,
      requireFile: '1',
      extraEnv: { CZ_BOOTSTRAP_MODE: '1', COURTZON_SECRET_ROOT: dir },
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(valid.stdout, 'bootstrap-value');

    const conflict = runLoader({
      key: 'SUPER_ADMIN_PASSWORD',
      file,
      direct: 'dummy-direct-value',
      requireFile: '1',
      extraEnv: { CZ_BOOTSTRAP_MODE: '1' },
    });
    assert.notEqual(conflict.status, 0);
    assert.match(conflict.stderr, /direct SUPER_ADMIN_PASSWORD is forbidden/);
    assert.doesNotMatch(conflict.stderr, /bootstrap-value|dummy-direct-value/);
  });
});

// CZ-035-B (F-C1): a value the loader exported must not be reclassified as a
// direct value when the next managed secret is loaded.
test('required mode loads two managed secrets in sequence', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const session = join(dir, 'session_secret');
    const db = join(dir, 'db_password');
    writeFileSync(session, 'session-value\n');
    writeFileSync(db, 'db-value\n');
    chmodSync(session, 0o400);
    chmodSync(db, 0o400);
    const script = [
      `. ${quoteShell(helper)}`,
      'cz_load_file_secret SESSION_SECRET',
      'cz_load_file_secret DB_PASSWORD',
      `printf '%s|%s' "\${SESSION_SECRET-}" "\${DB_PASSWORD-}"`,
    ].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        SESSION_SECRET_FILE: session,
        DB_PASSWORD_FILE: db,
      },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'session-value|db-value');
  });
});

test('required mode loads the full batch without rejecting its own exports', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const keys = ['SESSION_SECRET', 'DB_PASSWORD', 'REDIS_PASSWORD', 'METRICS_TOKEN'];
    const env = {
      ...process.env,
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: dir,
      CZ_SECRET_BACKUP_ENABLED: '0',
    };
    for (const key of keys) {
      const file = join(dir, key.toLowerCase());
      writeFileSync(file, `${key}-value\n`);
      chmodSync(file, 0o400);
      env[`${key}_FILE`] = file;
    }
    const script = [
      `. ${quoteShell(helper)}`,
      'cz_load_file_secrets',
      `printf '%s|%s' "\${SESSION_SECRET-}" "\${DB_PASSWORD-}"`,
    ].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'SESSION_SECRET-value|DB_PASSWORD-value');
  });
});

test('a genuine direct value present before loading is still rejected', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const db = join(dir, 'db_password');
    writeFileSync(db, 'db-value\n');
    chmodSync(db, 0o400);
    const script = [`. ${quoteShell(helper)}`, 'cz_load_file_secret DB_PASSWORD'].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        DB_PASSWORD_FILE: db,
        SESSION_SECRET: 'genuine-direct-value',
      },
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct SESSION_SECRET is forbidden/);
    assert.doesNotMatch(result.stderr, /genuine-direct-value/);
  });
});

test('the loaded-key state is not exported to child processes', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const session = join(dir, 'session_secret');
    writeFileSync(session, 'session-value\n');
    chmodSync(session, 0o400);
    const script = [
      `. ${quoteShell(helper)}`,
      'cz_load_file_secret SESSION_SECRET',
      `sh -c 'printf %s "\${_cz_loaded_secret_keys:-UNSET}"'`,
    ].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        SESSION_SECRET_FILE: session,
      },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'UNSET');
  });
});

test('required mode loads required and optional backup keys together', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const keys = [
      'SESSION_SECRET',
      'DB_PASSWORD',
      'REDIS_PASSWORD',
      'METRICS_TOKEN',
      'BACKUP_ENCRYPTION_KEY',
      'DB_BACKUP_PASSWORD',
    ];
    const env = {
      ...process.env,
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: dir,
    };
    // Backup keys are required by the default contract (CZ_SECRET_BACKUP_ENABLED=1).
    delete env.CZ_SECRET_BACKUP_ENABLED;
    for (const key of keys) {
      const file = join(dir, key.toLowerCase());
      writeFileSync(file, `${key}-value\n`);
      chmodSync(file, 0o400);
      env[`${key}_FILE`] = file;
    }
    const script = [
      `. ${quoteShell(helper)}`,
      'cz_load_file_secrets',
      `printf '%s|%s|%s' "\${BACKUP_ENCRYPTION_KEY-}" "\${DB_BACKUP_PASSWORD-}" "\${DB_PASSWORD-}"`,
    ].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      'BACKUP_ENCRYPTION_KEY-value|DB_BACKUP_PASSWORD-value|DB_PASSWORD-value',
    );
  });
});

test('dedicated migration password is optional in local config and validated when configured', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const migration = join(dir, 'db_migration_password');
    writeFileSync(migration, 'migration-value\n');
    chmodSync(migration, 0o400);
    const script = [
      `. ${quoteShell(helper)}`,
      'cz_load_file_secret DB_MIGRATION_PASSWORD',
      `printf '%s' "\${DB_MIGRATION_PASSWORD-<unset>}"`,
    ].join('\n');
    const valid = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        DB_MIGRATION_PASSWORD_FILE: migration,
        CZ_SECRET_BACKUP_ENABLED: '0',
      },
      encoding: 'utf8',
    });
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(valid.stdout, 'migration-value');

    const direct = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        DB_MIGRATION_PASSWORD_FILE: migration,
        DB_MIGRATION_PASSWORD: 'untrusted-direct-migration',
        CZ_SECRET_BACKUP_ENABLED: '0',
      },
      encoding: 'utf8',
    });
    assert.notEqual(direct.status, 0);
    assert.match(direct.stderr, /direct DB_MIGRATION_PASSWORD is forbidden/);
    assert.doesNotMatch(direct.stderr, /untrusted-direct-migration|migration-value/);
  });
});

test('required mode rejects a direct MYSQL_PWD value', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const db = join(dir, 'db_password');
    writeFileSync(db, 'db-value\n');
    chmodSync(db, 0o400);
    const script = [`. ${quoteShell(helper)}`, 'cz_load_file_secret DB_PASSWORD'].join('\n');
    const result = spawnSync('sh', ['-c', script, helper], {
      env: {
        ...process.env,
        CZ_REQUIRE_FILE_SECRETS: '1',
        COURTZON_SECRET_ROOT: dir,
        DB_PASSWORD_FILE: db,
        MYSQL_PWD: 'genuine-legacy-pwd',
      },
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /direct MYSQL_PWD is forbidden/);
    assert.doesNotMatch(result.stderr, /genuine-legacy-pwd/);
  });
});

test('cz_unset_managed_secret_values keeps file paths and descriptors', { skip: skipReason }, () => {
  const script = [
    `. ${quoteShell(helper)}`,
    'SESSION_SECRET=session-value',
    'DB_PASSWORD=db-value',
    'MYSQL_PWD=legacy-value',
    'DB_PASSWORD_FILE=/run/secrets/db_password',
    'CZ_SECRET_FD_DB_PASSWORD=9',
    'cz_unset_managed_secret_values',
    `printf '%s|%s|%s|%s|%s' "\${SESSION_SECRET-<unset>}" "\${DB_PASSWORD-<unset>}" "\${MYSQL_PWD-<unset>}" "\${DB_PASSWORD_FILE-<unset>}" "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"`,
  ].join('\n');
  const result = spawnSync('sh', ['-c', script, helper], {
    env: { ...process.env, CZ_REQUIRE_FILE_SECRETS: '1' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '<unset>|<unset>|<unset>|/run/secrets/db_password|9');
});

test('cz_close_inherited_secret_fd closes and unsets a consumed descriptor', { skip: skipReason }, () => {
  withTempDir((dir) => {
    const secret = join(dir, 'db_password');
    writeFileSync(secret, 'db-value\n');
    const script = [
      `. ${quoteShell(helper)}`,
      `exec 3< ${quoteShell(secret)}`,
      'export CZ_SECRET_FD_DB_PASSWORD=3',
      'cz_close_inherited_secret_fd DB_PASSWORD',
      `if ( : <&3 ) 2>/dev/null; then printf 'FD3=open'; else printf 'FD3=closed'; fi`,
      `printf '|VAR=%s' "\${CZ_SECRET_FD_DB_PASSWORD-<unset>}"`,
    ].join('\n');
    const result = spawnSync('bash', ['-c', script, helper], {
      env: { ...process.env, CZ_REQUIRE_FILE_SECRETS: '1' },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'FD3=closed|VAR=<unset>');
  });
});

test('long-running server detection is exact and argument-count sensitive', { skip: skipReason }, () => {
  const script = [
    `. ${quoteShell(helper)}`,
    'check() { if cz_command_is_long_running_server "$@"; then printf "YES\\n"; else printf "NO\\n"; fi; }',
    'check node dist/server.js',
    'check node /app/dist/server.js',
    'check node ./dist/server.js',
    'check node dist/server.js --extra',
    'check sh -c "node dist/server.js"',
    'check node',
    'check /usr/bin/node dist/server.js',
  ].join('\n');
  const result = spawnSync('sh', ['-c', script, helper], {
    env: { ...process.env, CZ_REQUIRE_FILE_SECRETS: '0' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout.trim().split('\n').join(','),
    'YES,YES,NO,NO,NO,NO,NO',
  );
});
