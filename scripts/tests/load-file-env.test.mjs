import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadFileEnv } from '../../backend/scripts/load-file-env.js';

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-load-file-env-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function withEnv(values, fn) {
  const saved = new Map();
  for (const key of Object.keys(values)) {
    saved.set(key, process.env[key]);
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('local mode keeps the legacy dummy .env fallback', () => {
  withTempDir((dir) => {
    const file = join(dir, '.env');
    writeFileSync(file, 'DUMMY_KEY=dummy-value\n');
    withEnv({ CZ_REQUIRE_FILE_SECRETS: undefined, DB_PASSWORD: undefined, DB_PASSWORD_FILE: undefined }, () => {
      assert.equal(loadFileEnv([file]).DUMMY_KEY, 'dummy-value');
    });
  });
});

test('required mode does not read a host .env and reads the DB secret file', () => {
  withTempDir((dir) => {
    const envFile = join(dir, '.env');
    const secretFile = join(dir, 'db_password');
    writeFileSync(envFile, 'DUMMY_KEY=dummy-value\n');
    writeFileSync(secretFile, 'dummy-db\n');
    chmodSync(secretFile, 0o400);
    withEnv({
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: dir,
      DB_PASSWORD: undefined,
      DB_PASSWORD_FILE: secretFile,
    }, () => {
      assert.deepEqual(loadFileEnv([envFile]), {});
      assert.equal(process.env.DB_PASSWORD, 'dummy-db');
    });
  });
});

test('required mode rejects a forged marker plus direct DB_PASSWORD', () => {
  withEnv({
    CZ_REQUIRE_FILE_SECRETS: '1',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-secret-root',
    DB_PASSWORD: 'dummy-direct',
    DB_PASSWORD_FILE: undefined,
    DB_PASSWORD_FILE_LOADED: '1',
  }, () => {
    assert.throws(() => loadFileEnv([]), /DB_PASSWORD_FILE is required/);
  });
});

test('required mode rejects direct DB_PASSWORD when no file is configured', () => {
  withEnv({
    CZ_REQUIRE_FILE_SECRETS: '1',
    COURTZON_SECRET_ROOT: '/tmp/cz-dummy-secret-root',
    DB_PASSWORD: 'dummy-direct',
    DB_PASSWORD_FILE: undefined,
  }, () => {
    assert.throws(() => loadFileEnv([]), /DB_PASSWORD_FILE is required/);
  });
});
