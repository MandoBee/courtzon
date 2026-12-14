import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// CZ-035-B (F14): the restore CLI must follow the same required file-secret
// policy as the other protected CLI tools. `--dry-run` validates arguments,
// configuration, target selection, file accessibility and the (new) secret
// resolution without decrypting, connecting to MySQL, or executing SQL.
const ROOT = resolve('.');
const RESTORE = join(ROOT, 'backend', 'scripts', 'restore.js');

const MANAGED_ENV = [
  'DB_PASSWORD',
  'DB_PASSWORD_FILE',
  'DB_USER',
  'DB_HOST',
  'DB_PORT',
  'CZ_REQUIRE_FILE_SECRETS',
  'COURTZON_SECRET_ROOT',
  'CZ_SECRET_ENFORCE_ROOT_OWNER',
  'CZ_SECRET_FD_DB_PASSWORD',
  'BACKUP_ENCRYPTION_KEY',
  'BACKUP_ENCRYPTION_KEY_FILE',
  'CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY',
];

const linuxOnly = {
  skip: process.platform !== 'linux' ? 'Linux-only descriptor identity' : false,
};
const linuxRootOnly = {
  skip:
    process.platform !== 'linux'
      ? 'Linux-only descriptor inheritance'
      : process.getuid?.() === 0
        ? false
        : 'requires root to create a root-owned secret fixture',
};

function baseEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of MANAGED_ENV) delete env[key];
  return { ...env, ...extra };
}

function withFixtures(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-restore-secret-'));
  try {
    const backup = join(dir, 'backup.sql');
    writeFileSync(backup, 'SELECT 1;\n');
    const encrypted = join(dir, 'backup.sql.gz.enc2');
    writeFileSync(encrypted, 'dummy-envelope');
    const root = join(dir, 'secrets');
    const backend = join(root, 'backend');
    mkdirSync(backend, { recursive: true });
    const dbPassword = join(backend, 'db_password');
    writeFileSync(dbPassword, 'file-secret-value\n');
    chmodSync(dbPassword, 0o400);
    return fn({ dir, backup, encrypted, root, dbPassword });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function run(args, env, stdio = 'pipe') {
  return spawnSync(process.execPath, [RESTORE, ...args], {
    cwd: ROOT,
    env,
    stdio,
    encoding: 'utf8',
    timeout: 20000,
  });
}

test('required mode rejects a direct DB_PASSWORD without a file', () => {
  withFixtures(({ backup, root }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'direct-secret-value',
    }));
    assert.notEqual(result.status, 0);
    const output = `${result.stdout}${result.stderr}`;
    assert.match(output, /DB_PASSWORD_FILE is required/);
    assert.doesNotMatch(output, /direct-secret-value/);
  });
});

test('required mode accepts a valid secret file and ignores a stale direct value', () => {
  withFixtures(({ backup, root, dbPassword }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'stale-direct-value',
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /file-secret-value|stale-direct-value/);
  });
});

test('required mode fails closed when no secret file is supplied', () => {
  withFixtures(({ backup, root }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_USER: 'courtzon_migration',
    }));
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}${result.stderr}`, /DB_PASSWORD_FILE is required/);
  });
});

test('required mode fails closed when the configured file is missing even with a direct value', () => {
  withFixtures(({ backup, root }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: join(root, 'backend', 'missing_db_password'),
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'direct-secret-value',
    }));
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /direct-secret-value/);
  });
});

test('non-required mode falls back to a direct value when the optional file is missing', () => {
  withFixtures(({ backup, root }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '0',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: join(root, 'backend', 'missing_db_password'),
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'local-fallback-value',
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /local-fallback-value/);
  });
});

test('non-required mode still resolves a valid configured file', () => {
  withFixtures(({ backup, root, dbPassword }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '0',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'stale-direct-value',
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /file-secret-value|stale-direct-value/);
  });
});

test('non-required mode keeps the legacy direct-value behaviour', () => {
  withFixtures(({ backup }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '0',
      DB_USER: 'courtzon_migration',
      DB_PASSWORD: 'local-direct-value',
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /local-direct-value/);
  });
});

test('required mode rejects a direct BACKUP_ENCRYPTION_KEY for encrypted backups', () => {
  withFixtures(({ encrypted, root, dbPassword }) => {
    const result = run(['--file', encrypted, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      BACKUP_ENCRYPTION_KEY: 'a'.repeat(64),
    }));
    assert.notEqual(result.status, 0);
    const output = `${result.stdout}${result.stderr}`;
    assert.match(output, /BACKUP_ENCRYPTION_KEY_FILE is required/);
    assert.doesNotMatch(output, /a{64}/);
  });
});

test('plaintext backup does not require an encryption-key file', () => {
  withFixtures(({ backup, root, dbPassword }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      BACKUP_ENCRYPTION_KEY_FILE: join(root, 'backend', 'missing_backup_encryption_key'),
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
  });
});

test('encrypted backup resolves a valid encryption-key file', () => {
  withFixtures(({ encrypted, root, dbPassword }) => {
    const keyFile = join(root, 'backend', 'backup_encryption_key');
    writeFileSync(keyFile, `${'b'.repeat(64)}\n`);
    chmodSync(keyFile, 0o400);
    const result = run(['--file', encrypted, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      BACKUP_ENCRYPTION_KEY_FILE: keyFile,
    }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\[DRY RUN\]/);
    assert.doesNotMatch(`${result.stdout}${result.stderr}`, /b{64}/);
  });
});

test('an invalid supplied descriptor fails closed without pathname fallback', linuxOnly, () => {
  withFixtures(({ backup, root, dbPassword }) => {
    const result = run(['--file', backup, '--dry-run'], baseEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: dbPassword,
      DB_USER: 'courtzon_migration',
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      CZ_SECRET_FD_DB_PASSWORD: '4000',
    }));
    assert.notEqual(result.status, 0);
    const output = `${result.stdout}${result.stderr}`;
    assert.match(output, /inherited descriptor/);
    assert.doesNotMatch(output, /file-secret-value/);
  });
});

test('a valid inherited descriptor is accepted', linuxRootOnly, () => {
  withFixtures(({ backup, root, dbPassword }) => {
    const fd = openSync(dbPassword, 'r');
    try {
      const result = run(
        ['--file', backup, '--dry-run'],
        baseEnv({
          CZ_REQUIRE_FILE_SECRETS: '1',
          COURTZON_SECRET_ROOT: root,
          DB_PASSWORD_FILE: dbPassword,
          DB_USER: 'courtzon_migration',
          CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
          CZ_SECRET_FD_DB_PASSWORD: '3',
        }),
        ['ignore', 'pipe', 'pipe', fd],
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /\[DRY RUN\]/);
      assert.doesNotMatch(`${result.stdout}${result.stderr}`, /file-secret-value/);
    } finally {
      closeSync(fd);
    }
  });
});

test('--help does not require secrets', () => {
  const result = run(['--help'], baseEnv({}));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
});

test('existing argument validation is unchanged', () => {
  const result = run([], baseEnv({}));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--file <backup-file> is required/);
});
