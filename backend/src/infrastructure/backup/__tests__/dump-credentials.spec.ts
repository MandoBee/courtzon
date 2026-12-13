import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DUMP_CHILD_ENV_PASSTHROUGH,
  buildDumpChildEnv,
  createDumpOptionFile,
  listCredentialDirectories,
} from '../dump-credentials.js';

const { rmSyncMock, writeFileSyncMock, lstatSyncMock } = vi.hoisted(() => ({
  rmSyncMock: vi.fn(),
  writeFileSyncMock: vi.fn(),
  lstatSyncMock: vi.fn(),
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    rmSync: (...args: any[]) => rmSyncMock(...args),
    writeFileSync: (...args: any[]) => writeFileSyncMock(...args),
    lstatSync: (...args: any[]) => lstatSyncMock(...args),
  };
});

const MANAGED_SECRETS = [
  'SESSION_SECRET',
  'DB_PASSWORD',
  'DB_BACKUP_PASSWORD',
  'REDIS_PASSWORD',
  'PAYMOB_API_KEY',
  'PAYMOB_SECRET',
  'PAYMOB_HMAC_SECRET',
  'METRICS_TOKEN',
  'S3_SECRET_KEY',
  'S3_ACCESS_KEY_ID',
  'BACKUP_ENCRYPTION_KEY',
  'API_DOCS_TOKEN',
  'MAIL_PASS',
  'MYSQL_ROOT_PASSWORD',
  'MYSQL_PASSWORD',
  'MYSQL_PWD',
  'GRAFANA_PASSWORD',
  'SUPER_ADMIN_PASSWORD',
  'JWT_SECRET',
  'SECRET_KEY',
  'CZ_SECRET_FD_DB_PASSWORD',
  'CZ_SECRET_FD_BACKUP_ENCRYPTION_KEY',
];

const openFiles: Array<{ cleanup(): unknown }> = [];
let realRmSync: typeof import('node:fs').rmSync;
let realWriteFileSync: typeof import('node:fs').writeFileSync;
let realLstatSync: typeof import('node:fs').lstatSync;

beforeAll(async () => {
  const actualFs = await vi.importActual<typeof import('node:fs')>('node:fs');
  realRmSync = actualFs.rmSync;
  realWriteFileSync = actualFs.writeFileSync;
  realLstatSync = actualFs.lstatSync;
  rmSyncMock.mockImplementation(realRmSync);
  writeFileSyncMock.mockImplementation(realWriteFileSync);
  lstatSyncMock.mockImplementation(realLstatSync);
});

afterEach(() => {
  rmSyncMock.mockReset();
  writeFileSyncMock.mockReset();
  lstatSyncMock.mockReset();

  rmSyncMock.mockImplementation(realRmSync);
  writeFileSyncMock.mockImplementation(realWriteFileSync);
  lstatSyncMock.mockImplementation(realLstatSync);

  while (openFiles.length > 0) {
    openFiles.pop()!.cleanup();
  }
});

afterAll(() => {
  rmSyncMock.mockReset();
  writeFileSyncMock.mockReset();
  lstatSyncMock.mockReset();
});

describe('buildDumpChildEnv', () => {
  it('forwards only allowlisted non-secret variables', () => {
    const source = {
      PATH: '/usr/bin',
      HOME: '/home/appuser',
      LANG: 'C',
      TZ: 'UTC',
      SSL_CERT_FILE: '/etc/ssl/cert.pem',
      SESSION_SECRET: 'dummy-session',
      DB_PASSWORD: 'dummy-db',
      DB_BACKUP_PASSWORD: 'dummy-backup',
      REDIS_PASSWORD: 'dummy-redis',
      PAYMOB_SECRET: 'dummy-paymob',
      BACKUP_ENCRYPTION_KEY: 'dummy-key',
      S3_SECRET_KEY: 'dummy-s3',
      MYSQL_PWD: 'dummy-pwd',
      CZ_SECRET_FD_DB_PASSWORD: '3',
      UNRELATED: 'value',
    } as NodeJS.ProcessEnv;

    const env = buildDumpChildEnv(source);

    for (const key of MANAGED_SECRETS) {
      expect(env[key]).toBeUndefined();
    }
    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe('/home/appuser');
    expect(env.LANG).toBe('C');
    expect(env.TZ).toBe('UTC');
    expect(env.SSL_CERT_FILE).toBe('/etc/ssl/cert.pem');
    expect(env.UNRELATED).toBeUndefined();

    for (const key of Object.keys(env)) {
      expect(DUMP_CHILD_ENV_PASSTHROUGH as readonly string[]).toContain(key);
    }
  });

  it('never forwards the password value under any name', () => {
    const env = buildDumpChildEnv({
      DB_BACKUP_PASSWORD: 'dummy-password',
      MYSQL_PWD: 'dummy-password',
    } as NodeJS.ProcessEnv);
    expect(Object.values(env)).not.toContain('dummy-password');
  });

  it('a real child process receives none of the managed secrets', () => {
    const source = {
      PATH: process.env.PATH,
      DB_PASSWORD: 'dummy-db-password',
      DB_BACKUP_PASSWORD: 'dummy-backup-password',
      SESSION_SECRET: 'dummy-session-secret',
      REDIS_PASSWORD: 'dummy-redis-password',
      PAYMOB_SECRET: 'dummy-paymob-secret',
      BACKUP_ENCRYPTION_KEY: 'dummy-backup-key',
      S3_SECRET_KEY: 'dummy-s3-key',
      MYSQL_PWD: 'dummy-legacy-pwd',
    } as NodeJS.ProcessEnv;

    const result = spawnSync(
      process.execPath,
      ['-e', 'process.stdout.write(JSON.stringify(process.env))'],
      { env: buildDumpChildEnv(source), encoding: 'utf8' },
    );

    expect(result.status).toBe(0);
    const childEnv = JSON.parse(result.stdout) as NodeJS.ProcessEnv;
    for (const key of MANAGED_SECRETS) {
      expect(childEnv[key]).toBeUndefined();
    }
  });

  it('keeps every variable required by the shared JS helper', () => {
    const js = readFileSync(
      new URL('../../../../scripts/mysql-credentials.js', import.meta.url),
      'utf8',
    );
    const start = js.indexOf('MYSQL_CHILD_ENV_PASSTHROUGH');
    const end = js.indexOf(']', start);
    const keys = [...js.slice(start, end).matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(DUMP_CHILD_ENV_PASSTHROUGH as readonly string[]).toContain(key);
    }
  });
});

describe('createDumpOptionFile', () => {
  it('writes a 0600 [client] file inside a 0700 directory and cleans up', () => {
    const credentials = createDumpOptionFile('p"a\\ss\nword');
    openFiles.push(credentials);

    expect(existsSync(credentials.path)).toBe(true);
    expect(credentials.directory).toBe(dirname(credentials.path));
    expect(readFileSync(credentials.path, 'utf8')).toBe(
      '[client]\npassword="p\\"a\\\\ss\\nword"\n',
    );

    if (process.platform !== 'win32') {
      expect(statSync(credentials.path).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(credentials.path)).mode & 0o777).toBe(0o700);
    }

    const result = credentials.cleanup();
    expect(result).toEqual({ ok: true, directoryAbsent: true });
    expect(existsSync(credentials.path)).toBe(false);
    expect(existsSync(dirname(credentials.path))).toBe(false);

    // Idempotent after confirmed removal.
    expect(credentials.cleanup()).toEqual({ ok: true, directoryAbsent: true });
  });

  it('refuses an empty password instead of writing an empty option file', () => {
    expect(() => createDumpOptionFile('')).toThrow(/non-empty/);
  });

  it('reports a failed deletion, keeps the file, and permits a safe retry', () => {
    const credentials = createDumpOptionFile('dummy-password');
    openFiles.push(credentials);

    rmSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' });
    });

    const first = credentials.cleanup();
    expect(first.ok).toBe(false);
    expect(first.directoryAbsent).toBe(false);
    expect(first.errorCode).toBe('EACCES');
    expect(existsSync(credentials.directory)).toBe(true);

    // Retry uses the real rmSync and must succeed.
    const second = credentials.cleanup();
    expect(second.ok).toBe(true);
    expect(second.directoryAbsent).toBe(true);
    expect(existsSync(credentials.directory)).toBe(false);
  });

  it('does not report success when rmSync returns but the directory still exists', () => {
    const credentials = createDumpOptionFile('dummy-password');
    openFiles.push(credentials);

    rmSyncMock.mockImplementationOnce(() => undefined);

    const result = credentials.cleanup();
    expect(result.ok).toBe(false);
    expect(result.directoryAbsent).toBe(false);
    expect(existsSync(credentials.directory)).toBe(true);

    const retry = credentials.cleanup();
    expect(retry.ok).toBe(true);
    expect(existsSync(credentials.directory)).toBe(false);
  });

  it('stays unconfirmed and retryable when rmSync appears successful but lstatSync fails', () => {
    const credentials = createDumpOptionFile('dummy-password');
    openFiles.push(credentials);

    rmSyncMock.mockImplementationOnce(() => undefined);
    lstatSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('raw filesystem text: hunter2'), {
        name: 'LeakySecretName',
        code: 'EACCES',
      });
    });

    const first = credentials.cleanup();
    expect(first.ok).toBe(false);
    expect(first.directoryAbsent).toBe(false);
    expect(first.errorCode).toBe('EACCES');
    expect(first.errorName).toBe('Error');
    expect(JSON.stringify(first)).not.toContain('hunter2');
    expect(JSON.stringify(first)).not.toContain('LeakySecretName');
    expect(existsSync(credentials.directory)).toBe(true);

    const retry = credentials.cleanup();
    expect(retry).toEqual({ ok: true, directoryAbsent: true });
    expect(existsSync(credentials.directory)).toBe(false);
  });

  it('treats ENOENT from lstat as confirmed absence', () => {
    const credentials = createDumpOptionFile('dummy-password');
    openFiles.push(credentials);

    realRmSync(credentials.directory, { recursive: true, force: true });
    rmSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    });

    expect(credentials.cleanup()).toEqual({ ok: true, directoryAbsent: true });
  });

  it('filters arbitrary error names and codes out of cleanup metadata', () => {
    const credentials = createDumpOptionFile('dummy-password');
    openFiles.push(credentials);

    rmSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('raw filesystem text: hunter2'), {
        name: 'LeakySecretName',
        code: 'E_SECRET_LEAK',
      });
    });

    const result = credentials.cleanup();
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('UNKNOWN');
    expect(result.errorName).toBe('Error');
    expect(JSON.stringify(result)).not.toContain('hunter2');
    expect(JSON.stringify(result)).not.toContain('E_SECRET_LEAK');
    expect(JSON.stringify(result)).not.toContain('raw filesystem text');

    expect(credentials.cleanup().ok).toBe(true);
  });

  it('sanitizes creation failures and never falls back to MYSQL_PWD', () => {
    writeFileSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('raw filesystem text: hunter2'), {
        name: 'LeakySecretName',
        code: 'EACCES',
      });
    });

    let message = '';
    try {
      createDumpOptionFile('dummy-password');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toMatch(/reason: EACCES/);
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('raw filesystem text');
    expect(message).not.toContain('MYSQL_PWD');
  });

  it('retains the directory and reports only safe metadata when creation and removal both fail', () => {
    const passwordSentinel = 'dummy-password-should-not-appear';

    writeFileSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error(`raw filesystem text: ${passwordSentinel}`), {
        name: 'LeakySecretName',
        code: 'EACCES',
      });
    });

    rmSyncMock.mockImplementationOnce(() => {
      throw Object.assign(new Error(`remove denied: ${passwordSentinel}`), {
        name: 'LeakySecretName',
        code: 'EPERM',
      });
    });

    let message = '';
    try {
      createDumpOptionFile(passwordSentinel);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    const match = message.match(/directory retained: ([^\s)]+)/);
    expect(match).not.toBeNull();
    const retainedDir = match![1];

    try {
      expect(message).toMatch(/Could not create the protected mysqldump credential file/);
      expect(message).toMatch(/reason: EPERM/);
      expect(message).not.toContain(passwordSentinel);
      expect(message).not.toContain('raw filesystem text');
      expect(message).not.toContain('remove denied');
      expect(message).not.toContain('LeakySecretName');
      expect(message).not.toContain('MYSQL_PWD');

      expect(existsSync(retainedDir)).toBe(true);
      if (process.platform !== 'win32') {
        expect(statSync(retainedDir).mode & 0o777).toBe(0o700);
      }
    } finally {
      realRmSync(retainedDir, { recursive: true, force: true });
    }
  });
});

describe('listCredentialDirectories', () => {
  it('lists only cz-backup-cred-* directories without reading contents', () => {
    const base = mkdtempSync(join(tmpdir(), 'cz-cred-scan-'));
    const match = join(base, 'cz-backup-cred-test');
    mkdirSync(match, { mode: 0o700 });
    mkdirSync(join(base, 'other'), { mode: 0o700 });
    try {
      const found = listCredentialDirectories(base);
      expect(found.map((item) => item.directory)).toEqual([match]);
      expect(found[0].mode).toMatch(/^[0-7]{3}$/);
      expect(found[0].ownerUid === null || typeof found[0].ownerUid === 'number').toBe(true);
    } finally {
      realRmSync(base, { recursive: true, force: true });
    }
  });
});
