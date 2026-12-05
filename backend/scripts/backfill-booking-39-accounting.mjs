#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// D-06 — ONE-OFF, ID-RESTRICTED ACCOUNTING BACKFILL RUNNER (Booking #39)
//
// This is a THIN production wrapper around the COMPILED runner:
//   dist/modules/financial/application/booking-backfill.runner.js
//
// It is production-compatible JavaScript (no `tsx`, no `../src` imports) so it
// runs inside the backend container:
//   node scripts/backfill-booking-39-accounting.mjs                       # dry-run
//   node scripts/backfill-booking-39-accounting.mjs --execute --confirm-booking-39
//
// SAFETY:
//   * Dry-run is the default (SELECTs only).
//   * Execution requires BOTH --execute AND --confirm-booking-39.
//   * Booking #39 / organisation #39 / card / EGP / 100.00 are hard-coded.
//   * Posting is performed ONLY by the official accounting engine; this script
//     never writes journals, ledger/balance rows, booking/payment state or
//     outbox records.
//   * Idempotent: re-running safely resumes a missing group and never duplicates
//     an already-committed group.
//
// Do NOT run this against production until the owner has separately authorized
// the financial backfill execution.
// ─────────────────────────────────────────────────────────────────────────────

import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const runnerPath = resolve(scriptDir, '../dist/modules/financial/application/booking-backfill.runner.js');

let mod;
try {
  mod = await import(pathToFileURL(runnerPath).href);
} catch (err) {
  console.error('FATAL: could not load the compiled runner from dist.');
  console.error(`  expected: ${runnerPath}`);
  console.error(`  ${err instanceof Error ? err.message : String(err)}`);
  console.error('Build the backend first (npm run build) and run this inside the backend image/container.');
  process.exit(1);
}

const { runBackfill, shutdownRunner } = mod;

let exitCode = 1;
try {
  exitCode = await runBackfill(process.argv.slice(2));
} catch (err) {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  exitCode = 1;
} finally {
  if (typeof shutdownRunner === 'function') {
    try {
      await shutdownRunner();
    } catch {
      /* ignore pool shutdown errors */
    }
  }
}

// Explicit exit so a lingering pool handle cannot keep the process alive.
process.exit(exitCode);
