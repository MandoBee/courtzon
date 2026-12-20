import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it, vi } from 'vitest';

import {
  DATABASE_ENVIRONMENTS,
  DB_TLS_MODES,
  DbTlsPolicyError,
  classifyDatabaseEnvironment,
  describeDbTlsPolicy,
  detectCliClientKind,
  isLocalDatabaseEnvironment,
  resolveCliClient,
  resolveDbTlsPolicy,
} from '../../../scripts/db-tls.js';

const FIXTURE_CA = fileURLToPath(new URL('./fixtures/test-ca.pem', import.meta.url));
const SHELL_LIB = fileURLToPath(new URL('../../../scripts/db-tls.sh', import.meta.url));

const tempDirs: string[] = [];
function tempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'cz-dbtls-'));
  tempDirs.push(dir);
  const file = join(dir, name);
  writeFileSync(file, content);
  return file;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const LOCAL_ENV = { COURTZON_MIGRATION_ENV: 'local' } as NodeJS.ProcessEnv;
const PROD_ENV = {
  COURTZON_MIGRATION_ENV: 'production',
  NODE_ENV: 'production',
} as NodeJS.ProcessEnv;
const UNKNOWN_ENV = {} as NodeJS.ProcessEnv;

// ── environment classification ───────────────────────────────────────────────
describe('environment classification', () => {
  it('treats an explicit COURTZON_MIGRATION_ENV=local as local', () => {
    expect(classifyDatabaseEnvironment({ COURTZON_MIGRATION_ENV: 'local' })).toBe('local');
    expect(isLocalDatabaseEnvironment({ COURTZON_MIGRATION_ENV: 'local' })).toBe(true);
  });

  it('treats any other explicit COURTZON_MIGRATION_ENV as non-local', () => {
    expect(classifyDatabaseEnvironment({ COURTZON_MIGRATION_ENV: 'production' })).toBe('non-local');
    expect(classifyDatabaseEnvironment({ COURTZON_MIGRATION_ENV: 'staging' })).toBe('non-local');
  });

  it('lets an explicit non-local migration environment win over NODE_ENV', () => {
    expect(
      classifyDatabaseEnvironment({
        COURTZON_MIGRATION_ENV: 'production',
        NODE_ENV: 'development',
      }),
    ).toBe('non-local');
  });

  it('falls back to NODE_ENV development/test when the migration env is unset', () => {
    expect(classifyDatabaseEnvironment({ NODE_ENV: 'development' })).toBe('local');
    expect(classifyDatabaseEnvironment({ NODE_ENV: 'test' })).toBe('local');
  });

  it('treats NODE_ENV=production or any other value as non-local', () => {
    expect(classifyDatabaseEnvironment({ NODE_ENV: 'production' })).toBe('non-local');
    expect(classifyDatabaseEnvironment({ NODE_ENV: 'staging' })).toBe('non-local');
  });

  it('reports UNKNOWN when both signals are absent or empty — never local', () => {
    expect(classifyDatabaseEnvironment({})).toBe('unknown');
    expect(classifyDatabaseEnvironment({ NODE_ENV: '', COURTZON_MIGRATION_ENV: '' })).toBe('unknown');
    expect(classifyDatabaseEnvironment({ NODE_ENV: '   ', COURTZON_MIGRATION_ENV: '  ' })).toBe('unknown');
    expect(isLocalDatabaseEnvironment({})).toBe(false);
  });

  it('trims and lowercases the environment signals', () => {
    expect(classifyDatabaseEnvironment({ COURTZON_MIGRATION_ENV: ' LOCAL ' })).toBe('local');
    expect(classifyDatabaseEnvironment({ NODE_ENV: ' PRODUCTION ' })).toBe('non-local');
    expect(classifyDatabaseEnvironment({ NODE_ENV: '\tDevelopment\n' })).toBe('local');
    expect(classifyDatabaseEnvironment({ COURTZON_MIGRATION_ENV: 'lo cal' })).toBe('non-local');
  });

  it('supports exactly three environment classes', () => {
    expect(DATABASE_ENVIRONMENTS).toEqual(['local', 'non-local', 'unknown']);
  });
});

// ── modes ────────────────────────────────────────────────────────────────────
describe('disable mode', () => {
  it('is the compatibility default for the explicit local environment', () => {
    const policy = resolveDbTlsPolicy({ ...LOCAL_ENV }, { cliClientKind: 'mariadb' });
    expect(policy.mode).toBe('disable');
    expect(policy.environment).toBe('local');
    expect(policy.local).toBe(true);
    expect(policy.warnings).toEqual([]);
    expect(policy.mysql2).not.toHaveProperty('ssl');
    expect(policy.cliArgs).toEqual(['--skip-ssl']);
  });

  it('is selectable explicitly and maps to plaintext in both runtimes', () => {
    const policy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { cliClientKind: 'mariadb' },
    );
    expect(policy.mode).toBe('disable');
    expect(policy.mysql2).not.toHaveProperty('ssl');
    expect(policy.cliArgs).toEqual(['--skip-ssl']);
    expect(describeDbTlsPolicy(policy)).toContain('plaintext');
  });

  it('maps MySQL 8 disable CLI flags while preserving mysql2 plaintext', () => {
    const policy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { cliClientKind: 'mysql' },
    );
    expect(policy.mode).toBe('disable');
    expect(policy.mysql2).not.toHaveProperty('ssl');
    expect(policy.cliArgs).toEqual(['--ssl-mode=DISABLED']);
  });

  it('warns loudly (but does not fail) when explicitly selected outside local', () => {
    const policy = resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'disable' });
    expect(policy.mode).toBe('disable');
    expect(policy.warnings).toHaveLength(1);
    expect(policy.warnings[0]).toContain('NOT encrypted');
    expect(policy.warnings[0]).toContain('non-local');
  });

  it('warns with a distinct message in an UNKNOWN environment', () => {
    const policy = resolveDbTlsPolicy({ ...UNKNOWN_ENV, DB_TLS_MODE: 'disable' });
    expect(policy.mode).toBe('disable');
    expect(policy.environment).toBe('unknown');
    expect(policy.warnings).toHaveLength(1);
    expect(policy.warnings[0]).toContain('cannot be classified');
    expect(policy.warnings[0]).toContain('NOT encrypted');
  });

  it('never becomes the implicit non-local default', () => {
    expect(() => resolveDbTlsPolicy({ ...PROD_ENV })).toThrow(DbTlsPolicyError);
    expect(() => resolveDbTlsPolicy({ ...PROD_ENV })).toThrow(/DB_TLS_MODE is not set/);
  });
});

describe('require mode', () => {
  it('requires encryption without certificate verification', () => {
    const policy = resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: 'require' });
    expect(policy.mode).toBe('require');
    expect(policy.mysql2.ssl).toEqual({ rejectUnauthorized: false });
    expect(policy.cliArgs).toEqual(['--ssl', '--skip-ssl-verify-server-cert']);
    expect(policy.warnings).toEqual([]);
  });

  it('does not warn and does not fall back when used in production', () => {
    const policy = resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'require' });
    expect(policy.mode).toBe('require');
    expect(policy.warnings).toEqual([]);
  });
});

describe('verify-ca mode', () => {
  it('enables chain and hostname verification with the configured CA', () => {
    const policy = resolveDbTlsPolicy({
      ...PROD_ENV,
      DB_TLS_MODE: 'verify-ca',
      DB_TLS_CA_PATH: FIXTURE_CA,
    });
    expect(policy.mode).toBe('verify-ca');
    expect(policy.caPath).toBe(FIXTURE_CA);
    expect(policy.mysql2.ssl?.rejectUnauthorized).toBe(true);
    expect(policy.mysql2.ssl?.verifyIdentity).toBe(true);
    expect(policy.mysql2.ssl?.ca).toHaveLength(1);
    expect(policy.mysql2.ssl?.ca?.[0]).toContain('BEGIN CERTIFICATE');
    expect(policy.cliArgs).toEqual([
      '--ssl',
      `--ssl-ca=${FIXTURE_CA}`,
      '--ssl-verify-server-cert',
    ]);
  });

  it('fails fast when DB_TLS_CA_PATH is missing', () => {
    expect(() => resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'verify-ca' })).toThrow(
      /DB_TLS_CA_PATH/,
    );
  });

  it('fails fast when the CA path does not exist', () => {
    expect(() =>
      resolveDbTlsPolicy({
        ...PROD_ENV,
        DB_TLS_MODE: 'verify-ca',
        DB_TLS_CA_PATH: join(tmpdir(), 'cz-does-not-exist-ca.pem'),
      }),
    ).toThrow(/does not exist or is not accessible/);
  });

  it('fails fast when the CA path is not a regular file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cz-dbtls-dir-'));
    tempDirs.push(dir);
    expect(() =>
      resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: dir }),
    ).toThrow(/not a regular file/);
  });

  it('fails fast when the CA file is empty', () => {
    const empty = tempFile('empty-ca.pem', '');
    expect(() =>
      resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: empty }),
    ).toThrow(/not a PEM certificate/);
  });

  it('fails fast when the CA file is not PEM', () => {
    const junk = tempFile('junk-ca.pem', 'not a certificate at all\n');
    expect(() =>
      resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: junk }),
    ).toThrow(/not a PEM certificate/);
  });

  it('fails fast when the PEM header is present but the payload is invalid', () => {
    const broken = tempFile(
      'broken-ca.pem',
      '-----BEGIN CERTIFICATE-----\nbm90LWEtY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----\n',
    );
    expect(() =>
      resolveDbTlsPolicy({ ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: broken }),
    ).toThrow(/invalid certificate/);
  });

  it('fails fast on a CA path containing whitespace (shell and Node must agree)', () => {
    expect(() =>
      resolveDbTlsPolicy({
        ...PROD_ENV,
        DB_TLS_MODE: 'verify-ca',
        DB_TLS_CA_PATH: '/certs/ca with space.pem',
      }),
    ).toThrow(/whitespace/);
  });
});

// ── UNKNOWN environment ──────────────────────────────────────────────────────
describe('UNKNOWN environment', () => {
  it('fails closed when DB_TLS_MODE is unset', () => {
    expect(() => resolveDbTlsPolicy({ ...UNKNOWN_ENV })).toThrow(DbTlsPolicyError);
    expect(() => resolveDbTlsPolicy({ ...UNKNOWN_ENV })).toThrow(/cannot be classified/);
    expect(() => resolveDbTlsPolicy({ ...UNKNOWN_ENV })).toThrow(/Refusing to infer local plaintext/);
  });

  it('accepts an explicit valid mode', () => {
    const require = resolveDbTlsPolicy({ ...UNKNOWN_ENV, DB_TLS_MODE: 'require' });
    expect(require.mode).toBe('require');
    expect(require.environment).toBe('unknown');
    expect(require.warnings).toEqual([]);

    const verify = resolveDbTlsPolicy({
      ...UNKNOWN_ENV,
      DB_TLS_MODE: 'verify-ca',
      DB_TLS_CA_PATH: FIXTURE_CA,
    });
    expect(verify.mode).toBe('verify-ca');
    expect(verify.environment).toBe('unknown');
  });

  it('does not invent a local default while the environment is unknown', () => {
    expect(() => resolveDbTlsPolicy({ ...UNKNOWN_ENV })).toThrow(/DB_TLS_MODE is not set/);
  });
});

// ── validation ───────────────────────────────────────────────────────────────
describe('validation', () => {
  it('fails fast on an unknown mode and lists the supported ones', () => {
    expect(() => resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: 'preferred' })).toThrow(
      /Invalid DB_TLS_MODE "preferred".*disable, require, verify-ca/s,
    );
  });

  it('normalises case and surrounding whitespace', () => {
    expect(resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: ' REQUIRE ' }).mode).toBe('require');
    expect(resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: ' disAble\t' }).mode).toBe('disable');
    expect(
      resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: '\nVerify-CA ', DB_TLS_CA_PATH: FIXTURE_CA })
        .mode,
    ).toBe('verify-ca');
  });

  it('rejects internal whitespace identically instead of stripping it', () => {
    expect(() => resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: 'dis able' })).toThrow(
      /Invalid DB_TLS_MODE "dis able"/,
    );
    expect(() => resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: 'ver ify-ca' })).toThrow(
      /Invalid DB_TLS_MODE/,
    );
  });

  it('supports exactly three modes', () => {
    expect(DB_TLS_MODES).toEqual(['disable', 'require', 'verify-ca']);
  });
});

// ── secrets ──────────────────────────────────────────────────────────────────
describe('secret hygiene', () => {
  const SECRET = 'sup3r-secret-password-value';
  const base = { ...PROD_ENV, DB_PASSWORD: SECRET, MYSQL_ROOT_PASSWORD: SECRET };

  it('never leaks credentials in policy errors', () => {
    const cases: Array<Record<string, string>> = [
      { DB_TLS_MODE: 'nonsense' },
      { DB_TLS_MODE: 'verify-ca' },
      { DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: '/nonexistent/ca.pem' },
    ];
    for (const envCase of cases) {
      try {
        resolveDbTlsPolicy({ ...base, ...envCase });
        throw new Error('expected resolveDbTlsPolicy to throw');
      } catch (error) {
        expect(String((error as Error).message)).not.toContain(SECRET);
      }
    }
  });

  it('never leaks credentials in the unknown-environment error', () => {
    try {
      resolveDbTlsPolicy({ DB_PASSWORD: SECRET, MYSQL_ROOT_PASSWORD: SECRET });
      throw new Error('expected resolveDbTlsPolicy to throw');
    } catch (error) {
      expect(String((error as Error).message)).not.toContain(SECRET);
    }
  });

  it('never leaks credentials in the log-safe description', () => {
    const policy = resolveDbTlsPolicy({ ...LOCAL_ENV, DB_TLS_MODE: 'disable' });
    expect(describeDbTlsPolicy(policy)).not.toContain(SECRET);
  });
});

// ── CLI / mysql2 / shell agreement ───────────────────────────────────────────
describe('CLI and mysql2 agreement', () => {
  const expected = {
    disable: { cli: ['--ssl-mode=DISABLED'], ssl: undefined },
    require: {
      cli: ['--ssl', '--skip-ssl-verify-server-cert'],
      ssl: { rejectUnauthorized: false },
    },
    'verify-ca': {
      cli: ['--ssl', `--ssl-ca=${FIXTURE_CA}`, '--ssl-verify-server-cert'],
      ssl: { rejectUnauthorized: true, verifyIdentity: true },
    },
  } as const;

  for (const mode of DB_TLS_MODES) {
    it(`maps ${mode} to the documented CLI flags and mysql2 options`, () => {
      const policy = resolveDbTlsPolicy(
        {
          ...PROD_ENV,
          DB_TLS_MODE: mode,
          ...(mode === 'verify-ca' ? { DB_TLS_CA_PATH: FIXTURE_CA } : {}),
        },
        mode === 'disable' ? { cliClientKind: 'mysql' } : {},
      );
      expect(policy.cliArgs).toEqual(expected[mode].cli);
      if (expected[mode].ssl === undefined) {
        expect(policy.mysql2).not.toHaveProperty('ssl');
      } else {
        expect(policy.mysql2.ssl).toMatchObject(expected[mode].ssl);
      }
    });
  }

  const bash = findBash();

  const agreementCases: Array<{
    name: string;
    env: NodeJS.ProcessEnv;
    shellMock: ShellClientMock;
    cliClientKind?: 'mysql' | 'mariadb';
  }> = [
    {
      name: 'explicit local default disable (MariaDB)',
      env: { COURTZON_MIGRATION_ENV: 'local' },
      shellMock: 'mariadb',
      cliClientKind: 'mariadb',
    },
    {
      name: 'explicit local + disable (MySQL 8)',
      env: { COURTZON_MIGRATION_ENV: 'local', DB_TLS_MODE: 'disable' },
      shellMock: 'mysql',
      cliClientKind: 'mysql',
    },
    {
      name: 'explicit local + disable (MariaDB)',
      env: { COURTZON_MIGRATION_ENV: 'local', DB_TLS_MODE: 'disable' },
      shellMock: 'mariadb',
      cliClientKind: 'mariadb',
    },
    {
      name: 'padded local + padded mode (MariaDB)',
      env: { COURTZON_MIGRATION_ENV: ' LOCAL ', DB_TLS_MODE: ' disAble ' },
      shellMock: 'mariadb',
      cliClientKind: 'mariadb',
    },
    { name: 'NODE_ENV=test + require', env: { NODE_ENV: 'test', DB_TLS_MODE: 'require' }, shellMock: 'mariadb' },
    { name: 'production + require', env: { COURTZON_MIGRATION_ENV: 'production', DB_TLS_MODE: 'require' }, shellMock: 'mariadb' },
    {
      name: 'unknown + verify-ca',
      env: { DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: FIXTURE_CA },
      shellMock: 'mariadb',
    },
  ];

  for (const testCase of agreementCases) {
    it.skipIf(!bash)(`shell and Node agree: ${testCase.name}`, () => {
      const shell = runShellPolicy(bash as string, testCase.env, testCase.shellMock);
      const policy = resolveDbTlsPolicy(
        testCase.env,
        testCase.cliClientKind ? { cliClientKind: testCase.cliClientKind } : {},
      );

      expect(shell.status).toBe(0);
      expect(shell.mode).toBe(policy.mode);
      expect(shell.args).toBe(policy.cliArgs.join(' '));
      expect(shell.environment).toBe(policy.environment);
    });
  }

  it.skipIf(!bash)('shell and Node reject internal whitespace identically', () => {
    const env = { COURTZON_MIGRATION_ENV: 'local', DB_TLS_MODE: 'dis able' };
    const shell = runShellPolicy(bash as string, env);
    expect(shell.status).not.toBe(0);
    expect(() => resolveDbTlsPolicy(env)).toThrow(/Invalid DB_TLS_MODE "dis able"/);
  });

  it.skipIf(!bash)('shell and Node both fail closed in an UNKNOWN environment', () => {
    const shell = runShellPolicy(bash as string, {});
    expect(shell.status).not.toBe(0);
    expect(shell.environment).toBe('unknown');
    expect(() => resolveDbTlsPolicy({})).toThrow(/cannot be classified/);
  });
});

describe('Node client-aware CLI policy', () => {
  const SECRET = 'sup3r-secret-cli-password';
  type ProbeResult = { status: number | null; stdout: string; stderr: string; error?: Error };
  const ok = (stdout: string, status = 0): ProbeResult => ({ status, stdout, stderr: '' });

  it('detects MySQL 8 and MariaDB from --version output only', () => {
    const mysqlProbe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MYSQL8_VERSION),
    );
    expect(detectCliClientKind({ spawnSyncImpl: mysqlProbe })).toBe('mysql');
    expect(mysqlProbe).toHaveBeenCalledTimes(1);
    expect(mysqlProbe.mock.calls[0][0]).toBe('mysql');
    expect(mysqlProbe.mock.calls[0][1]).toEqual(['--version']);

    const mariaProbe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MARIADB_VERSION),
    );
    expect(detectCliClientKind({ spawnSyncImpl: mariaProbe })).toBe('mariadb');
    expect(mariaProbe.mock.calls[0][1]).toEqual(['--version']);
  });

  it('does not classify legacy MySQL Distrib output as MariaDB', () => {
    const probe = vi.fn(() => ok(SHELL_MYSQL_LEGACY_VERSION));
    expect(detectCliClientKind({ spawnSyncImpl: probe })).toBe('mysql');
  });

  it('falls back to mariadb after a missing or failed mysql probe', () => {
    const missingThenMaria = vi.fn((command: string) =>
      command === 'mysql'
        ? { status: null, error: new Error('ENOENT'), stdout: '', stderr: '' }
        : ok(SHELL_MARIADB_VERSION),
    );
    expect(detectCliClientKind({ spawnSyncImpl: missingThenMaria })).toBe('mariadb');
    expect(missingThenMaria.mock.calls.map((call) => call[0])).toEqual(['mysql', 'mariadb']);

    const failedThenMaria = vi.fn((command: string) =>
      command === 'mysql' ? ok('mysql: unrecognized', 2) : ok(SHELL_MARIADB_VERSION),
    );
    expect(detectCliClientKind({ spawnSyncImpl: failedThenMaria })).toBe('mariadb');
  });

  it('returns unknown when every candidate is unavailable or unrecognized', () => {
    const probe = vi.fn(() => ok('mystery-client 1.0'));
    expect(detectCliClientKind({ spawnSyncImpl: probe })).toBe('unknown');
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('never passes credentials or secret environment to the version probe', () => {
    const probe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MYSQL8_VERSION),
    );
    const env = { ...process.env, DB_PASSWORD: SECRET, MYSQL_PWD: SECRET };
    expect(detectCliClientKind({ env, spawnSyncImpl: probe })).toBe('mysql');
    const [command, args, options] = probe.mock.calls[0] as [
      string,
      string[],
      { env?: Record<string, string> },
    ];
    expect(command).toBe('mysql');
    expect(args).toEqual(['--version']);
    expect(options.env?.DB_PASSWORD).toBeUndefined();
    expect(options.env?.MYSQL_PWD).toBeUndefined();
    expect(JSON.stringify(probe.mock.calls)).not.toContain(SECRET);
  });

  it('returns the exact inspected executable path including spaces', () => {
    const mysqlPath = '/tmp/MySQL Client 8/bin/mysql';
    const mariaPath = '/tmp/MariaDB Client 10/bin/mariadb';
    const probe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MYSQL8_VERSION),
    );
    expect(resolveCliClient({ candidates: [mysqlPath, mariaPath], spawnSyncImpl: probe }))
      .toEqual({ kind: 'mysql', executable: mysqlPath });
    expect(probe.mock.calls[0][0]).toBe(mysqlPath);

    const probeFallback = vi.fn((command: string) =>
      command === mysqlPath
        ? { status: 2, stdout: 'mysql: unrecognized', stderr: '' }
        : ok(SHELL_MARIADB_VERSION),
    );
    expect(resolveCliClient({
      candidates: [mysqlPath, mariaPath],
      spawnSyncImpl: probeFallback,
    })).toEqual({ kind: 'mariadb', executable: mariaPath });
    expect(probeFallback.mock.calls.map((call) => call[0])).toEqual([mysqlPath, mariaPath]);
  });

  it('returns unknown/null when every candidate fails or is unrecognized', () => {
    const probe = vi.fn(() => ({ status: 127, stdout: '', stderr: 'missing' }));
    expect(resolveCliClient({ spawnSyncImpl: probe }))
      .toEqual({ kind: 'unknown', executable: null });
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('retains the exact executable and derives disable args from the same verified kind', () => {
    const executable = '/tmp/MySQL Client 8/bin/mysql';
    const policy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { cliClient: { kind: 'mysql', executable } },
    );
    expect(policy.cliClient).toEqual({ kind: 'mysql', executable });
    expect(policy.cliArgs).toEqual(['--ssl-mode=DISABLED']);
  });

  it('maps disable CLI args per client while preserving mysql2 options', () => {
    const mysqlPolicy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { cliClientKind: 'mysql' },
    );
    expect(mysqlPolicy.cliClient).toEqual({ kind: 'mysql', executable: 'mysql' });
    expect(mysqlPolicy.cliArgs).toEqual(['--ssl-mode=DISABLED']);
    expect(mysqlPolicy.mysql2).not.toHaveProperty('ssl');

    const mariaPolicy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { cliClientKind: 'mariadb' },
    );
    expect(mariaPolicy.cliClient).toEqual({ kind: 'mariadb', executable: 'mariadb' });
    expect(mariaPolicy.cliArgs).toEqual(['--skip-ssl']);
    expect(mariaPolicy.mysql2).not.toHaveProperty('ssl');
  });

  it('keeps mysql2-only use lazy and fails closed only when CLI policy is requested', () => {
    const probe = vi.fn(() => ok('mystery-client 1.0'));
    const policy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
      { spawnSyncImpl: probe, cliClientCandidates: ['mysql', 'mariadb'] },
    );
    expect(probe).not.toHaveBeenCalled();
    expect(policy.mysql2).not.toHaveProperty('ssl');
    expect(() => policy.cliArgs).toThrow(DbTlsPolicyError);
    expect(() => policy.cliArgs).toThrow(/could not be identified/);
    expect(() => policy.cliClient).toThrow(/could not be identified/);
    expect(probe).toHaveBeenCalledTimes(2);
  });

  it('fails closed for disable with an unidentified client without leaking secrets', () => {
    const policy = resolveDbTlsPolicy(
      { ...LOCAL_ENV, DB_TLS_MODE: 'disable', DB_PASSWORD: SECRET },
      { cliClientKind: 'unknown' },
    );
    try {
      void policy.cliArgs;
      throw new Error('expected cliArgs to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(DbTlsPolicyError);
      expect(String((error as Error).message)).toMatch(/could not be identified/);
      expect(String((error as Error).message)).not.toContain(SECRET);
    }
  });

  it('does not probe a CLI client just to obtain require or verify-ca cliArgs', () => {
    const probe = vi.fn(() => {
      throw new Error('must not probe');
    });
    const requirePolicy = resolveDbTlsPolicy(
      { ...PROD_ENV, DB_TLS_MODE: 'require' },
      { spawnSyncImpl: probe },
    );
    expect(requirePolicy.cliArgs).toEqual(['--ssl', '--skip-ssl-verify-server-cert']);
    expect(requirePolicy.mysql2.ssl).toEqual({ rejectUnauthorized: false });

    const verifyPolicy = resolveDbTlsPolicy(
      { ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: FIXTURE_CA },
      { spawnSyncImpl: probe },
    );
    expect(verifyPolicy.cliArgs).toEqual([
      '--ssl',
      `--ssl-ca=${FIXTURE_CA}`,
      '--ssl-verify-server-cert',
    ]);
    expect(verifyPolicy.mysql2.ssl).toMatchObject({
      rejectUnauthorized: true,
      verifyIdentity: true,
    });
    expect(probe).not.toHaveBeenCalled();
  });

  it('resolves executable identity for require and verify-ca without changing CLI args', () => {
    const probe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MYSQL8_VERSION),
    );
    const requirePolicy = resolveDbTlsPolicy(
      { ...PROD_ENV, DB_TLS_MODE: 'require' },
      { spawnSyncImpl: probe },
    );
    expect(requirePolicy.cliArgs).toEqual(['--ssl', '--skip-ssl-verify-server-cert']);
    expect(probe).not.toHaveBeenCalled();
    expect(requirePolicy.cliClient).toEqual({ kind: 'mysql', executable: 'mysql' });
    expect(requirePolicy.cliArgs).toEqual(['--ssl', '--skip-ssl-verify-server-cert']);
    expect(probe).toHaveBeenCalledTimes(1);

    const verifyProbe = vi.fn(
      (_command: string, _args: readonly string[], _options: Record<string, unknown>) =>
        ok(SHELL_MARIADB_VERSION),
    );
    const verifyPolicy = resolveDbTlsPolicy(
      { ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: FIXTURE_CA },
      { spawnSyncImpl: verifyProbe },
    );
    expect(verifyPolicy.cliClient).toEqual({ kind: 'mariadb', executable: 'mysql' });
    expect(verifyPolicy.cliArgs).toEqual([
      '--ssl',
      `--ssl-ca=${FIXTURE_CA}`,
      '--ssl-verify-server-cert',
    ]);
    expect(verifyProbe).toHaveBeenCalledTimes(1);
  });
});

describe('shell client-aware disable option', () => {
  const bash = findBash();
  const successCases: Array<{ name: string; mock: ShellClientMock; expected: string }> = [
    { name: 'MySQL 8 client', mock: 'mysql', expected: '--ssl-mode=DISABLED' },
    { name: 'MariaDB client', mock: 'mariadb', expected: '--skip-ssl' },
    { name: 'legacy MySQL output with Distrib', mock: 'legacy-mysql', expected: '--ssl-mode=DISABLED' },
    { name: 'unidentified mysql with mariadb fallback', mock: 'unknown-then-mariadb', expected: '--skip-ssl' },
    { name: 'failed mysql probe with mariadb fallback', mock: 'probe-fails-then-mariadb', expected: '--skip-ssl' },
    { name: 'mariadb-only binary', mock: 'mariadb-only', expected: '--skip-ssl' },
  ];

  for (const testCase of successCases) {
    it.skipIf(!bash)(`${testCase.name} + disable selects ${testCase.expected}`, () => {
      const shell = runShellPolicy(
        bash as string,
        { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
        testCase.mock,
      );
      expect(shell.status).toBe(0);
      expect(shell.mode).toBe('disable');
      expect(shell.args).toBe(testCase.expected);
    });
  }

  const failureCases: Array<{ name: string; mock: ShellClientMock }> = [
    { name: 'unknown client output', mock: 'unknown' },
    { name: 'failed client version probe', mock: 'probe-fails' },
    { name: 'missing client binaries', mock: 'missing-client' },
  ];

  for (const testCase of failureCases) {
    it.skipIf(!bash)(`${testCase.name} + disable fails closed`, () => {
      const shell = runShellPolicy(
        bash as string,
        { ...LOCAL_ENV, DB_TLS_MODE: 'disable' },
        testCase.mock,
      );
      expect(shell.status).not.toBe(0);
    });
  }

  it.skipIf(!bash)('MySQL 8 client preserves require and verify-ca flags', () => {
    const requireShell = runShellPolicy(
      bash as string,
      { ...PROD_ENV, DB_TLS_MODE: 'require' },
      'mysql',
    );
    expect(requireShell.status).toBe(0);
    expect(requireShell.args).toBe('--ssl --skip-ssl-verify-server-cert');

    const verifyShell = runShellPolicy(
      bash as string,
      { ...PROD_ENV, DB_TLS_MODE: 'verify-ca', DB_TLS_CA_PATH: FIXTURE_CA },
      'mysql',
    );
    expect(verifyShell.status).toBe(0);
    expect(verifyShell.args).toBe(
      `--ssl --ssl-ca=${FIXTURE_CA} --ssl-verify-server-cert`,
    );
  });
});

const SHELL_MYSQL8_VERSION =
  'mysql  Ver 8.0.39-0ubuntu0.24.04.1 for Linux on x86_64 ((Ubuntu))';
const SHELL_MYSQL_LEGACY_VERSION =
  'mysql  Ver 14.14 Distrib 5.7.44, for Linux (x86_64) using EditLine wrapper';
const SHELL_MARIADB_VERSION =
  'mysql  Ver 15.1 Distrib 10.11.13-MariaDB, for debian-linux-gnu (x86_64) using EditLine wrapper';

type ShellClientMock =
  | 'mariadb'
  | 'mysql'
  | 'legacy-mysql'
  | 'unknown'
  | 'probe-fails'
  | 'mariadb-only'
  | 'unknown-then-mariadb'
  | 'probe-fails-then-mariadb'
  | 'missing-client';

type ShellPolicyResult = {
  status: number;
  mode: string;
  args: string;
  environment: string;
};

const POLICY_ENV_KEYS = [
  'COURTZON_MIGRATION_ENV',
  'NODE_ENV',
  'DB_TLS_MODE',
  'DB_TLS_CA_PATH',
] as const;

/**
 * Build an isolated policy environment: the ambient process env (PATH, HOME…)
 * minus every variable the policy reads, plus the case's values. Without this
 * the shell subprocess would inherit vitest's own NODE_ENV=test and classify
 * the deployment environment differently from the explicit Node-side input.
 */
function buildPolicyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const isolated: NodeJS.ProcessEnv = { ...process.env };
  for (const key of POLICY_ENV_KEYS) delete isolated[key];
  return { ...isolated, ...env };
}

/**
 * Run the real shell policy with a deterministic CLI mock. Defaults to MariaDB
 * so the existing shell/Node agreement cases (Node cliArgs use --skip-ssl)
 * remain valid; client-aware cases pass an explicit mock.
 */
function buildShellMockFiles(
  clientMock: ShellClientMock,
): { hasMysql: number; hasMariadb: number; mysqlScript: string; mariadbScript: string } {
  const success = (version: string) => `#!/bin/sh\nprintf '%s\\n' '${version}'\nexit 0\n`;
  const fail = () => '#!/bin/sh\nexit 127\n';
  const mysql8 = success(SHELL_MYSQL8_VERSION);
  const legacy = success(SHELL_MYSQL_LEGACY_VERSION);
  const maria = success(SHELL_MARIADB_VERSION);
  const unknown = success('mystery-client 1.0');
  switch (clientMock) {
    case 'mysql':
      return { hasMysql: 1, hasMariadb: 0, mysqlScript: mysql8, mariadbScript: maria };
    case 'mariadb':
      return { hasMysql: 1, hasMariadb: 0, mysqlScript: maria, mariadbScript: maria };
    case 'legacy-mysql':
      return { hasMysql: 1, hasMariadb: 0, mysqlScript: legacy, mariadbScript: maria };
    case 'unknown':
      return { hasMysql: 1, hasMariadb: 0, mysqlScript: unknown, mariadbScript: maria };
    case 'probe-fails':
      return { hasMysql: 1, hasMariadb: 0, mysqlScript: fail(), mariadbScript: maria };
    case 'mariadb-only':
      return { hasMysql: 0, hasMariadb: 1, mysqlScript: mysql8, mariadbScript: maria };
    case 'unknown-then-mariadb':
      return { hasMysql: 1, hasMariadb: 1, mysqlScript: unknown, mariadbScript: maria };
    case 'probe-fails-then-mariadb':
      return { hasMysql: 1, hasMariadb: 1, mysqlScript: fail(), mariadbScript: maria };
    case 'missing-client':
      return { hasMysql: 0, hasMariadb: 0, mysqlScript: mysql8, mariadbScript: maria };
  }
}

function buildShellClientMockScript(
  config: ReturnType<typeof buildShellMockFiles>,
): string {
  return [
    `MOCK_HAS_MYSQL=${config.hasMysql}`,
    `MOCK_HAS_MARIADB=${config.hasMariadb}`,
    'command() {',
    '  if [ "$1" = "-v" ] && [ "$2" = "mysql" ]; then [ "$MOCK_HAS_MYSQL" = "1" ] && { printf "%s\\n" "$MOCK_MYSQL_SCRIPT"; return 0; }; return 1; fi',
    '  if [ "$1" = "-v" ] && [ "$2" = "mariadb" ]; then [ "$MOCK_HAS_MARIADB" = "1" ] && { printf "%s\\n" "$MOCK_MARIADB_SCRIPT"; return 0; }; return 1; fi',
    '  builtin command "$@"',
    '}',
  ].join('\n');
}

function runShellPolicy(
  bash: string,
  env: NodeJS.ProcessEnv,
  clientMock: ShellClientMock = 'mariadb',
): ShellPolicyResult {
  const mockDir = mkdtempSync(join(tmpdir(), 'cz-dbtls-shell-'));
  const mockConfig = buildShellMockFiles(clientMock);
  const mysqlPath = join(mockDir, 'mysql');
  const mariadbPath = join(mockDir, 'mariadb');
  writeFileSync(mysqlPath, mockConfig.mysqlScript);
  writeFileSync(mariadbPath, mockConfig.mariadbScript);
  const script = [
    'MOCK_MYSQL_SCRIPT="$2"',
    'MOCK_MARIADB_SCRIPT="$3"',
    'chmod +x "$MOCK_MYSQL_SCRIPT" "$MOCK_MARIADB_SCRIPT"',
    buildShellClientMockScript(mockConfig),
    '. "$1" || exit 2',
    'if db_tls_resolve 2>/dev/null; then',
    '  printf "%s|%s|%s" "$DB_TLS_MODE_RESOLVED" "$DB_TLS_CLI_ARGS" "$DB_TLS_ENVIRONMENT"',
    'else',
    '  printf "FAIL|FAIL|%s" "$DB_TLS_ENVIRONMENT"',
    '  exit 3',
    'fi',
  ].join('\n');

  let result;
  try {
    result = spawnSync(
      bash,
      [
        '-c',
        script,
        'db-tls-test',
        SHELL_LIB.replace(/\\/g, '/'),
        mysqlPath.replace(/\\/g, '/'),
        mariadbPath.replace(/\\/g, '/'),
      ],
      {
        env: buildPolicyEnv(env),
        encoding: 'utf8',
      },
    );
  } finally {
    rmSync(mockDir, { recursive: true, force: true });
  }

  const [mode = '', args = '', environment = ''] = (result.stdout || '').trim().split('|');
  return { status: result.status ?? 1, mode, args, environment };
}

function findBash(): string | null {
  const candidates = [
    process.env.COURTZON_TEST_BASH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    '/bin/bash',
    '/usr/bin/bash',
    'bash',
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['-c', 'printf ok'], { encoding: 'utf8' });
    if (probe.status === 0 && (probe.stdout || '').includes('ok')) return candidate;
  }
  return null;
}
