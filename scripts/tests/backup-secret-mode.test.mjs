import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveBackupPassword } from '../../backend/scripts/backup-secret-mode.js';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-backup-secret-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('direct-only is permitted only outside required mode', () => {
  const legacy = resolveBackupPassword({ DB_PASSWORD: 'dummy-direct' });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.mode, 'direct-legacy');
  assert.equal(legacy.value, 'dummy-direct');

  const required = resolveBackupPassword({
    DB_PASSWORD: 'dummy-direct',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-root',
    CZ_REQUIRE_FILE_SECRETS: '1',
  });
  assert.equal(required.ok, false);
  assert.equal(required.mode, 'invalid');
});

test('a forged marker cannot replace an actual file read', () => {
  const noFile = resolveBackupPassword({
    DB_PASSWORD: 'dummy-direct',
    DB_PASSWORD_FILE_LOADED: '1',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-root',
    CZ_REQUIRE_FILE_SECRETS: '1',
  });
  assert.equal(noFile.ok, false);
  assert.doesNotMatch(noFile.error, /dummy-direct/);

  const missingFile = resolveBackupPassword({
    DB_PASSWORD: 'dummy-direct',
    DB_PASSWORD_FILE: '/tmp/cz-does-not-exist-db-password',
    DB_PASSWORD_FILE_LOADED: '1',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-root',
    CZ_REQUIRE_FILE_SECRETS: '1',
  });
  assert.equal(missingFile.ok, false);

  withTempDir((dir) => {
    const empty = join(dir, 'empty');
    writeFileSync(empty, '');
    chmodSync(empty, 0o400);
    const emptyFile = resolveBackupPassword({
      DB_PASSWORD: 'dummy-direct',
      DB_PASSWORD_FILE: empty,
      DB_PASSWORD_FILE_LOADED: '1',
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(emptyFile.ok, false);
    assert.doesNotMatch(emptyFile.error, /dummy-direct/);
  });
});

test('valid file-backed DB password is read without a marker', () => {
  withTempDir((dir) => {
    const file = join(dir, 'db_password');
    writeFileSync(file, 'dummy-file-value\n');
    chmodSync(file, 0o400);
    const result = resolveBackupPassword({
      DB_PASSWORD_FILE: file,
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'file');
    assert.equal(result.value, 'dummy-file-value');
  });
});

test('configured file is authoritative over a direct value', () => {
  withTempDir((dir) => {
    const file = join(dir, 'db_password');
    writeFileSync(file, 'dummy-file-value\n');
    chmodSync(file, 0o400);
    const result = resolveBackupPassword({
      DB_PASSWORD: 'dummy-direct',
      DB_PASSWORD_FILE: file,
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(result.ok, true);
    assert.equal(result.value, 'dummy-file-value');
  });
});

test('invalid file type/symlink is rejected where supported', { skip: process.platform === 'win32' }, () => {
  withTempDir((dir) => {
    const target = join(dir, 'target');
    const link = join(dir, 'db_password');
    writeFileSync(target, 'dummy-value\n');
    symlinkSync(target, link);
    const result = resolveBackupPassword({
      DB_PASSWORD_FILE: link,
      COURTZON_SECRET_ROOT: dir,
      CZ_REQUIRE_FILE_SECRETS: '1',
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /must not be a symlink/);
  });
});
