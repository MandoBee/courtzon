import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  buildMysqlChildEnv,
  createMysqlOptionFile,
  defaultProbeRunner,
  RestoreSafetyError,
} from '../../backend/scripts/restore.js';

// CZ-035-B (F-M2): the password reaches the mysql client through a protected
// temporary option file. These tests inspect the constructed argv/env and the
// option file only; no process connects to a database and no real secret is
// used.
const MANAGED_KEYS = [
  'DB_PASSWORD',
  'BACKUP_ENCRYPTION_KEY',
  'MYSQL_ROOT_PASSWORD',
  'SESSION_SECRET',
  'CZ_REQUIRE_FILE_SECRETS',
  'COURTZON_SECRET_ROOT',
  'CZ_SECRET_ENFORCE_ROOT_OWNER',
  'CZ_SECRET_FD_DB_PASSWORD',
  'CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY',
  'MYSQL_PWD',
];

function withEnv(values, fn) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('mysql child env excludes every managed secret and MYSQL_PWD', () => {
  withEnv(
    {
      DB_PASSWORD: 'dummy-db-password',
      BACKUP_ENCRYPTION_KEY: 'dummy-encryption-key',
      MYSQL_ROOT_PASSWORD: 'dummy-root-password',
      SESSION_SECRET: 'dummy-session-secret',
      CZ_REQUIRE_FILE_SECRETS: '1',
      COURTZON_SECRET_ROOT: '/run/secrets',
      CZ_SECRET_ENFORCE_ROOT_OWNER: '1',
      CZ_SECRET_FD_DB_PASSWORD: '3',
      CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY: '4',
      MYSQL_PWD: 'dummy-old-pwd',
      PATH: 'C:/custom-bin',
    },
    () => {
      const env = buildMysqlChildEnv();
      assert.equal(env.PATH, 'C:/custom-bin');
      for (const key of MANAGED_KEYS) {
        assert.equal(env[key], undefined, `${key} must not be forwarded`);
      }
      assert.equal(
        Object.keys(env).some((key) => key.startsWith('CZ_SECRET_FD_')),
        false,
        'no inherited descriptor variable may be forwarded',
      );
    },
  );
});

test('createMysqlOptionFile writes a protected [client] file and removes it', () => {
  const credentials = createMysqlOptionFile('dummy-p@ss');
  try {
    assert.equal(existsSync(credentials.path), true);
    const content = readFileSync(credentials.path, 'utf8');
    assert.match(content, /^\[client\]/);
    assert.match(content, /password="dummy-p@ss"/);
    if (process.platform !== 'win32') {
      assert.equal(statSync(credentials.path).mode & 0o777, 0o600);
      assert.equal(statSync(dirname(credentials.path)).mode & 0o777, 0o700);
    }
  } finally {
    credentials.cleanup();
  }
  assert.equal(existsSync(credentials.path), false);
  assert.equal(existsSync(dirname(credentials.path)), false);
});

test('createMysqlOptionFile escapes backslashes and double quotes', () => {
  const credentials = createMysqlOptionFile('p"a\\b');
  try {
    const content = readFileSync(credentials.path, 'utf8');
    assert.equal(content, '[client]\npassword="p\\"a\\\\b"\n');
  } finally {
    credentials.cleanup();
  }
});

test('defaultProbeRunner uses the option file and keeps secrets out of argv/env', async () => {
  const captured = {};
  const spawnImpl = (command, args, options) => {
    captured.command = command;
    captured.args = args;
    captured.options = options;
    captured.optionPath = args[0].startsWith('--defaults-extra-file=')
      ? args[0].slice('--defaults-extra-file='.length)
      : '';
    captured.optionContent = captured.optionPath ? readFileSync(captured.optionPath, 'utf8') : '';
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    setImmediate(() => child.emit('close', 0, null));
    return child;
  };

  const output = await defaultProbeRunner({
    dbConfig: { host: '127.0.0.1', port: '3306', user: 'tester', password: 'dummy-probe-password' },
    sql: 'SELECT 1',
    spawnImpl,
  });

  assert.equal(output, '');
  assert.equal(captured.command, 'mysql');
  assert.ok(captured.args[0].startsWith('--defaults-extra-file='));
  assert.equal(captured.args.join(' ').includes('dummy-probe-password'), false);
  assert.equal(captured.args.join(' ').includes('--password'), false);
  assert.equal(captured.options.env.MYSQL_PWD, undefined);
  assert.equal(captured.options.env.DB_PASSWORD, undefined);
  assert.equal(captured.options.env.BACKUP_ENCRYPTION_KEY, undefined);
  assert.match(captured.optionContent, /\[client\]/);
  assert.match(captured.optionContent, /dummy-probe-password/);
  assert.equal(existsSync(captured.optionPath), false);
  assert.equal(existsSync(dirname(captured.optionPath)), false);
});

test('defaultProbeRunner fails closed and cleans up on a non-zero exit', async () => {
  let optionPath = '';
  const spawnImpl = (command, args) => {
    optionPath = args[0].slice('--defaults-extra-file='.length);
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    setImmediate(() => {
      child.stderr.write('ERROR 1045 (28000): Access denied');
      child.emit('close', 1, null);
    });
    return child;
  };

  await assert.rejects(
    defaultProbeRunner({
      dbConfig: { host: '127.0.0.1', port: '3306', user: 'tester', password: 'dummy-fail-password' },
      sql: 'SELECT 1',
      spawnImpl,
    }),
    /Safety probe failed/,
  );
  assert.equal(existsSync(optionPath), false);
});

test('defaultProbeRunner rejects explicit tlsCliArgs without mysqlBin before spawning', () => {
  let spawned = false;
  const spawnImpl = () => {
    spawned = true;
    throw new Error('spawn must not be called');
  };
  const options = {
    dbConfig: { host: '127.0.0.1', port: '3306', user: 'tester', password: 'dummy-probe-password' },
    sql: 'SELECT 1',
    spawnImpl,
    tlsCliArgs: ['--ssl', '--skip-ssl-verify-server-cert'],
  };
  assert.throws(
    () => defaultProbeRunner(options),
    (error) => error instanceof RestoreSafetyError
      && /explicit tlsCliArgs require an explicit non-empty mysqlBin/i.test(error.message),
  );
  assert.throws(
    () => defaultProbeRunner({ ...options, mysqlBin: '   ' }),
    (error) => error instanceof RestoreSafetyError
      && /explicit tlsCliArgs require an explicit non-empty mysqlBin/i.test(error.message),
  );
  assert.equal(spawned, false);
});

test('both mysql spawn sites use the approved option-file mechanism', () => {
  const text = readFileSync('backend/scripts/restore.js', 'utf8');
  assert.equal((text.match(/env: buildMysqlChildEnv\(/g) || []).length, 2);
  assert.equal((text.match(/`--defaults-extra-file=\$\{credentials\.path\}`/g) || []).length, 2);
  assert.equal((text.match(/MYSQL_PWD\s*:/g) || []).length, 0);
  assert.equal((text.match(/env: \{ \.\.\.process\.env/g) || []).length, 0);
});
