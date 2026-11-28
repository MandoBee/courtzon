import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Static-only deployment contract checks: no Docker, DB, network or writes.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('backend Docker HEALTHCHECK uses the liveness endpoint per ADR 005', () => {
  const dockerfile = read('backend/Dockerfile');
  const healthcheck = dockerfile.match(/HEALTHCHECK[\s\S]*?\r?\n\s*CMD[^\r\n]*/)?.[0] ?? '';
  assert.match(healthcheck, /\/health\/live/, 'HEALTHCHECK must use /health/live');
  assert.doesNotMatch(healthcheck, /\/health\/ready/, 'readiness must not gate container liveness');
  assert.match(read('docs/adr/005-health-endpoint-strategy.md'), /GET \/health\/live/);
});

test('frontend Dockerfile exposes VITE_API_URL as an optional build arg', () => {
  const dockerfile = read('frontend/Dockerfile');
  assert.match(dockerfile, /^ARG VITE_API_URL$/m);
  assert.match(dockerfile, /^ENV VITE_API_URL=\$VITE_API_URL$/m);
  assert.match(read('frontend/src/services/api.ts'), /import\.meta\.env\.VITE_API_URL/);
});

test('docker-compose forwards VITE_API_URL to the frontend build', () => {
  const compose = read('docker-compose.yml');
  const frontend = compose.slice(compose.indexOf('  frontend:'));
  assert.match(frontend, /VITE_API_URL:\s*\$\{VITE_API_URL:-\}/);
});

test('migration validation triggers on migration and baseline changes', () => {
  const workflow = read('.github/workflows/migration-validation.yml');
  assert.match(workflow, /database\/migrations\/\*\*/);
  assert.match(workflow, /database\/baseline\/\*\*/);
  assert.match(workflow, /database\/seeds\/\*\*/);
});

test('migration workflows do not use the unsupported migrate --seed flag', () => {
  for (const file of [
    '.github/workflows/migration-validation.yml',
    '.github/workflows/restore-validation.yml',
  ]) {
    const workflow = read(file);
    assert.doesNotMatch(workflow, /migrate\.js --fresh --seed/);
    assert.match(workflow, /migrate\.js --fresh --confirm-destructive-fresh/);
    assert.match(workflow, /scripts\/seed\.js/);
  }
});

test('secrets scan fails the pipeline', () => {
  const workflow = read('.github/workflows/security-scan.yml');
  const step = workflow.slice(workflow.indexOf('name: Scan for secrets'));
  assert.match(step, /trufflehog/);
  assert.doesNotMatch(step, /\|\|\s*true/);
});

test('CI Docker build stamps SOURCE_COMMIT', () => {
  const workflow = read('.github/workflows/build.yml');
  assert.match(workflow, /--build-arg SOURCE_COMMIT=\$\{\{ github\.sha \}\}/);
});
