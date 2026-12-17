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

  for (const expected of [
    'secure_bin="$(mktemp -d "$HOME/.cz-g4-trusted-bin.XXXXXX")"',
    'cp "$(command -v node)" "$secure_bin/node"',
    'cp /usr/bin/env "$secure_bin/env"',
    'export CZ_SECRET_TRUSTED_BIN="$secure_bin"',
    '"$secure_bin/node" --test "$@" > "$log" 2>&1 || rc=$?',
  ]) {
    assert.ok(
      nonRootLines.includes(expected),
      `non-root G4 step missing secure trusted-bin setup: ${expected}`,
    );
  }
  for (const expected of [
    'secure_bin="$(sudo mktemp -d /root/.cz-g4-trusted-bin.XXXXXX)"',
    'sudo cp "$(command -v node)" "$secure_bin/node"',
    'sudo cp /usr/bin/env "$secure_bin/env"',
    'sudo env "PATH=$PATH" "CZ_SECRET_TRUSTED_BIN=$secure_bin" "$secure_bin/node" --test scripts/tests/secret-fd-handoff.test.mjs scripts/tests/cli-shell-secret-handoff.test.mjs > /tmp/g4-root.log 2>&1 || rc=$?',
  ]) {
    assert.ok(
      rootLines.includes(expected),
      `root-only G4 step missing secure trusted-bin setup: ${expected}`,
    );
  }
  assert.ok(
    nonRootRun.includes('scripts/tests/g4-workflow-trusted-node.test.mjs'),
    'the G4 workflow regression test must execute in the non-root G4 step',
  );
});
