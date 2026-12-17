import { closePool } from '../../database/mysql.js';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import {
  assertExternalDisposableConfig,
  deriveTestHarnessDatabaseName,
  resolveIntegrationServicesMode,
  verifyExternalDisposableMarker,
} from '../../../../e2e/helpers/cleanup-guard.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface TestContext {
  mysqlHost: string;
  mysqlPort: number;
  mysqlUser: string;
  mysqlPassword: string;
  mysqlDatabase: string;
  redisHost: string;
  redisPort: number;
  redisDb: number;
  redisPassword: string;
  externalDisposable: boolean;
}

/** Apply verified container/external connection settings (call before importing app services). */
export function applyTestProcessEnv(ctx: TestContext): void {
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = ctx.mysqlHost;
  process.env.DB_PORT = String(ctx.mysqlPort);
  process.env.DB_USER = ctx.mysqlUser;
  process.env.DB_PASSWORD = ctx.mysqlPassword;
  process.env.DB_NAME = ctx.mysqlDatabase;
  process.env.REDIS_HOST = ctx.redisHost;
  process.env.REDIS_PORT = String(ctx.redisPort);
  process.env.REDIS_DB = String(ctx.redisDb);
  process.env.REDIS_PASSWORD = ctx.redisPassword;
  process.env.PORT = '3001';
  process.env.ENABLE_API_DOCS = 'false';
}

let containers: Array<{ stop(): Promise<unknown> }> = [];
let activeContext: TestContext | null = null;

export async function startContainers(): Promise<TestContext> {
  const mode = resolveIntegrationServicesMode(process.env);

  if (mode === 'external-disposable') {
    // Validate every explicit setting and the positive disposable marker BEFORE
    // returning a context or performing any database DDL/DML.
    const config = assertExternalDisposableConfig(process.env);
    const verifier = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
    });
    try {
      await verifyExternalDisposableMarker(verifier, config.runToken);
    } finally {
      await verifier.end().catch(() => undefined);
    }

    activeContext = {
      mysqlHost: config.db.host,
      mysqlPort: config.db.port,
      mysqlUser: config.db.user,
      mysqlPassword: config.db.password,
      mysqlDatabase: deriveTestHarnessDatabaseName(config.runToken),
      redisHost: config.redis.host,
      redisPort: config.redis.port,
      redisDb: config.redis.db,
      redisPassword: config.redis.password,
      externalDisposable: true,
    };
    containers = [];
    return activeContext;
  }

  // Keep the existing Testcontainers mode for other explicitly supported
  // environments. Testcontainers is imported lazily so external mode never
  // requires Docker or the Docker socket.
  const { GenericContainer, Wait } = await import('testcontainers');
  const mysqlContainer = await new GenericContainer('mysql:8.0')
    .withEnvironment({
      MYSQL_ROOT_PASSWORD: 'test',
      MYSQL_DATABASE: 'courtzon_test',
    })
    .withCommand(['--default-authentication-plugin=mysql_native_password'])
    .withExposedPorts(3306)
    .withWaitStrategy(Wait.forLogMessage('port: 3306  MySQL Community Server'))
    .start();

  const redisContainer = await new GenericContainer('redis:7-alpine')
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
    .start();

  containers = [mysqlContainer, redisContainer];
  activeContext = {
    mysqlHost: '127.0.0.1',
    mysqlPort: mysqlContainer.getMappedPort(3306),
    mysqlUser: 'root',
    mysqlPassword: 'test',
    mysqlDatabase: 'courtzon_test',
    redisHost: '127.0.0.1',
    redisPort: redisContainer.getMappedPort(6379),
    redisDb: 0,
    redisPassword: '',
    externalDisposable: false,
  };
  return activeContext;
}

/**
 * A single schema-setup command. `expectFail` marks tolerated steps (the
 * baseline import emits a non-fatal "table already exists" warning in its
 * appended section — the Docker entrypoint imports it the same way without
 * failing the container).
 */
export interface SchemaSetupStep {
  cmd: string;
  args: string[];
  input?: string;
  expectFail?: boolean;
}

function resolveContext(ctxOrPort: TestContext | number): TestContext {
  if (typeof ctxOrPort === 'number') {
    if (!activeContext) {
      throw new Error('No active integration TestContext; call startContainers() first.');
    }
    return activeContext;
  }
  return ctxOrPort;
}

/**
 * Build the exact command sequence that initializes a FRESH integration schema
 * with the approved LIMITED accounting repair path:
 *   1. drop + recreate the test database,
 *   2. import the authoritative baseline schema (`mysql --force`, residual
 *      duplicate-table warnings tolerated — mirrors the Docker entrypoint),
 *   3. apply reference seeds 001-003 via the repository's seed mechanism
 *      (`node backend/scripts/seed.js --seed-file`),
 *   4. execute the limited DML-only migration allowlist via MySQL CLI stdin:
 *      099_coa_hierarchy.sql -> 118_l4_default_catalog.sql ->
 *      212_restore_general_expense_account.sql (DELIMITER semantics preserved),
 *   5. apply accounting seeds 005 (canonical accounts + event mappings) and
 *      006 (account templates) via the repository seed mechanism.
 *
 * This mirrors the limited Docker fresh-bootstrap allowlist only. It does NOT
 * execute 104/106 or claim full L4 Fresh Bootstrap equivalence; legacy
 * `004_chart_of_accounts.sql` remains archived and is never applied.
 */
export function buildSchemaSetupCommands(
  ctxOrPort: TestContext | number,
  opts: { mysqlBin?: string; projectRoot?: string } = {},
): SchemaSetupStep[] {
  const ctx = resolveContext(ctxOrPort);
  const root = opts.projectRoot ?? resolve(__dirname, '../../../../');
  const mysqlBin = opts.mysqlBin ?? process.env.MYSQL_BIN ?? 'mysql';
  const baseline = resolve(root, 'database/baseline/001_courtzon_v3.sql');
  const seedScript = resolve(root, 'backend/scripts/seed.js');
  const migrationsDir = resolve(root, 'database/migrations');
  const hostArgs = ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser];
  const database = ctx.mysqlDatabase;

  const freshReferenceSeedFiles = [
    '001_baseline.sql',
    '002_academy_programs.sql',
    '003_player_demo.sql',
  ];
  const freshDataMigrationFiles = [
    '099_coa_hierarchy.sql',
    '118_l4_default_catalog.sql',
    '212_restore_general_expense_account.sql',
  ];
  const freshAccountingSeedFiles = [
    '005_accounting_defaults.sql',
    '006_account_templates.sql',
  ];
  const seedStep = (file: string): SchemaSetupStep => ({
    cmd: process.execPath,
    args: [seedScript, '--seed-file', file],
  });
  const migrationStep = (file: string): SchemaSetupStep => ({
    cmd: mysqlBin,
    args: [...hostArgs, database],
    input: readFileSync(resolve(migrationsDir, file), 'utf8'),
  });

  return [
    {
      cmd: mysqlBin,
      args: [...hostArgs, '-e', `DROP DATABASE IF EXISTS \`${database}\`; CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`],
    },
    {
      cmd: mysqlBin,
      args: [...hostArgs, '--force', database],
      input: readFileSync(baseline, 'utf8'),
      expectFail: true,
    },
    ...freshReferenceSeedFiles.map(seedStep),
    ...freshDataMigrationFiles.map(migrationStep),
    ...freshAccountingSeedFiles.map(seedStep),
  ];
}

/**
 * Test-only step: open a PLATFORM accounting period (`organisation_id IS NULL`)
 * covering the current business date in the fresh disposable test database.
 */
export function buildAccountingPeriodSetupStep(
  ctxOrPort: TestContext | number,
  opts: { mysqlBin?: string; businessDate?: string } = {},
): SchemaSetupStep {
  const ctx = resolveContext(ctxOrPort);
  const mysqlBin = opts.mysqlBin ?? process.env.MYSQL_BIN ?? 'mysql';
  const businessDate = opts.businessDate
    ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const [year, month] = businessDate.split('-').map(Number);
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const sql =
    `INSERT INTO accounting_periods `
    + `(organisation_id, fiscal_year, period_number, start_date, end_date, status) `
    + `VALUES (NULL, ${year}, ${month}, '${start}', '${end}', 'open');`;
  return {
    cmd: mysqlBin,
    args: ['-h', ctx.mysqlHost, '-P', String(ctx.mysqlPort), '-u', ctx.mysqlUser, ctx.mysqlDatabase, '-e', sql],
  };
}

function runStep(step: SchemaSetupStep, opts: { cwd: string; env: NodeJS.ProcessEnv }): Promise<number | null> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(step.cmd, step.args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: step.input !== undefined ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    });
    if (step.input !== undefined) child.stdin?.end(step.input);
    child.on('error', reject);
    child.on('exit', (code) => {
      if (step.expectFail) {
        if (code !== 0) console.warn(`[integration-setup] ${step.cmd} exited ${code} (tolerated: baseline residual warnings)`);
        resolvePromise(code);
        return;
      }
      if (code === 0) resolvePromise(code);
      else reject(new Error(`${step.cmd} exited with code ${code}`));
    });
  });
}

/** Apply full schema + required seeds via the same commands the CI/entrypoint use. */
export async function runSchema(ctxOrPort: TestContext | number): Promise<void> {
  const ctx = resolveContext(ctxOrPort);
  const projectRoot = resolve(__dirname, '../../../../');
  const env = {
    ...process.env,
    INTEGRATION_TEST: '1',
    MYSQL_PWD: ctx.mysqlPassword,
    DB_HOST: ctx.mysqlHost,
    DB_PORT: String(ctx.mysqlPort),
    DB_USER: ctx.mysqlUser,
    DB_PASSWORD: ctx.mysqlPassword,
    DB_NAME: ctx.mysqlDatabase,
  };

  for (const step of buildSchemaSetupCommands(ctx, { projectRoot })) {
    await runStep(step, { cwd: projectRoot, env });
  }

  await runStep(buildAccountingPeriodSetupStep(ctx), { cwd: projectRoot, env });
}

/**
 * Full-L4 fixture guard used by the existing Full L4 integration specs.
 * Preserves their assertions unchanged while refusing to execute them against
 * an incomplete/limited fixture (reported BLOCKED / NOT RUN, never PASS).
 */
export async function assertFullL4Fixture(db: {
  execute(sql: string, params?: unknown[]): Promise<[unknown, unknown]>;
}): Promise<void> {
  const requiredAccounts = ['2400', '3100', '4191', '4192', '4193', 'INPUT-TAX'];
  const placeholders = requiredAccounts.map(() => '?').join(',');
  const [accountRows] = await db.execute(
    `SELECT code FROM chart_of_accounts WHERE organisation_id IS NULL AND code IN (${placeholders})`,
    requiredAccounts,
  );
  const found = new Set((accountRows as Array<{ code: string }>).map((r) => String(r.code)));
  const missingAccounts = requiredAccounts.filter((code) => !found.has(code));

  const [nameRows] = await db.execute(
    `SELECT name FROM chart_of_accounts WHERE organisation_id IS NULL AND code = '4110'`,
  );
  const name4110 = (nameRows as Array<{ name?: string }>)[0]?.name;
  if (name4110 !== 'Court Booking Commission Revenue') {
    missingAccounts.push(`4110 name (expected Court Booking Commission Revenue, got ${name4110 ?? 'missing'})`);
  }

  const [marketplaceRows] = await db.execute(
    `SELECT ael.concept, coa.code
       FROM accounting_event_mapping_lines ael
       JOIN chart_of_accounts coa ON coa.id = ael.account_id
      WHERE ael.organisation_id IS NULL AND ael.event_type = 'marketplace_wallet_refund'
        AND ael.is_active = 1
        AND ((ael.concept = 'platform_commission' AND coa.code = '4160')
          OR (ael.concept = 'merchant_payable' AND coa.code = '2202'))`,
  );
  if ((marketplaceRows as unknown[]).length !== 2) {
    missingAccounts.push('marketplace_wallet_refund mappings (148)');
  }

  if (missingAccounts.length > 0) {
    throw new Error(
      'FULL-L4 FIXTURE REQUIRED: missing Full L4 prerequisites: ' +
        `${missingAccounts.join(', ')}. Full L4 profile is BLOCKED / NOT RUN until a complete ` +
        'approved fixture is provisioned; limited fixtures cannot satisfy these assertions.',
    );
  }
}

export async function stopContainers(): Promise<void> {
  const ctx = activeContext;
  await closePool();
  if (ctx?.externalDisposable) {
    // Externally provisioned services are owned by the outer disposable
    // environment and must NOT be stopped by the test process.
    activeContext = null;
    return;
  }
  for (const c of containers) {
    try { await c.stop(); } catch { /* ignore */ }
  }
  containers = [];
  activeContext = null;
}
