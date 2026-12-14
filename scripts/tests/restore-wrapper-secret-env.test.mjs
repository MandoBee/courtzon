import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F-H1/F-M1): exercise the real scripts/restore.sh wrapper. A dummy
// `node` shim on PATH prints ONLY the resolved file-path variables, so the test
// proves what the Node child receives without running the restore engine, a
// database, or printing any secret value.
const ROOT = resolve('.');
const WRAPPER = join(ROOT, 'scripts', 'restore.sh');
const skipReason =
  process.platform === 'win32'
    ? 'POSIX wrapper test requires a native bash; Windows WSL is not exercised'
    : false;

const SHIM = `#!/bin/sh
printf 'CHILD_DB_PASSWORD_FILE=%s\\n' "\${DB_PASSWORD_FILE:-UNSET}"
printf 'CHILD_BACKUP_ENCRYPTION_KEY_FILE=%s\\n' "\${BACKUP_ENCRYPTION_KEY_FILE:-UNSET}"
`;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withFixtures(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-restore-wrapper-'));
  try {
    const root = join(dir, 'secrets');
    const backend = join(root, 'backend');
    mkdirSync(backend, { recursive: true });
    const dbPassword = join(backend, 'db_password');
    writeFileSync(dbPassword, 'dummy-db-password\n');
    chmodSync(dbPassword, 0o400);
    // Intentionally NO backup_encryption_key file: a plaintext backup must not
    // require one.
    const backup = join(dir, 'backup.sql');
    writeFileSync(backup, 'SELECT 1;\n');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const shim = join(bin, 'node');
    writeFileSync(shim, SHIM);
    chmodSync(shim, 0o755);
    return fn({ dir, root, backend, dbPassword, backup, bin });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runWrapper(backup, bin, extraEnv) {
  const env = { ...process.env, ...extraEnv, PATH: `${bin}:${process.env.PATH}` };
  for (const key of [
    'DB_PASSWORD_FILE',
    'BACKUP_ENCRYPTION_KEY_FILE',
    'CZ_SECRET_FD_DB_PASSWORD',
    'CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY',
  ]) {
    if (!(key in extraEnv)) delete env[key];
  }
  return spawnSync('bash', [WRAPPER, '--file', backup, '--dry-run'], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 20000,
  });
}

test('restore.sh exports the intended *_FILE paths to the Node child', { skip: skipReason }, () => {
  withFixtures(({ root, backend, backup, bin }) => {
    const result = runWrapper(backup, bin, {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_USER: 'courtzon_migration',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      new RegExp(`CHILD_DB_PASSWORD_FILE=${escapeRegex(join(backend, 'db_password'))}`),
    );
    assert.match(
      result.stdout,
      new RegExp(`CHILD_BACKUP_ENCRYPTION_KEY_FILE=${escapeRegex(join(backend, 'backup_encryption_key'))}`),
    );
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /dummy-db-password/);
  });
});

test('restore.sh preserves caller-supplied *_FILE paths', { skip: skipReason }, () => {
  withFixtures(({ dir, root, dbPassword, backup, bin }) => {
    const customBackupKey = join(dir, 'custom_backup_encryption_key');
    writeFileSync(customBackupKey, 'custom');
    const result = runWrapper(backup, bin, {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_USER: 'courtzon_migration',
      DB_PASSWORD_FILE: dbPassword,
      BACKUP_ENCRYPTION_KEY_FILE: customBackupKey,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      new RegExp(`CHILD_DB_PASSWORD_FILE=${escapeRegex(dbPassword)}`),
    );
    assert.match(
      result.stdout,
      new RegExp(`CHILD_BACKUP_ENCRYPTION_KEY_FILE=${escapeRegex(customBackupKey)}`),
    );
  });
});

test('a plaintext backup succeeds without an encryption-key file', { skip: skipReason }, () => {
  withFixtures(({ root, backend, backup, bin }) => {
    assert.equal(existsSync(join(backend, 'backup_encryption_key')), false);
    const result = runWrapper(backup, bin, {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_USER: 'courtzon_migration',
    });
    assert.equal(result.status, 0, result.stderr);
  });
});

test('restore.sh --help does not require or load secrets', { skip: skipReason }, () => {
  withFixtures(({ dir, backend }) => {
    // The secret root exists but contains no db_password file: a secret-loading
    // wrapper would fail before the engine could print usage.
    const emptyRoot = join(dir, 'empty-secrets');
    mkdirSync(emptyRoot, { recursive: true });
    assert.equal(existsSync(join(emptyRoot, 'backend', 'db_password')), false);
    const env = {
      ...process.env,
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: emptyRoot,
      DB_USER: 'courtzon_migration',
    };
    delete env.DB_PASSWORD_FILE;
    delete env.BACKUP_ENCRYPTION_KEY_FILE;
    const result = spawnSync('bash', [WRAPPER, '--help'], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Usage:/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /DB_PASSWORD_FILE file is missing/);
    assert.equal(existsSync(join(backend, 'db_password')), true);
  });
});
