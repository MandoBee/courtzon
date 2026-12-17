import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { requireBackendModule, ROOT } from './helpers/compose-model.mjs';

const YAML = requireBackendModule('yaml');
const WORKFLOW = '.github/workflows/g4-linux-verification.yml';

test('G4 workflow exports the active Node bin directory as a validated trusted bin path', () => {
  const workflow = YAML.parse(readFileSync(join(ROOT, WORKFLOW), 'utf8'));
  const steps = workflow.jobs?.['g4-node-tests']?.steps ?? [];
  const nodeTests = steps.find((step) => step?.name === 'Run G4 Node tests as the default runner user');
  const rootOnly = steps.find((step) => step?.name === 'Run root-only descriptor tests');
  assert.ok(nodeTests, 'missing non-root G4 node test step');
  assert.ok(rootOnly, 'missing root-only G4 descriptor test step');

  const nonRootRun = String(nodeTests.run ?? '');
  const rootRun = String(rootOnly.run ?? '');
  const nonRootLines = nonRootRun.split(/\r?\n/).map((line) => line.trim());
  const rootLines = rootRun.split(/\r?\n/).map((line) => line.trim());

  const nonRootExport = nonRootLines.find((line) => line.startsWith('export CZ_SECRET_TRUSTED_BIN='));
  assert.equal(
    nonRootExport,
    'export CZ_SECRET_TRUSTED_BIN="$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin"',
    'non-root G4 step must export CZ_SECRET_TRUSTED_BIN from the active Node installation',
  );
  const rootTrustedBin = rootLines.find((line) => line.startsWith('trusted_bin='));
  assert.equal(
    rootTrustedBin,
    'trusted_bin="$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin"',
    'root-only G4 step must derive CZ_SECRET_TRUSTED_BIN from the active Node installation',
  );
  assert.ok(
    rootLines.some((line) =>
      line.startsWith('sudo env "PATH=$PATH" "CZ_SECRET_TRUSTED_BIN=$trusted_bin" node --test '),
    ),
    'root-only G4 step must pass CZ_SECRET_TRUSTED_BIN through sudo env',
  );
  assert.ok(
    nonRootRun.includes('scripts/tests/g4-workflow-trusted-node.test.mjs'),
    'the G4 workflow regression test must execute in the non-root G4 step',
  );
});
