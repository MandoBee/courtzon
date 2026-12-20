// ============================================================================
// CourtZon — CZ-035-B (G4-03) mysqldump spawn + cleanup lifecycle
//
// SAFETY: no real database, no real mysqldump, no Docker, no S3, no network.
// `node:child_process.spawn` is mocked; the fake child streams a tiny SQL
// payload so the real pipeline (gzip → AES-GCM → limiter → file) still runs.
// `node:fs.rmSync` is selectively mocked only to simulate cleanup failures.
// ============================================================================
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const { spawnMock, spawnSyncMock, logEntries, rmSyncMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  spawnSyncMock: vi.fn(),
  logEntries: [] as Array<{ level: string; payload?: any; message?: string }>,
  rmSyncMock: vi.fn(),
}));

vi.mock('node:child_process', () => ({ spawn: spawnMock, spawnSync: spawnSyncMock }));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    rmSync: (...args: any[]) => rmSyncMock(...args),
  };
});

vi.mock('../../../shared/utils/logger.js', () => {
  const logger = {
    info: (payload?: any, message?: string) =>
      logEntries.push({ level: 'info', payload, message }),
    warn: (payload?: any, message?: string) =>
      logEntries.push({ level: 'warn', payload, message }),
    error: (payload?: any, message?: string) =>
      logEntries.push({ level: 'error', payload, message }),
    debug: () => undefined,
  };
  return { createModuleLogger: () => logger, logger };
});

type BackupModule = typeof import('../backup.service.js');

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
  'S3_ACCESS_KEY',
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

const ENV_KEYS = [
  'BACKUP_DIR',
  'BACKUP_ENCRYPTION_KEY',
  'DB_BACKUP_USER',
  'DB_BACKUP_PASSWORD',
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'DB_TLS_MODE',
  'COURTZON_MIGRATION_ENV',
  'NODE_ENV',
  'S3_REQUIRED',
  'S3_BUCKET',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
  'S3_ENDPOINT',
  'S3_REGION',
  'BACKUP_REQUIRE_SIDECAR',
];

let service: BackupModule;
let tempRoot: string;
let backupDir: string;
let realRmSync: typeof import('node:fs').rmSync;
const savedEnv: Record<string, string | undefined> = {};

interface FakeChildOptions {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  emitClose?: boolean;
  emitError?: boolean;
}

function fakeDumpChild(options: FakeChildOptions = {}): any {
  const {
    stdout = 'CREATE TABLE t (id INT);\n',
    stderr = '',
    exitCode = 0,
    emitClose = true,
    emitError = false,
  } = options;

  const child: any = new EventEmitter();
  child.pid = 4242;
  child.killed = false;
  child.kill = vi.fn(() => true);
  child.stdout = Readable.from([Buffer.from(stdout)]);
  child.stderr = new PassThrough();

  queueMicrotask(() => {
    if (stderr) child.stderr.write(stderr);
    if (emitError) {
      child.emit('error', new Error('spawn failed (simulated)'));
      return;
    }
    if (emitClose) {
      setImmediate(() => child.emit('close', exitCode, null));
    }
  });

  return child;
}

function optionFileFromLastSpawn(): string {
  const call = spawnMock.mock.calls.at(-1);
  expect(call).toBeDefined();
  const args = call![1] as string[];
  expect(args[0]).toMatch(/^--defaults-extra-file=/);
  return (args[0] as string).slice('--defaults-extra-file='.length);
}

beforeAll(async () => {
  realRmSync = (await vi.importActual<typeof import('node:fs')>('node:fs')).rmSync;
  rmSyncMock.mockImplementation(realRmSync);

  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

  tempRoot = mkdtempSync(join(tmpdir(), 'cz-backup-spawn-'));
  backupDir = join(tempRoot, 'backups');
  mkdirSync(backupDir, { recursive: true });

  process.env.BACKUP_DIR = backupDir;
  process.env.BACKUP_ENCRYPTION_KEY = 'a'.repeat(64);
  process.env.DB_BACKUP_USER = 'courtzon_backup';
  process.env.DB_BACKUP_PASSWORD = 'dummy-db-password';
  process.env.DB_HOST = 'db.internal';
  process.env.DB_PORT = '3306';
  process.env.DB_NAME = 'courtzon_v3';
  process.env.DB_TLS_MODE = 'require';
  process.env.NODE_ENV = 'test';
  spawnSyncMock.mockReturnValue({
    status: 0,
    stdout: 'mysqldump  Ver 8.0.39-0ubuntu0.24.04.1 for Linux on x86_64 ((Ubuntu))',
    stderr: '',
  });
  delete process.env.COURTZON_MIGRATION_ENV;
  delete process.env.S3_REQUIRED;
  delete process.env.S3_BUCKET;
  delete process.env.S3_ACCESS_KEY;
  delete process.env.S3_SECRET_KEY;
  delete process.env.S3_ENDPOINT;
  delete process.env.S3_REGION;
  delete process.env.BACKUP_REQUIRE_SIDECAR;

  service = await import('../backup.service.js');
});

afterEach(() => {
  spawnMock.mockReset();
  logEntries.length = 0;
  rmSyncMock.mockReset();
  rmSyncMock.mockImplementation(realRmSync);

  for (const name of readdirSync(backupDir)) {
    if (
      name.startsWith('courtzon_') ||
      name === '.courtzon-backup.lock' ||
      name.startsWith('.cz-write-probe-')
    ) {
      try {
        realRmSync(join(backupDir, name), { recursive: true, force: true });
      } catch {
        /* best effort */
      }
    }
  }
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  try {
    realRmSync(tempRoot, { recursive: true, force: true });
  } catch {
    /* best effort on Windows when a handle is still open */
  }
});

describe('mysqldump spawn isolation', () => {
  it('spawns with a sanitized env, option file first, and intact TLS args', async () => {
    spawnMock.mockImplementationOnce(() => fakeDumpChild());

    await service.runDatabaseBackup();

    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [command, args, options] = spawnMock.mock.calls[0] as [string, string[], any];

    expect(command).toBe('mysqldump');
    expect(options.stdio).toEqual(['ignore', 'pipe', 'pipe']);
    expect(args[0]).toMatch(/^--defaults-extra-file=.+client\.cnf$/);
    expect(args.filter((arg) => arg.startsWith('--defaults-extra-file='))).toHaveLength(1);

    expect(args).toContain('--ssl');
    expect(args).toContain('--skip-ssl-verify-server-cert');
    expect(args.indexOf('--ssl')).toBeGreaterThan(args.indexOf('--events'));
    expect(args.indexOf('--ssl')).toBeLessThan(args.indexOf('--host=db.internal'));

    for (const key of MANAGED_SECRETS) {
      expect((options.env as NodeJS.ProcessEnv)[key]).toBeUndefined();
    }
    expect((options.env as NodeJS.ProcessEnv).MYSQL_PWD).toBeUndefined();

    const optionFile = (args[0] as string).slice('--defaults-extra-file='.length);
    expect(existsSync(optionFile)).toBe(false);
    expect(existsSync(dirname(optionFile))).toBe(false);

    const artifacts = readdirSync(backupDir).filter((name) => name.endsWith('.sql.gz.enc2'));
    expect(artifacts).toHaveLength(1);
    const bytes = readFileSync(join(backupDir, artifacts[0]));
    expect(bytes.subarray(0, 6).toString('ascii')).toBe('CZBAK2');

    const finished = logEntries.find((entry) => entry.message === 'Backup job finished');
    expect(finished?.payload?.credentialCleanup).toBe('removed');
  });

  it('passes client-aware disable args to mysqldump for MySQL 8 and MariaDB', async () => {
    const cases = [
      {
        version: 'mysqldump  Ver 8.0.39-0ubuntu0.24.04.1 for Linux on x86_64 ((Ubuntu))',
        expected: '--ssl-mode=DISABLED',
      },
      {
        version: 'mysqldump  Ver 10.19 Distrib 10.11.13-MariaDB, for debian-linux-gnu (x86_64)',
        expected: '--skip-ssl',
      },
    ];

    for (const testCase of cases) {
      spawnMock.mockReset();
      spawnSyncMock.mockClear();
      process.env.DB_TLS_MODE = 'disable';
      spawnSyncMock.mockReturnValueOnce({ status: 0, stdout: testCase.version, stderr: '' });
      spawnMock.mockImplementationOnce(() => fakeDumpChild());
      try {
        await service.runDatabaseBackup();
      } finally {
        process.env.DB_TLS_MODE = 'require';
      }

      expect(spawnSyncMock).toHaveBeenCalledTimes(1);
      const [probeCommand, probeArgs] = spawnSyncMock.mock.calls[0] as [string, string[]];
      expect(probeCommand).toBe('mysqldump');
      expect(probeArgs).toEqual(['--version']);

      const [command, args] = spawnMock.mock.calls[0] as [string, string[]];
      expect(command).toBe(probeCommand);
      expect(args).toContain(testCase.expected);
      if (testCase.expected === '--ssl-mode=DISABLED') {
        expect(args).not.toContain('--skip-ssl');
      } else {
        expect(args).not.toContain('--ssl-mode=DISABLED');
      }
    }
  });

  it('fails closed before spawn when disable mysqldump identity is unknown', async () => {
    spawnSyncMock.mockClear();
    spawnSyncMock.mockReturnValueOnce({ status: 0, stdout: 'mystery-client 1.0', stderr: '' });
    process.env.DB_TLS_MODE = 'disable';
    try {
      await expect(service.runDatabaseBackup()).rejects.toThrow(/could not be identified/);
    } finally {
      process.env.DB_TLS_MODE = 'require';
    }
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('keeps stderr handling and removes the credential file after a normal failure', async () => {
    spawnMock.mockImplementationOnce(() =>
      fakeDumpChild({ exitCode: 2, stderr: 'access denied for dump user' }),
    );

    await expect(service.runDatabaseBackup()).rejects.toThrow(/access denied for dump user/);

    const optionFile = optionFileFromLastSpawn();
    expect(existsSync(optionFile)).toBe(false);
    expect(existsSync(dirname(optionFile))).toBe(false);
  });

  it('keeps a completed backup and releases the lock when credential deletion fails', async () => {
    rmSyncMock.mockImplementation((target: any, options: any) => {
      if (typeof target === 'string' && target.includes('cz-backup-cred-')) {
        throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
      }
      return realRmSync(target, options);
    });

    try {
      spawnMock.mockImplementationOnce(() => fakeDumpChild());
      await service.runDatabaseBackup();

      const optionFile = optionFileFromLastSpawn();
      const credentialDir = dirname(optionFile);

      // The credential directory is retained...
      expect(existsSync(credentialDir)).toBe(true);
      // ...but the backup completed and the lock was released.
      expect(existsSync(join(backupDir, '.courtzon-backup.lock'))).toBe(false);
      const artifacts = readdirSync(backupDir).filter((name) => name.endsWith('.sql.gz.enc2'));
      expect(artifacts).toHaveLength(1);

      const failure = logEntries.find(
        (entry) =>
          entry.level === 'error' &&
          entry.payload?.event === 'backup.credential_cleanup_failed',
      );
      expect(failure).toBeDefined();
      expect(failure!.payload.credentialDirectory).toBe(credentialDir);
      expect(failure!.payload.errorCode).toBe('EPERM');
      expect(failure!.payload.errorName).toBe('Error');
      expect(JSON.stringify(failure)).not.toContain('operation not permitted');
      expect(JSON.stringify(failure)).not.toContain('dummy-db-password');

      const incomplete = logEntries.find(
        (entry) => entry.payload?.event === 'backup.credential_cleanup_incomplete',
      );
      expect(incomplete).toBeDefined();

      realRmSync(credentialDir, { recursive: true, force: true });
    } finally {
      rmSyncMock.mockImplementation(realRmSync);
    }
  });

  it('preserves the credential directory when closure cannot be confirmed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      spawnMock.mockImplementationOnce(() =>
        fakeDumpChild({ emitError: true, emitClose: false }),
      );

      const promise = service.runDatabaseBackup();
      const assertion = expect(promise).rejects.toThrow(
        /protected credential directory was also preserved/,
      );

      // 5s child-close timeout + 2s stream-close timeouts.
      await vi.advanceTimersByTimeAsync(10_000);
      await assertion;

      const optionFile = optionFileFromLastSpawn();
      expect(existsSync(optionFile)).toBe(true);
      expect(existsSync(dirname(optionFile))).toBe(true);

      // Test hygiene only: the operator removes it after confirming that no
      // mysqldump process is running.
      realRmSync(dirname(optionFile), { recursive: true, force: true });
    } finally {
      vi.useRealTimers();
    }
  });
});
