import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// P7-09 contract: every CI gate must actually execute.
//
// Static only: reads workflows, package manifests and configs. No Docker, DB,
// network or file writes. It fails when a workflow references a script file or
// npm script that does not exist from the step's effective working directory
// (the historical failure mode of restore-validation.yml and
// migration-validation.yml), when a step can silently pass (`continue-on-error`,
// `|| true`), or when a promised gate degrades to a no-op.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW_DIR = join(ROOT, '.github', 'workflows');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

const WORKSPACES = {
  '.': readJson('package.json'),
  backend: readJson('backend/package.json'),
  frontend: readJson('frontend/package.json'),
};

// --- minimal indentation-aware workflow reader -----------------------------

function indentOf(line) {
  return line.length - line.trimStart().length;
}

function parseSteps(jobLines) {
  const stepsLine = jobLines.findIndex((line) => /^\s{4}steps:\s*$/.test(line));
  if (stepsLine < 0) return [];
  const stepIndent = indentOf(jobLines[stepsLine]) + 2;
  const steps = [];
  let current = null;
  for (let i = stepsLine + 1; i < jobLines.length; i += 1) {
    const line = jobLines[i];
    if (!line.trim()) {
      if (current) current.raw.push(line);
      continue;
    }
    if (indentOf(line) < stepIndent) break;
    if (indentOf(line) === stepIndent && /^\s*-\s+/.test(line)) {
      const first = line.replace(/^\s*-\s+/, '');
      current = { lines: [first], raw: [line] };
      steps.push(current);
      continue;
    }
    if (current) {
      current.lines.push(line);
      current.raw.push(line);
    }
  }
  return steps.map((step) => {
    const text = step.lines.join('\n');
    const name = /^name:\s*(.+)$/m.exec(step.lines[0])?.[1]?.trim() ?? null;
    const runLineIndex = step.lines.findIndex((line) => /^\s*(?:-\s+)?run:/.test(line));
    let run = null;
    if (runLineIndex >= 0) {
      const runLine = step.lines[runLineIndex];
      const inline = /run:\s*(.+)$/.exec(runLine)?.[1]?.trim();
      if (inline && inline !== '|' && inline !== '>-') {
        run = inline;
      } else {
        const runIndent = indentOf(runLine);
        const block = [];
        for (let i = runLineIndex + 1; i < step.lines.length; i += 1) {
          const line = step.lines[i];
          if (line.trim() && indentOf(line) <= runIndent) break;
          block.push(line.trim());
        }
        run = block.join('\n');
      }
    }
    return {
      name,
      run,
      raw: step.raw.join('\n'),
      uses: /^\s*uses:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? null,
      workingDirectory: /^\s*working-directory:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? null,
      condition: /^\s*if:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? null,
      continueOnError: /^\s*continue-on-error:\s*true\b/m.test(text),
    };
  });
}

function parseWorkflow(text) {
  const lines = text.split(/\r?\n/);
  const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  assert.ok(jobsAt >= 0, 'workflow must declare a top-level jobs: block');
  const jobs = [];
  let current = null;
  for (let i = jobsAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\S/.test(line)) break;
    const key = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (key) {
      current = { id: key[1], lines: [] };
      jobs.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }
  return jobs.map((job) => {
    const block = job.lines.join('\n');
    const defaults =
      /defaults:\s*\n\s*run:\s*\n\s*working-directory:\s*(\S+)/.exec(block)?.[1] ?? null;
    return { id: job.id, defaults, steps: parseSteps(job.lines) };
  });
}

const workflowFiles = readdirSync(WORKFLOW_DIR).filter((file) => /\.ya?ml$/.test(file));
const workflows = new Map(
  workflowFiles.map((file) => [file, parseWorkflow(readFileSync(join(WORKFLOW_DIR, file), 'utf8'))]),
);

function effectiveDir(job, step) {
  return (step.workingDirectory ?? job.defaults ?? '.')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '') || '.';
}

function isResolvableDir(dir) {
  return !dir.includes('${{') && Object.prototype.hasOwnProperty.call(WORKSPACES, dir);
}

function isWorkspacePath(dir) {
  return Object.prototype.hasOwnProperty.call(WORKSPACES, dir);
}

/** Static path references in a run block, simulating `cd <dir>` lines. */
function resolveNodeTargets(run, startDir) {
  const cwd = startDir === '.' ? '' : startDir;
  let dir = cwd;
  const missing = [];
  for (const rawLine of String(run).split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cdMatch = /^cd\s+([A-Za-z0-9_./-]+)/.exec(line);
    if (cdMatch) {
      dir = cdMatch[1].replace(/\/+$/, '');
      continue;
    }
    const nodeMatch = /(?:^|\s|&&\s*|;\s*)node\s+(.+)$/.exec(line);
    if (!nodeMatch) continue;
    const rest = nodeMatch[1];
    if (rest.startsWith('--test')) {
      const targetPart = rest.slice('--test'.length).trim();
      for (const token of targetPart.split(/\s+/)) {
        if (!token || token.startsWith('-') || token.includes('$') || token.includes('*')) continue;
        const rel = join(dir, token).replace(/\\/g, '/');
        if (!existsSync(join(ROOT, rel))) missing.push(rel);
      }
      continue;
    }
    const first = rest.split(/\s+/)[0];
    if (!first || first.startsWith('-') || first.includes('$')) continue;
    if (!/\.(?:js|mjs|cjs|ts)$/.test(first)) continue;
    const rel = join(dir, first).replace(/\\/g, '/');
    if (!existsSync(join(ROOT, rel))) missing.push(rel);
  }
  return missing;
}

// --- P7-09: resolved targets exist ----------------------------------------

test('P7-09: every workflow node script path resolves from its effective working directory', () => {
  const failures = [];
  for (const [file, jobs] of workflows) {
    for (const job of jobs) {
      for (const step of job.steps) {
        if (!step.run) continue;
        const dir = effectiveDir(job, step);
        if (!isWorkspacePath(dir)) continue; // matrix / expression directories are checked by other contracts
        const missing = resolveNodeTargets(step.run, dir);
        for (const rel of missing) {
          failures.push(`${file} job ${job.id} step "${step.name ?? '(unnamed)'}": missing ${rel}`);
        }
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('P7-09: every workflow npm run script exists in the target workspace', () => {
  const failures = [];
  for (const [file, jobs] of workflows) {
    for (const job of jobs) {
      for (const step of job.steps) {
        if (!step.run) continue;
        const dir = effectiveDir(job, step);
        if (!isResolvableDir(dir)) continue;
        for (const match of step.run.matchAll(/npm run ([\w:.-]+)/g)) {
          const script = match[1];
          if (!WORKSPACES[dir].scripts || !(script in WORKSPACES[dir].scripts)) {
            failures.push(`${file} job ${job.id} step "${step.name ?? '(unnamed)'}": npm run ${script} missing in ${dir}`);
          }
        }
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('P7-09: no workflow step can silently pass', () => {
  const failures = [];
  for (const [file, jobs] of workflows) {
    for (const job of jobs) {
      for (const step of job.steps) {
        if (step.continueOnError) {
          failures.push(`${file} job ${job.id} step "${step.name ?? '(unnamed)'}": continue-on-error: true`);
        }
        if (step.run && /\|\|\s*true\b/.test(step.run)) {
          const cleanup = /stop|cleanup|teardown/i.test(step.name ?? '');
          if (!cleanup) {
            failures.push(`${file} job ${job.id} step "${step.name ?? '(unnamed)'}": || true outside cleanup`);
          }
        }
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('P7-09: the branch that carries the release work is covered by the core gates', () => {
  for (const file of ['ci.yml', 'lint.yml', 'test.yml', 'build.yml', 'security-scan.yml', 'e2e-smoke.yml']) {
    const text = read(`.github/workflows/${file}`);
    assert.match(text, /fix\/courtzon-live-phase1/,
      `${file} must run on the release branch fix/courtzon-live-phase1`);
  }
});

// --- P7-03: architecture validators run in CI -----------------------------

test('P7-03: architecture validators and their regression tests are executed in CI', () => {
  const jobs = workflows.get('lint.yml') ?? [];
  const allRuns = jobs.flatMap((job) => job.steps.map((step) => step.run ?? '')).join('\n');
  assert.match(allRuns, /node scripts\/architecture\/validate-all\.js/,
    'CI must execute the architecture validator runner');
  assert.match(allRuns, /node --test scripts\/architecture\/__tests__\/\*\.test\.mjs/,
    'CI must execute the architecture validator regression tests');
  assert.ok(read('.github/workflows/lint.yml').includes('static-contracts'),
    'the static contract job must exist in lint.yml');
});

// --- P7-04: secret scanning is blocking -----------------------------------

test('P7-04: secret scan is pinned and blocking', () => {
  const text = read('.github/workflows/security-scan.yml');
  assert.match(text, /uses:\s*trufflesecurity\/trufflehog@[0-9a-f]{40}/,
    'TruffleHog must be pinned to a full commit SHA');
  assert.match(text, /--fail-on-scan-errors/, 'TruffleHog must fail on scan errors');
  assert.doesNotMatch(text, /\|\|\s*true/, 'secret scan must not swallow failures');
  assert.doesNotMatch(text, /continue-on-error:\s*true/, 'secret scan must not be non-blocking');
  assert.doesNotMatch(text, /--only-verified/, 'unverified findings must still be reported');
});

// --- P7-05: dependency and container scans are blocking -------------------

test('P7-05: dependency and container scans block on high severity for both apps', () => {
  const jobs = workflows.get('security-scan.yml');
  assert.ok(jobs && jobs.length > 0, 'security-scan.yml must parse');

  const dep = jobs.find((job) => job.id === 'dependency-scan');
  assert.ok(dep, 'dependency-scan job must exist');
  assert.ok(dep.steps.some((step) => /npm audit --audit-level=high/.test(step.run ?? '')),
    'npm audit --audit-level=high must run');

  const docker = jobs.find((job) => job.id === 'docker-scan');
  assert.ok(docker, 'docker-scan job must exist');
  const trivy = docker.steps.filter((step) => /trivy image/.test(step.run ?? ''));
  assert.equal(trivy.length, 1, 'exactly one Trivy image scan step');
  assert.match(trivy[0].run, /--severity HIGH,CRITICAL/, 'Trivy severity must include HIGH and CRITICAL');
  assert.match(trivy[0].run, /--exit-code 1/, 'Trivy must exit non-zero on findings');
  assert.doesNotMatch(trivy[0].run, /\|\|\s*true/, 'Trivy failures must not be swallowed');

  const text = read('.github/workflows/security-scan.yml');
  assert.match(text, /docker build[^\n]*-f\s+\$\{\{\s*matrix\.target\s*\}\}\/Dockerfile/,
    'the build step must build each matrix target image');
  assert.match(text, /target:\s*\[[^\]]*backend[^\]]*frontend[^\]]*\]|target:\s*\[[^\]]*frontend[^\]]*backend[^\]]*\]/,
    'docker-scan must cover both backend and frontend images');
  assert.match(text, /trivy image[^\n]*courtzon-\$\{\{\s*matrix\.target\s*\}\}:scan/,
    'Trivy must scan the image built for the matrix target');
});

// --- P7-07: read-only E2E smoke gate --------------------------------------

test('P7-07: E2E smoke workflow is narrow, read-only and proves its own gate', () => {
  const text = read('.github/workflows/e2e-smoke.yml');
  assert.match(text, /COURTZON_NO_DB_MODE:\s*'1'/, 'smoke backend must run in no-database diagnostic mode');
  assert.match(text, /"service":"courtzon-v2-backend-diagnostic"/, 'smoke must assert diagnostic mode');
  assert.match(text, /expected exactly 3 approved read-only smoke tests/, 'smoke gate must assert the exact selected count');
  assert.match(text, /test:e2e:ci/, 'smoke must run the approved read-only selection');
  assert.match(text, /deliberate negative test/, 'smoke must prove the gate can fail');
  assert.doesNotMatch(text, /DB_PASSWORD|MYSQL|mysql/i, 'smoke workflow must not provision or touch a database');
  assert.ok(WORKSPACES['.'].scripts['test:e2e:ci'], 'root test:e2e:ci script must exist');
});

// --- P7-08: coverage measurement is wired into CI -------------------------

test('P7-08: both workspaces expose measured coverage gates in CI', () => {
  assert.ok(WORKSPACES.backend.scripts['test:coverage'], 'backend test:coverage script must exist');
  assert.ok(WORKSPACES.frontend.scripts['test:coverage'], 'frontend test:coverage script must exist');
  assert.ok(WORKSPACES.backend.devDependencies['@vitest/coverage-v8'], 'backend coverage provider must be declared');
  assert.ok(WORKSPACES.frontend.devDependencies['@vitest/coverage-v8'], 'frontend coverage provider must be declared');

  const testYml = read('.github/workflows/test.yml');
  const backendCoverage = /npm run test:coverage/.test(testYml);
  assert.ok(backendCoverage, 'test.yml must run backend test:coverage');
  assert.ok((testYml.match(/npm run test:coverage/g) ?? []).length >= 2,
    'test.yml must run coverage for both backend and frontend');

  for (const [label, configPath] of [
    ['backend', 'backend/vitest.config.ts'],
    ['frontend', 'frontend/vitest.config.ts'],
  ]) {
    const config = read(configPath);
    const block = /thresholds:\s*\{([\s\S]*?)\}/.exec(config)?.[1] ?? '';
    for (const metric of ['statements', 'branches', 'functions', 'lines']) {
      const value = new RegExp(`${metric}:\\s*(\\d+(?:\\.\\d+)?)`).exec(block)?.[1];
      assert.ok(value !== undefined, `${label} coverage threshold for ${metric} must be set`);
      assert.ok(Number(value) > 0, `${label} coverage threshold for ${metric} must be non-zero`);
    }
  }
});

// --- P7-01: integration CI target cannot drift ----------------------------

test('P7-01: CI integration job targets the approved database and port', () => {
  const jobs = workflows.get('test.yml');
  const integration = jobs?.find((job) => job.id === 'test-integration');
  assert.ok(integration, 'test-integration job must exist');
  const runs = integration.steps.filter((step) => /npm run test:int/.test(step.run ?? ''));
  assert.equal(runs.length, 1, 'exactly one integration test step');
  const body = runs[0].raw;
  assert.match(body, /DB_PORT:\s*3307/, 'integration job must use the approved port 3307');
  assert.match(body, /DB_NAME:\s*courtzon_v3/, 'integration job must use the approved database courtzon_v3');
  assert.match(body, /DB_HOST:\s*127\.0\.0\.1/, 'integration job must use loopback host');
  assert.match(
    body,
    /COURTZON_INTEGRATION_DISPOSABLE_DB:\s*["']?1["']?/,
    'integration job must explicitly enable disposable isolated mode (OI-09)',
  );
});

// --- RC-5: baseline convergence runs under the external-disposable contract --

test('RC-5: baseline convergence CI job uses the explicit external-disposable contract and marker', () => {
  const jobs = workflows.get('test.yml');
  const baseline = jobs?.find((job) => job.id === 'test-baseline-convergence');
  assert.ok(baseline, 'test-baseline-convergence job must exist');
  const runs = baseline.steps.filter((step) => /npm run test:baseline-convergence/.test(step.run ?? ''));
  assert.equal(runs.length, 1, 'exactly one baseline convergence test step');
  assert.ok(WORKSPACES.backend.scripts['test:baseline-convergence'],
    'backend package.json must expose test:baseline-convergence');
  const body = runs[0].run ?? '';
  for (const required of [
    'COURTZON_INTEGRATION_SERVICES=external-disposable',
    'COURTZON_INTEGRATION_DISPOSABLE_DB=1',
    'COURTZON_INTEGRATION_DB_HOST=127.0.0.1',
    'COURTZON_INTEGRATION_DB_PORT=3307',
    'COURTZON_INTEGRATION_DB_USER=root',
    'COURTZON_INTEGRATION_DB_PASSWORD=courtzon2026',
    'COURTZON_INTEGRATION_REDIS_HOST=127.0.0.1',
    'COURTZON_INTEGRATION_REDIS_PORT=6379',
    'COURTZON_INTEGRATION_REDIS_DB=0',
    'COURTZON_INTEGRATION_REDIS_PASSWORD=',
    'COURTZON_INTEGRATION_RUN_TOKEN="$RUN_TOKEN"',
    'openssl rand -hex 32',
    'CREATE DATABASE courtzon_integration_guard',
    'disposable_run_token',
    'run_token CHAR(64)',
    'INSERT INTO courtzon_integration_guard.disposable_run_token',
  ]) {
    assert.ok(body.includes(required), `baseline convergence CI step must include ${required}`);
  }
  assert.doesNotMatch(body, /\|\|\s*true/, 'baseline convergence step must not swallow failures');
  assert.doesNotMatch(body, /continue-on-error:\s*true/, 'baseline convergence must be blocking');

  const integrationConfig = read('backend/vitest.integration.config.ts');
  assert.match(integrationConfig, /exclude:\s*\[[\s\S]*baseline-convergence\.integration\.spec\.ts/,
    'default integration profile must exclude the external-disposable baseline convergence spec');
});

// --- G1: CI security posture and fail-closed baseline import ----------------

test('G1: test workflow uses read-only token permissions', () => {
  const text = read('.github/workflows/test.yml');
  assert.match(text, /^permissions:\n  contents: read$/m,
    'test.yml must declare least-privilege top-level contents: read permissions');
  assert.doesNotMatch(text, /permissions:\s*write-all/,
    'test.yml must not request write-all token permissions');
});

test('G1: baseline imports fail closed and credentials stay out of CLI args', () => {
  const jobs = workflows.get('test.yml');
  const backend = jobs?.find((job) => job.id === 'test-backend');
  assert.ok(backend, 'test-backend job must exist');
  const importStep = backend.steps.find((step) => step.name === 'Create fresh schema (baseline)');
  assert.ok(importStep, 'test-backend baseline import step must exist');
  assert.match(importStep.run ?? '', /set -euo pipefail/,
    'baseline import step must fail fast');
  assert.doesNotMatch(importStep.run ?? '', /--force/,
    'baseline import must not force past SQL failures');
  assert.doesNotMatch(importStep.run ?? '', /\|\|\s*(?:true|echo)\b/,
    'baseline import must not swallow failures');
  assert.match(importStep.raw, /MYSQL_PWD:\s*\S+/,
    'baseline import credentials must be supplied via the step environment');
  const text = read('.github/workflows/test.yml');
  assert.doesNotMatch(text, /\bmysql\b[^\n]*\s-p(?=\S)/,
    'mysql password flags must not appear on command lines');
});
