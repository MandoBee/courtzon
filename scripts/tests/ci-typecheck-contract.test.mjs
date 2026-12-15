import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// CZ-042 contract: the frontend TypeScript gate must perform a real
// project-reference typecheck. `frontend/tsconfig.json` is solution-style
// (`files: []` + `references`), so `tsc --noEmit` against it compiles zero
// files and still exits 0. These checks fail if that no-op returns.
//
// Static only: reads configuration and workflow text. No Docker, DB, network,
// TypeScript execution or file writes.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

// tsconfig files are JSONC (comments are legal). Strip comments and trailing
// commas outside string literals, then parse.
function parseJsonc(text) {
  let out = '';
  let inString = false;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    if (inLine) {
      if (c === '\n') {
        inLine = false;
        out += c;
      }
      continue;
    }
    if (inBlock) {
      if (c === '*' && next === '/') {
        inBlock = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      out += c;
      if (c === '\\') {
        out += next ?? '';
        i += 1;
        continue;
      }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === '/' && next === '/') {
      inLine = true;
      i += 1;
      continue;
    }
    if (c === '/' && next === '*') {
      inBlock = true;
      i += 1;
      continue;
    }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}
const readJsonc = (rel) => parseJsonc(read(rel));

// --- minimal workflow reader (no YAML dependency) -------------------------

// Extracts `jobs:` entries and their `steps:` items with the keys that decide
// what a step executes and where it executes.
function parseWorkflow(text) {
  const lines = text.split(/\r?\n/);
  const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  assert.ok(jobsAt >= 0, 'workflow must declare a top-level jobs: block');

  const jobs = [];
  let current = null;
  for (let i = jobsAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\S/.test(line)) break;
    const jobKey = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (jobKey) {
      current = { name: jobKey[1], lines: [] };
      jobs.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  return jobs.map((job) => {
    const block = job.lines.join('\n');
    const defaults =
      /defaults:\s*\n\s*run:\s*\n\s*working-directory:\s*(\S+)/.exec(block)?.[1] ?? null;
    return { name: job.name, defaults, steps: parseSteps(job.lines) };
  });
}

function parseSteps(lines) {
  const items = [];
  let cur = null;
  for (const line of lines) {
    if (/^ {4}steps:\s*$/.test(line)) continue;
    if (/^ {6}- /.test(line)) {
      cur = [line.trim().replace(/^- /, '')];
      items.push(cur);
      continue;
    }
    if (cur) cur.push(line.trim());
  }
  return items.map((itemLines) => {
    const body = itemLines.join('\n');
    return {
      body,
      run: /(?:^|\n)run:\s*([^\n]+)/.exec(body)?.[1]?.trim() ?? null,
      workingDirectory: /(?:^|\n)working-directory:\s*([^\n]+)/.exec(body)?.[1]?.trim() ?? null,
      condition: /(?:^|\n)if:\s*([^\n]+)/.exec(body)?.[1]?.trim() ?? null,
      continueOnError: /(?:^|\n)continue-on-error:\s*true\b/.test(body),
    };
  });
}

const executesTypecheckScript = (step) => /^npm run typecheck\b/.test(step.run ?? '');

// The known no-op: a bare `tsc --noEmit` (or `npx tsc --noEmit`) without build
// mode. Against the solution config it compiles nothing.
function isNoopTsc(run) {
  if (!run) return false;
  const plain = /(?:^|\s)(?:npx\s+)?tsc\s+--noEmit(?:\s|$)/.test(run);
  const buildMode = /(?:^|\s)(?:-b|--build)(?:\s|$)/.test(run);
  return plain && !buildMode;
}

const effectiveDir = (job, step) => step.workingDirectory ?? job.defaults;

const silentSkip = (step) =>
  step.continueOnError || /--if-present/.test(`${step.run ?? ''}\n${step.body}`) || /\|\|/.test(step.run ?? '');

// --- the solution configuration itself ------------------------------------

test('CZ-042: frontend tsconfig is solution-style with real project sources', () => {
  const tsconfig = readJsonc('frontend/tsconfig.json');
  assert.deepEqual(tsconfig.files, [], 'frontend/tsconfig.json must keep files: [] (solution style)');
  assert.equal(tsconfig.include, undefined, 'the solution config must not include sources directly');
  assert.ok(Array.isArray(tsconfig.references) && tsconfig.references.length >= 2,
    'the solution config must reference the app and node projects');
  const referenced = tsconfig.references.map((ref) => ref.path);
  assert.ok(referenced.includes('./tsconfig.app.json'), 'app project must be referenced');
  for (const rel of ['frontend/tsconfig.app.json', 'frontend/tsconfig.node.json']) {
    const project = readJsonc(rel);
    assert.ok(Array.isArray(project.include) && project.include.length > 0,
      `${rel} must include real sources`);
  }
});

test('CZ-042: package.json exposes a build-mode typecheck script', () => {
  const pkg = readJson('frontend/package.json');
  const command = pkg.scripts?.typecheck;
  assert.ok(typeof command === 'string' && command.length > 0, 'scripts.typecheck must exist');
  assert.match(command, /(?:^|\s)tsc(?:\s|$)/, 'the script must invoke tsc');
  assert.match(command, /(?:^|\s)(?:-b|--build)(?:\s|$)/, 'the script must use project-reference build mode');
  assert.ok(!isNoopTsc(command), 'the script must not be the known no-op');
  assert.doesNotMatch(command, /--if-present/, 'the script must not be optional');
});

test('CZ-042: lint.yml frontend job runs the typecheck script and nothing weaker', () => {
  const jobs = parseWorkflow(read('.github/workflows/lint.yml'));
  const frontend = jobs.find((job) => job.name === 'lint-frontend');
  assert.ok(frontend, 'lint.yml must contain the lint-frontend job');

  const typechecks = frontend.steps.filter(executesTypecheckScript);
  assert.equal(typechecks.length, 1, 'exactly one frontend typecheck step');
  assert.equal(effectiveDir(frontend, typechecks[0]), 'frontend',
    'the typecheck must run in the frontend workspace');

  for (const step of frontend.steps) {
    assert.ok(!isNoopTsc(step.run), `no-op tsc step: ${step.run}`);
    assert.ok(!silentSkip(step), `frontend step may be skipped silently: ${step.run}`);
  }

  const backend = jobs.find((job) => job.name === 'lint-backend');
  assert.ok(backend, 'lint.yml must still contain the lint-backend job');
  assert.ok(backend.steps.some((step) => /(?:^|\s)tsc\s+--noEmit/.test(step.run ?? '')),
    'the backend leg must keep its own effective check');
});

test('CZ-042: security-scan.yml guards each matrix leg with its own real check', () => {
  const jobs = parseWorkflow(read('.github/workflows/security-scan.yml'));
  const lint = jobs.find((job) => job.name === 'lint');
  assert.ok(lint, 'security-scan.yml must contain the lint job');

  const typechecks = lint.steps.filter(executesTypecheckScript);
  assert.equal(typechecks.length, 1, 'exactly one frontend typecheck step');
  const [frontendCheck] = typechecks;
  assert.equal(effectiveDir(lint, frontendCheck), '${{ matrix.dir }}');
  assert.match(frontendCheck.condition ?? '', /matrix\.dir\s*==\s*'frontend'/,
    'the frontend check must be guarded to the frontend leg only');
  assert.ok(!silentSkip(frontendCheck), 'the frontend check must not be skippable');

  const backendNoop = lint.steps.filter((step) => /tsc\s+--noEmit/.test(step.run ?? ''));
  assert.equal(backendNoop.length, 1, 'the backend leg keeps exactly one tsc --noEmit step');
  assert.match(backendNoop[0].condition ?? '', /matrix\.dir\s*==\s*'backend'/,
    'the backend check must be guarded to the backend leg only');

  for (const step of lint.steps) {
    if (!isNoopTsc(step.run)) continue;
    const dir = effectiveDir(lint, step) ?? '';
    if (dir.includes('matrix.dir')) {
      assert.match(step.condition ?? '', /matrix\.dir\s*==\s*'backend'/,
        'an unguarded matrix no-op could run in the frontend workspace');
    } else {
      assert.doesNotMatch(dir, /frontend/, 'a frontend no-op tsc step must not exist');
    }
  }
});

test('CZ-042: no workflow applies the no-op tsc to the frontend workspace', () => {
  const dir = join(ROOT, '.github', 'workflows');
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0, 'workflows directory must not be empty');
  for (const file of files) {
    for (const job of parseWorkflow(readFileSync(join(dir, file), 'utf8'))) {
      for (const step of job.steps) {
        if (!isNoopTsc(step.run)) continue;
        const where = effectiveDir(job, step) ?? '';
        const label = `${file} job ${job.name}: ${step.run}`;
        assert.doesNotMatch(where, /frontend/, `no-op tsc in the frontend workspace (${label})`);
        if (where.includes('matrix.dir')) {
          assert.match(step.condition ?? '', /matrix\.dir\s*==\s*'backend'/,
            `matrix no-op could reach the frontend leg (${label})`);
        }
      }
    }
  }
});
