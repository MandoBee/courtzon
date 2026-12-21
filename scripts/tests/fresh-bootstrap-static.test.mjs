import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Static-only contract checks: no MySQL, Redis, Docker, network or project writes.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const REQUIRED_SEEDS = [
  '001_baseline.sql',
  '002_academy_programs.sql',
  '003_player_demo.sql',
  '005_accounting_defaults.sql',
  '006_account_templates.sql',
];

const LEGACY_COA_SEED_REL = 'archive/database/seeds/004_chart_of_accounts.sql';
const LEGACY_COA_SEED_SHA256 = '56d394dd7b07099f92bc2423035047d95e71286ea81f2b3a86815e61d39d10fb';

// Approved LIMITED fresh-bootstrap data migration allowlist (DML-only).
// This does not claim full L4 Fresh Bootstrap equivalence; 104/106 and other
// historical L4 data migrations remain outside this limited scope.
const FRESH_DATA_MIGRATIONS = [
  '099_coa_hierarchy.sql',
  '118_l4_default_catalog.sql',
  '212_restore_general_expense_account.sql',
];

// CI shared-DB fixture DML-only prerequisites (authoritative migration
// definitions). 155 must precede seed 005 so 005's 4191 mappings resolve;
// 115/148 must follow seed 005 so the base accounts exist and 148 can reconcile
// marketplace_wallet_refund to 2202/4160. Mixed schema/data 104 (3100) and 106
// (INPUT-TAX) plus unresolved 2400 remain blocked and Full L4 is not claimed.
const CI_INTEGRATION_PRE_SEED_DML = [
  '155_revenue_account_separation.sql',
];
const CI_INTEGRATION_POST_SEED_DML = [
  '115_booking_wallet_refund.sql',
  '148_marketplace_accounting_mapping.sql',
];

// L4 catalog definitions remain migration-owned. This is the dependency-ordered
// source list required for the accounting catalog; full fresh-bootstrap
// execution of the remaining files (notably mixed 104/106) remains BLOCKED
// until split by an approved architecture change (see P10-F04 evidence).
const REQUIRED_L4_MIGRATIONS = [
  '099_coa_hierarchy.sql',
  '104_year_close.sql',
  '106_tax_accounting.sql',
  '117_accounting_mapping_reconciliation.sql',
  '118_l4_default_catalog.sql',
  '147_subscription_revenue_account.sql',
  '155_revenue_account_separation.sql',
];

const BASELINE_REL = 'database/baseline/001_courtzon_v3.sql';
const MANIFEST_REL = 'database/baseline/001_courtzon_v3.manifest.json';
const REQUIREMENTS_REL = 'database/baseline/baseline-requirements.json';
const MIGRATIONS_REL = 'database/migrations';
const ACCOUNTING_ENGINE_REL = 'backend/src/modules/financial/application/accounting-engine.service.ts';
const DOCKER_ENTRYPOINT_REL = 'backend/docker-entrypoint.sh';
const P10_F04_EVIDENCE_REL = 'docs/release/P10_F04_REMEDIATION_2026-12-17.md';

function readText(rel) {
  return readFileSync(join(ROOT, rel), 'utf8');
}

function readJson(rel) {
  return JSON.parse(readText(rel));
}

// Manifest generator uses LF-normalized UTF-8 for content_sha256_lf.
function toLf(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function sha256(input) {
  return createHash('sha256').update(toLf(String(input)), 'utf8').digest('hex');
}

function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite number in canonical JSON');
    return JSON.stringify(value);
  }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(',')}}`;
  }
  throw new Error(`unsupported JSON value type: ${typeof value}`);
}

const GUARD_MARKER_RE = /^--[ \t]*COURTZON_MIGRATION_ENV:[ \t]*([A-Za-z0-9_]+)[ \t]*$/;

function guardMarker(sql) {
  for (const line of sql.split(/\r?\n/)) {
    const match = GUARD_MARKER_RE.exec(line);
    if (match) return match[1];
  }
  return null;
}

function classify(marker) {
  if (marker === null) return 'PRODUCTION_SAFE';
  if (marker === 'PRODUCTION_SAFE' || marker === 'LOCAL_DOCKER_ONLY') return marker;
  return 'INVALID';
}

function utf8Length(text) {
  return Buffer.byteLength(text, 'utf8');
}

test('canonical required seeds exist and legacy 004 is archived outside the active seed flow', () => {
  for (const name of REQUIRED_SEEDS) {
    assert.ok(existsSync(join(ROOT, 'database', 'seeds', name)), `missing required seed: ${name}`);
  }

  assert.ok(
    !existsSync(join(ROOT, 'database', 'seeds', '004_chart_of_accounts.sql')),
    'legacy 004_chart_of_accounts.sql must not remain in the active seed directory',
  );
  assert.ok(
    existsSync(join(ROOT, LEGACY_COA_SEED_REL)),
    'legacy 004_chart_of_accounts.sql must be preserved in the archive',
  );
  assert.equal(
    sha256(readText(LEGACY_COA_SEED_REL)),
    LEGACY_COA_SEED_SHA256,
    'archived legacy 004 SQL content must remain byte-for-byte historical (LF-normalized)',
  );
  assert.ok(
    !readText(LEGACY_COA_SEED_REL).includes("004_chart_of_accounts"),
    'sanity: archived file is the historical seed itself',
  );

  const agents = readText('AGENTS.md');
  const tableStart = agents.indexOf('A fresh or restored environment MUST apply every seed file below');
  const tableEnd = agents.indexOf('### Creating a new DB migration', tableStart);
  assert.ok(tableStart >= 0 && tableEnd > tableStart, 'required-seed table marker missing from AGENTS.md');
  const tableRows = [...agents.slice(tableStart, tableEnd).matchAll(/^\|\s*`([^`]+\.sql)`\s*\|/gm)]
    .map((match) => match[1]);
  assert.deepEqual(tableRows, REQUIRED_SEEDS, 'AGENTS.md required-seed table is not in documented order');

  const snippetStart = agents.indexOf('for f in database/seeds/001_baseline.sql');
  const snippetEnd = agents.indexOf('```', snippetStart);
  assert.ok(snippetStart >= 0 && snippetEnd > snippetStart, 'required-seed shell snippet missing from AGENTS.md');
  const snippetSeeds = [...agents.slice(snippetStart, snippetEnd).matchAll(/database\/seeds\/([0-9]{3}_[A-Za-z0-9_]+\.sql)/g)]
    .map((match) => match[1]);
  assert.deepEqual(snippetSeeds, REQUIRED_SEEDS, 'AGENTS.md shell snippet is not in documented order');

  assert.ok(
    readText('scripts/seed.sh').includes('for seed_file in "$SEEDS_DIR"/*.sql; do'),
    'scripts/seed.sh no longer applies all seed files in lexical order',
  );
});

test('refund lifecycle accounts resolve in fresh-bootstrap COA artifacts', () => {
  const engine = readText(ACCOUNTING_ENGINE_REL);
  const fallback = (event, concept) => {
    const match = engine.match(new RegExp(`${event}:\\s*\\{[^}]*?${concept}:\\s*'([^']+)'`));
    return match?.[1] ?? null;
  };

  assert.equal(fallback('refund_case_approved', 'refund_expense'), '5220', 'refund_case_approved refund_expense fallback changed');
  assert.equal(fallback('refund_case_approved', 'refund_payable'), '2600', 'refund_case_approved refund_payable fallback changed');
  assert.equal(fallback('refund_case_payout', 'refund_payable'), '2600', 'refund_case_payout refund_payable fallback changed');
  assert.equal(fallback('refund_case_payout', 'cash_bank'), '1120', 'refund_case_payout cash_bank fallback changed');

  const seed = readText('database/seeds/005_accounting_defaults.sql');
  const requiredFragments = [
    // L1 classes required by the refund hierarchy.
    "(NULL, 'ASSETS', 'Assets', 'asset', 'debit', 1, 1, 'Level 1 — Fixed: All asset accounts')",
    "(NULL, 'LIABILITIES', 'Liabilities', 'liability', 'credit', 1, 1, 'Level 1 — Fixed: All liability accounts')",
    "(NULL, 'EXPENSES', 'Expenses', 'expense', 'debit', 1, 1, 'Level 1 — Fixed: All expense accounts')",
    // L2 groups.
    "SELECT NULL, 'ASSETS-CURRENT', 'Current Assets', 'asset', 'debit', id, 1, 1, 'Level 2 — Fixed'",
    "SELECT NULL, 'LIABILITIES-CURRENT', 'Current Liabilities', 'liability', 'credit', id, 1, 1, 'Level 2 — Fixed'",
    "SELECT NULL, 'EXPENSES-OPERATING', 'Operating Expenses', 'expense', 'debit', id, 1, 1, 'Level 2 — Fixed'",
    // L3 subgroups.
    "SELECT NULL, 'ASSETS-CASH', 'Cash & Bank', 'asset', 'debit', id, 1, 1, 'Level 3 — Fixed'",
    "SELECT NULL, 'LIABILITIES-PAYABLES', 'Organization Payables', 'liability', 'credit', id, 1, 1, 'Level 3 — Fixed'",
    "SELECT NULL, 'EXPENSES-GENERAL', 'Operating Expenses', 'expense', 'debit', id, 1, 1, 'Level 3 — Fixed'",
    // Postable L4 refund controls.
    "SELECT NULL, '2600', 'Refund Liability', 'liability', 'credit', id, 0, 1, 'Customer refunds approved but not yet settled'",
    "SELECT NULL, '5220', 'Refund / Chargeback Costs', 'expense', 'debit', id, 0, 1, 'Costs arising from refunds and chargebacks'",
    // Parent paths and fail-closed null-parent repairs make the L4 accounts postable.
    "WHERE organisation_id IS NULL AND code = 'LIABILITIES-PAYABLES'",
    "WHERE organisation_id IS NULL AND code = 'EXPENSES-GENERAL'",
    'DROP PROCEDURE IF EXISTS seed_005_repair_coa_parents;',
    'CREATE PROCEDURE seed_005_repair_coa_parents()',
    'DECLARE EXIT HANDLER FOR SQLEXCEPTION',
    'START TRANSACTION;',
    'COMMIT;',
    'missing global parent account',
    'non-unique global parent account',
    'existing parent conflict for global account',
  ];

  for (const fragment of requiredFragments) {
    assert.ok(seed.includes(fragment), `Fresh-bootstrap COA is missing required refund fragment: ${fragment}`);
  }
});

test('seed 005 parent repair covers exactly the 12 approved accounts with fail-closed validation', () => {
  const seed = readText('database/seeds/005_accounting_defaults.sql');
  const start = seed.indexOf('-- BEGIN seed_005_coa_parent_repair');
  const end = seed.indexOf('-- END seed_005_coa_parent_repair');
  assert.ok(start >= 0 && end > start, 'seed 005 parent repair markers missing');
  const block = seed.slice(start, end);

  const approved = [
    ['1100', 'ASSETS-CLEARING'],
    ['1130', 'ASSETS-CLEARING'],
    ['1140', 'ASSETS-RECEIVABLES'],
    ['1150', 'ASSETS-RECEIVABLES'],
    ['1160', 'ASSETS-RECEIVABLES'],
    ['2100', 'LIABILITIES-WALLET'],
    ['2200', 'LIABILITIES-PAYABLES'],
    ['2300', 'LIABILITIES-TAX'],
    ['4100', 'REVENUE-COURT'],
    ['4200', 'REVENUE-CONTRA'],
    ['4300', 'REVENUE-CONTRA'],
    ['5100', 'EXPENSES-GENERAL'],
  ];
  for (const [child, parent] of approved) {
    assert.ok(
      block.includes(`UNION ALL SELECT '${child}', '${parent}', 3`),
      `seed 005 repair missing approved 12-account mapping: ${child} -> ${parent}`,
    );
  }
  assert.ok(!block.includes("'5300'"), 'account 5300 must remain excluded from the current parent repair');
  assert.ok(!block.includes("'2400'"), 'account 2400 must remain excluded from the current parent repair');
  assert.ok(block.includes('organisation_id IS NULL'), 'parent repair must remain global-only');
  assert.ok(block.includes('parent_id IS NULL'), 'parent repair must only update null parents');
  assert.ok(block.includes('v_child_parent_id <> v_parent_id'), 'existing null parent conflict guard missing');
});

test('docker empty-database bootstrap applies reference seeds, limited allowlist, and accounting seeds in order', () => {
  const entrypoint = readText(DOCKER_ENTRYPOINT_REL);
  const emptyGuard = entrypoint.indexOf('if [ -z "$_TABLE_COUNT" ] || [ "$_TABLE_COUNT" = "0" ]; then');
  const populatedGuard = entrypoint.indexOf('echo "Database has $_TABLE_COUNT tables', emptyGuard);
  assert.ok(emptyGuard >= 0 && emptyGuard < populatedGuard, 'empty/populated fresh guards missing');

  const refStart = entrypoint.indexOf('# CZ-FRESH_SEED_BEGIN');
  const refEnd = entrypoint.indexOf('# CZ-FRESH_SEED_END', refStart);
  const stampStart = entrypoint.indexOf('# CZ-022:FRESH_STAMP_BEGIN');
  const stampEnd = entrypoint.indexOf('# CZ-022:FRESH_STAMP_END', stampStart);
  const dataStart = entrypoint.indexOf('# CZ-FRESH_DATA_MIGRATIONS_BEGIN');
  const dataEnd = entrypoint.indexOf('# CZ-FRESH_DATA_MIGRATIONS_END', dataStart);
  const accountingStart = entrypoint.indexOf('# CZ-FRESH_ACCOUNTING_SEEDS_BEGIN');
  const accountingEnd = entrypoint.indexOf('# CZ-FRESH_ACCOUNTING_SEEDS_END', accountingStart);

  for (const [label, value] of [
    ['reference seed block', refStart],
    ['stamping block', stampStart],
    ['data migration block', dataStart],
    ['accounting seed block', accountingStart],
  ]) {
    assert.ok(value >= 0, `missing ${label} marker`);
  }
  assert.ok(emptyGuard < refStart && refEnd < stampStart, 'reference seeds must run before stamping');
  assert.ok(stampEnd < dataStart && dataEnd < accountingStart, 'limited data allowlist must run after stamping and before accounting seeds');
  assert.ok(accountingEnd < populatedGuard, 'fresh blocks must stay inside the empty-database branch');

  const refBlock = entrypoint.slice(refStart, refEnd);
  const refListed = [...refBlock.matchAll(/^\s{4}([0-9]{3}_[A-Za-z0-9_]+\.sql)\s*\\?\s*$/gm)]
    .map((match) => match[1]);
  assert.deepEqual(refListed, ['001_baseline.sql', '002_academy_programs.sql', '003_player_demo.sql']);
  assert.ok(refBlock.includes('required seed artifact missing'));
  assert.ok(refBlock.includes('_MIGRATION_MYSQL "$DB_NAME" < "$_CZ_SEED_FILE"'));

  const dataBlock = entrypoint.slice(dataStart, dataEnd);
  const dataListed = [...dataBlock.matchAll(/^\s{4}([0-9]{3}_[A-Za-z0-9_]+\.sql)\s*\\?\s*$/gm)]
    .map((match) => match[1]);
  assert.deepEqual(dataListed, FRESH_DATA_MIGRATIONS, 'Docker fresh data allowlist/order drift');
  assert.ok(dataBlock.includes('required fresh data migration missing'));
  assert.ok(dataBlock.includes('courtzon_migration_classify "$_CZ_MIG_FILE"'));
  assert.ok(dataBlock.includes('PRODUCTION_SAFE'));
  assert.ok(dataBlock.includes('attempt_started'));
  assert.ok(dataBlock.includes('content_sha256'));
  assert.ok(dataBlock.includes('_MIGRATION_MYSQL "$DB_NAME" < "$_CZ_MIG_FILE"'));

  const accountingBlock = entrypoint.slice(accountingStart, accountingEnd);
  const accountingListed = [...accountingBlock.matchAll(/^\s{4}([0-9]{3}_[A-Za-z0-9_]+\.sql)\s*\\?\s*$/gm)]
    .map((match) => match[1]);
  assert.deepEqual(accountingListed, ['005_accounting_defaults.sql', '006_account_templates.sql']);
  assert.ok(accountingBlock.includes('required seed artifact missing'));
  assert.ok(accountingBlock.includes('_MIGRATION_MYSQL "$DB_NAME" < "$_CZ_SEED_FILE"'));

  // The stamping block must explicitly skip the executed allowlist so those
  // migrations are never recorded as baseline_covered.
  const stampBlock = entrypoint.slice(stampStart, stampEnd);
  for (const name of FRESH_DATA_MIGRATIONS) {
    assert.ok(stampBlock.includes(name), `stamping block must explicitly exclude ${name}`);
  }
  assert.ok(stampBlock.includes('never marked baseline_covered'));

  const outsideSeeds = `${entrypoint.slice(0, refStart)}${entrypoint.slice(accountingEnd)}`;
  assert.ok(!outsideSeeds.includes('/app/database/seeds/'), 'canonical seed imports must not exist outside the empty-database branch');
});

test('integration harness mirrors the limited fresh-bootstrap order', () => {
  const setup = readText('backend/src/tests/helpers/integration-setup.ts');
  const referenceSeedsIdx = setup.indexOf("const freshReferenceSeedFiles = [");
  const dataMigrationsIdx = setup.indexOf("const freshDataMigrationFiles = [");
  const accountingSeedsIdx = setup.indexOf("const freshAccountingSeedFiles = [");
  assert.ok(referenceSeedsIdx >= 0 && referenceSeedsIdx < dataMigrationsIdx && dataMigrationsIdx < accountingSeedsIdx);
  const referenceSeeds = setup.slice(referenceSeedsIdx, setup.indexOf('];', referenceSeedsIdx));
  const dataMigrations = setup.slice(dataMigrationsIdx, setup.indexOf('];', dataMigrationsIdx));
  const accountingSeeds = setup.slice(accountingSeedsIdx, setup.indexOf('];', accountingSeedsIdx));
  for (const seed of ['001_baseline.sql', '002_academy_programs.sql', '003_player_demo.sql']) {
    assert.ok(referenceSeeds.includes(seed), `missing reference seed in integration harness: ${seed}`);
  }
  for (const migration of FRESH_DATA_MIGRATIONS) {
    assert.ok(dataMigrations.includes(migration), `missing limited migration in integration harness: ${migration}`);
    assert.ok(!referenceSeeds.includes(migration) && !accountingSeeds.includes(migration));
  }
  for (const seed of ['005_accounting_defaults.sql', '006_account_templates.sql']) {
    assert.ok(accountingSeeds.includes(seed), `missing accounting seed in integration harness: ${seed}`);
  }
  assert.ok(setup.includes('...freshReferenceSeedFiles.map(seedStep)'));
  assert.ok(setup.includes('...freshDataMigrationFiles.map(migrationStep)'));
  assert.ok(setup.includes('...freshAccountingSeedFiles.map(seedStep)'));
  assert.ok(setup.includes("cmd: mysqlBin"));
  assert.ok(setup.includes("input: readFileSync(resolve(migrationsDir, file), 'utf8')"));
});

test('Test workflow mirrors limited fresh-bootstrap and explicit CI DML-only prerequisites', () => {
  const workflow = readText('.github/workflows/test.yml');
  const jobBlock = (name) => {
    const start = workflow.indexOf(`\n  ${name}:\n`);
    assert.ok(start >= 0, `missing ${name} job in test workflow`);
    const rest = workflow.slice(start + 1);
    const next = rest.search(/\n  [A-Za-z0-9_-]+:\n/);
    return next >= 0 ? rest.slice(0, next) : rest;
  };
  const seedCommand = (seed) => `node scripts/seed.js --seed-file ${seed}`;
  const migrationPath = (migration) => `../database/migrations/${migration}`;
  const baseOrdered = [
    ...['001_baseline.sql', '002_academy_programs.sql', '003_player_demo.sql'].map(seedCommand),
    ...FRESH_DATA_MIGRATIONS.map(migrationPath),
    ...['005_accounting_defaults.sql', '006_account_templates.sql'].map(seedCommand),
  ];
  const integrationOrdered = [
    ...['001_baseline.sql', '002_academy_programs.sql', '003_player_demo.sql'].map(seedCommand),
    ...['099_coa_hierarchy.sql', '118_l4_default_catalog.sql'].map(migrationPath),
    ...CI_INTEGRATION_PRE_SEED_DML.map(migrationPath),
    migrationPath('212_restore_general_expense_account.sql'),
    ...['005_accounting_defaults.sql', '006_account_templates.sql'].map(seedCommand),
    ...CI_INTEGRATION_POST_SEED_DML.map(migrationPath),
  ];
  for (const job of ['test-backend', 'test-integration']) {
    const block = jobBlock(job);
    let last = -1;
    for (const fragment of baseOrdered) {
      const idx = block.indexOf(fragment);
      assert.ok(idx > last, `${job} must run ${fragment} in canonical fresh-bootstrap order`);
      last = idx;
    }
    assert.equal(
      (block.match(/node scripts\/seed\.js --seed-file /g) ?? []).length,
      5,
      `${job} must run exactly the five canonical seed files`,
    );
    assert.ok(block.includes('set -euo pipefail'), `${job} seed step must remain fail-fast`);
    assert.ok(!block.includes('004_chart_of_accounts.sql'), `${job} must not reintroduce legacy seed 004`);
    assert.ok(!block.includes('104_year_close.sql'), `${job} must not replay mixed schema/data migration 104`);
    assert.ok(!block.includes('106_tax_accounting.sql'), `${job} must not replay mixed schema/data migration 106`);
  }

  const backendBlock = jobBlock('test-backend');
  assert.equal(
    (backendBlock.match(/\.\.\/database\/migrations\//g) ?? []).length,
    FRESH_DATA_MIGRATIONS.length,
    'test-backend must remain on the approved limited fresh data migrations',
  );

  const integrationBlock = jobBlock('test-integration');
  let last = -1;
  for (const fragment of integrationOrdered) {
    const idx = integrationBlock.indexOf(fragment);
    assert.ok(idx > last, `test-integration must run ${fragment} in dependency order`);
    last = idx;
  }
  assert.equal(
    (integrationBlock.match(/\.\.\/database\/migrations\//g) ?? []).length,
    FRESH_DATA_MIGRATIONS.length + CI_INTEGRATION_PRE_SEED_DML.length + CI_INTEGRATION_POST_SEED_DML.length,
    'test-integration must run exactly the approved limited plus CI DML-only migrations',
  );
  assert.ok(integrationBlock.includes('remain blocked'), 'CI workflow must keep the 104/106/2400 blockers explicit');
});

test('L4 accounting catalog migrations remain ordered and migration-owned; unresolved gaps are explicit', () => {
  for (const name of REQUIRED_L4_MIGRATIONS) {
    const rel = join(MIGRATIONS_REL, name);
    assert.ok(existsSync(join(ROOT, rel)), `missing L4 accounting migration: ${name}`);
    assert.equal(
      classify(guardMarker(readText(rel))),
      'PRODUCTION_SAFE',
      `${name} must remain PRODUCTION_SAFE by default`,
    );
  }
  assert.deepEqual(
    REQUIRED_L4_MIGRATIONS,
    [...REQUIRED_L4_MIGRATIONS].sort(),
    'L4 accounting migration dependency list must preserve numeric order',
  );

  const expectedDefinitions = [
    ['099_coa_hierarchy.sql', "'REVENUE-COURT'"],
    ['104_year_close.sql', "'3100'"],
    ['106_tax_accounting.sql', "'INPUT-TAX'"],
    ['117_accounting_mapping_reconciliation.sql', "'1100'"],
    ['118_l4_default_catalog.sql', "'1161'"],
    ['118_l4_default_catalog.sql', "'2201'"],
    ['118_l4_default_catalog.sql', "'2202'"],
    ['118_l4_default_catalog.sql', "'4110'"],
    ['118_l4_default_catalog.sql', "'4160'"],
    ['118_l4_default_catalog.sql', "'4170'"],
    ['118_l4_default_catalog.sql', "'5270'"],
    ['147_subscription_revenue_account.sql', "'4170'"],
    ['155_revenue_account_separation.sql', "'4191'"],
    ['212_restore_general_expense_account.sql', "'5200'"],
  ];
  for (const [file, codeToken] of expectedDefinitions) {
    assert.ok(
      readText(join(MIGRATIONS_REL, file)).includes(codeToken),
      `expected L4 source definition ${codeToken} in ${file}`,
    );
  }

  const seed = readText('database/seeds/005_accounting_defaults.sql');
  assert.ok(seed.includes("code = '5200'"), '005 references account code 5200');
  const migrationSources = readdirSync(join(ROOT, MIGRATIONS_REL))
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readText(join(MIGRATIONS_REL, name)) }));
  const activeSources = [
    { name: 'database/seeds/005_accounting_defaults.sql', sql: seed },
    { name: 'database/baseline/001_courtzon_v3.sql', sql: readText('database/baseline/001_courtzon_v3.sql') },
    ...migrationSources,
  ];
  const defines5200 = activeSources
    .filter(({ sql }) => /INSERT(?: IGNORE)? INTO chart_of_accounts[\s\S]{0,500}?'5200'/.test(sql))
    .map(({ name }) => name);
  assert.deepEqual(
    defines5200,
    ['212_restore_general_expense_account.sql'],
    '5200 must be defined only by approved migration 212',
  );

  const migration212 = readText(join(MIGRATIONS_REL, '212_restore_general_expense_account.sql'));
  for (const required of [
    "code = '5200'",
    "'General Expense'",
    "'Platform-global general expense for provider, referee and coaching payouts'",
    'CREATE PROCEDURE migration_212() SQL SECURITY INVOKER',
    'DECLARE EXIT HANDLER FOR SQLEXCEPTION',
    'ROLLBACK;',
    'RESIGNAL;',
    'START TRANSACTION;',
    "SIGNAL SQLSTATE '45000'",
    'COMMIT;',
    'CALL migration_212();',
  ]) {
    assert.ok(migration212.includes(required), `migration 212 missing required contract fragment: ${required}`);
  }
  assert.ok(migration212.includes("parent_id = v_parent_id"), 'migration 212 must bind EXPENSES-GENERAL parent');
  assert.ok(migration212.includes("code = '5270'"), 'migration 212 must validate existing 5270');
  assert.ok(!migration212.includes("code = '2400'"), 'migration 212 must not touch 2400');
  assert.ok(!migration212.includes('DROP PROCEDURE'), 'migration 212 must not contain DROP PROCEDURE');

  const evidence = readText(P10_F04_EVIDENCE_REL);
  assert.ok(evidence.includes('5200'), 'P10-F04 evidence must document the 5200 source-definition blocker');
  assert.ok(evidence.includes('L4 fresh-bootstrap execution is BLOCKED'),
    'P10-F04 evidence must explicitly record the fresh-bootstrap L4 migration blocker');
});

test('baseline requirements and manifest agree on schemaHead and contentOnly', () => {
  const requirements = readJson(REQUIREMENTS_REL);
  const manifest = readJson(MANIFEST_REL);

  assert.equal(manifest.schema.schemaHead, requirements.schemaHead, 'schemaHead drift');
  assert.equal(requirements.schemaHeadEvidence.head, requirements.schemaHead, 'schemaHeadEvidence drift');
  assert.deepEqual(manifest.schema.contentOnly, requirements.contentOnly, 'contentOnly drift');
});

test('baseline manifest hash matches the canonical baseline file', () => {
  const requirements = readJson(REQUIREMENTS_REL);
  const manifest = readJson(MANIFEST_REL);
  const baseline = readText(BASELINE_REL);

  assert.equal(manifest.baseline.path, requirements.baselinePath, 'baseline path drift');
  assert.equal(manifest.baseline.hashKind, 'content_sha256_lf', 'unexpected baseline hash kind');
  assert.equal(manifest.baseline.sha256, sha256(baseline), 'baseline content hash drift');
  assert.ok(utf8Length(toLf(baseline)) > 0, 'baseline is empty after LF normalization');
});

test('manifest migration markers and hashes match on-disk migration files', () => {
  const manifest = readJson(MANIFEST_REL);
  const names = readdirSync(join(ROOT, MIGRATIONS_REL)).filter((name) => name.endsWith('.sql')).sort();

  assert.equal(manifest.migrations.directory, MIGRATIONS_REL, 'migration directory drift');
  assert.equal(manifest.migrations.hashKind, 'content_sha256_lf', 'unexpected migration hash kind');
  assert.equal(manifest.migrations.count, names.length, 'migration count drift');
  assert.equal(manifest.migrations.files.length, names.length, 'migration file index length drift');
  assert.equal(manifest.migrations.classifications.INVALID, 0, 'INVALID migration marker in manifest');

  const byName = new Map(manifest.migrations.files.map((record) => [record.file, record]));
  for (const name of names) {
    const sql = readText(join(MIGRATIONS_REL, name));
    const marker = guardMarker(sql);
    const record = byName.get(name);
    assert.ok(record, `migration missing from manifest: ${name}`);
    assert.equal(record.sha256, sha256(sql), `migration hash drift: ${name}`);
    assert.equal(record.marker, marker, `migration marker drift: ${name}`);
    assert.equal(record.classification, classify(marker), `migration classification drift: ${name}`);
  }

  const records = names.map((name) => {
    const sql = readText(join(MIGRATIONS_REL, name));
    const marker = guardMarker(sql);
    const prefixMatch = /^(\d{3})_/.exec(name);
    assert.ok(prefixMatch, `migration lacks 3-digit prefix: ${name}`);
    return {
      file: name,
      prefix: String(prefixMatch[1]),
      sha256: sha256(sql),
      classification: classify(marker),
      marker,
    };
  });
  assert.equal(manifest.migrations.sha256, sha256(canonicalJson(records)), 'migration aggregate hash drift');
});
