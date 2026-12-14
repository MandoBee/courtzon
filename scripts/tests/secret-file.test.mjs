import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveSecret } from '../../backend/scripts/secret-file.js';

function makeRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'cz-secret-file-'));
  const root = join(dir, 'root');
  mkdirSync(root);
  return { dir, root };
}

function writeSecret(file, value = 'dummy-value\n') {
  writeFileSync(file, value);
  if (process.platform !== 'win32') chmodSync(file, 0o400);
}

function resolve(root, file) {
  return resolveSecret(
    {
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: root,
      DB_PASSWORD_FILE: file,
    },
    'DB_PASSWORD',
    { required: true },
  );
}

test('valid expected file inside root passes', () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file);
    assert.equal(resolve(root, file), 'dummy-value');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('file outside root is rejected', () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(dir, 'db_password');
    writeSecret(file);
    assert.throws(() => resolve(root, file), /inside COURTZON_SECRET_ROOT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parent traversal and wrong basename are rejected', () => {
  const { dir, root } = makeRoot();
  try {
    const traversal = join(root, '..', 'db_password');
    writeSecret(traversal);
    assert.throws(() => resolve(root, traversal), /must not contain '\.\.'|inside COURTZON_SECRET_ROOT/);

    const wrong = join(root, 'not_db_password');
    writeSecret(wrong);
    assert.throws(() => resolve(root, wrong), /must be named db_password/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('directory and empty file are rejected', () => {
  const { dir, root } = makeRoot();
  try {
    const directory = join(root, 'db_password');
    mkdirSync(directory);
    assert.throws(() => resolve(root, directory), /not a regular file/);

    rmSync(directory, { recursive: true, force: true });
    const empty = join(root, 'db_password');
    writeSecret(empty, '');
    assert.throws(() => resolve(root, empty), /is empty/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('symlinked file and symlinked parent escape are rejected', { skip: process.platform === 'win32' }, () => {
  const { dir, root } = makeRoot();
  try {
    const outsideDir = join(dir, 'outside');
    mkdirSync(outsideDir);
    const outsideFile = join(outsideDir, 'db_password');
    writeSecret(outsideFile);

    const fileLink = join(root, 'db_password');
    symlinkSync(outsideFile, fileLink);
    assert.throws(() => resolve(root, fileLink), /must not be a symlink/);

    rmSync(fileLink);
    const parentLink = join(root, 'linked');
    symlinkSync(outsideDir, parentLink);
    assert.throws(() => resolve(root, join(parentLink, 'db_password')), /must not contain symlinks|inside COURTZON_SECRET_ROOT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CR and Unicode whitespace are rejected', () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file, 'dummy\r\n');
    assert.throws(() => resolve(root, file), /contains CR/);

    writeSecret(file, '\u00A0\u2003\n');
    assert.throws(() => resolve(root, file), /rejected Unicode whitespace/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('group/world permissions are rejected on Linux', { skip: process.platform === 'win32' }, () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file, 'dummy-value\n');
    chmodSync(file, 0o644);
    assert.throws(() => resolve(root, file), /group\/world permissions/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an inherited-descriptor variable is never trusted without a valid descriptor', () => {
  const { dir, root } = makeRoot();
  try {
    const file = join(root, 'db_password');
    writeSecret(file);
    // The file itself is valid, so only the forged descriptor can fail.
    assert.throws(
      () =>
        resolveSecret(
          {
            CZ_REQUIRE_FILE_SECRETS: '1',
            COURTZON_SECRET_ROOT: root,
            DB_PASSWORD_FILE: file,
            CZ_SECRET_FD_DB_PASSWORD: '9999',
          },
          'DB_PASSWORD',
          { required: true },
        ),
      /inherited descriptor/,
    );
    assert.throws(
      () =>
        resolveSecret(
          {
            CZ_REQUIRE_FILE_SECRETS: '1',
            COURTZON_SECRET_ROOT: root,
            DB_PASSWORD_FILE: file,
            CZ_SECRET_FD_DB_PASSWORD: 'forged',
          },
          'DB_PASSWORD',
          { required: true },
        ),
      /inherited descriptor/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
