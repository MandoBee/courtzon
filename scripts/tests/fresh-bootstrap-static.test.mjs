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
  '004_chart_of_accounts.sql',
  '005_accounting_defaults.sql',
  '006_account_templates.sql',
];

const BASELINE_REL = 'database/baseline/001_courtzon_v3.sql';
const MANIFEST_REL = 'database/baseline/001_courtzon_v3.manifest.json';
const REQUIREMENTS_REL = 'database/baseline/baseline-requirements.json';
const MIGRATIONS_REL = 'database/migrations';
const ACCOUNTING_ENGINE_REL = 'backend/src/modules/financial/application/accounting-engine.service.ts';
const DOCKER_ENTRYPOINT_REL = 'backend/docker-entrypoint.sh';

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

test('six required seeds exist and are listed in the documented order', () => {
  for (const name of REQUIRED_SEEDS) {
    assert.ok(existsSync(join(ROOT, 'database', 'seeds', name)), `missing required seed: ${name}`);
  }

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
    // Parent paths and null-parent repairs make the L4 accounts postable.
    "WHERE organisation_id IS NULL AND code = 'LIABILITIES-PAYABLES'",
    "WHERE organisation_id IS NULL AND code = 'EXPENSES-GENERAL'",
    "WHERE organisation_id IS NULL AND code = '1120' AND parent_id IS NULL",
    "WHERE organisation_id IS NULL AND code = '2600' AND parent_id IS NULL",
    "WHERE organisation_id IS NULL AND code = '5220' AND parent_id IS NULL",
  ];

  for (const fragment of requiredFragments) {
    assert.ok(seed.includes(fragment), `Fresh-bootstrap COA is missing required refund fragment: ${fragment}`);
  }
});

test('docker empty-database bootstrap applies all canonical seeds', () => {
  const entrypoint = readText(DOCKER_ENTRYPOINT_REL);
  const start = entrypoint.indexOf('# CZ-FRESH_SEED_BEGIN');
  const end = entrypoint.indexOf('# CZ-FRESH_SEED_END', start);
  assert.ok(start >= 0 && end > start, 'Docker fresh-seed block markers are missing or misordered');

  const emptyGuard = entrypoint.indexOf('if [ -z "$_TABLE_COUNT" ] || [ "$_TABLE_COUNT" = "0" ]; then');
  const populatedGuard = entrypoint.indexOf('echo "Database has $_TABLE_COUNT tables', emptyGuard);
  const stamp = entrypoint.indexOf('# CZ-022:FRESH_STAMP_BEGIN');
  assert.ok(emptyGuard >= 0 && emptyGuard < start, 'fresh-seed block is not inside the empty-database branch');
  assert.ok(end < populatedGuard, 'fresh-seed block leaked into the populated-database branch');
  assert.ok(end < stamp, 'fresh-seed block must run before baseline stamping');

  const block = entrypoint.slice(start, end);
  const listed = [...block.matchAll(/^\s{4}([0-9]{3}_[A-Za-z0-9_]+\.sql)\s*\\?\s*$/gm)]
    .map((match) => match[1]);
  assert.deepEqual(listed, REQUIRED_SEEDS, 'Docker fresh-seed order differs from the canonical seed set');
  assert.ok(block.includes('required seed artifact missing'), 'Docker fresh-seed block must fail closed on a missing seed');
  assert.ok(block.includes('_MIGRATION_MYSQL "$DB_NAME" < "$_CZ_SEED_FILE"'), 'Docker fresh-seed block has no import execution');

  const outsideBlock = `${entrypoint.slice(0, start)}${entrypoint.slice(end)}`;
  assert.ok(!outsideBlock.includes('/app/database/seeds/'), 'canonical seed imports must not exist outside the empty-database branch');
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
