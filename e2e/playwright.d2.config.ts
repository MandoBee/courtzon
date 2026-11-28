import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * D2 independent revalidation config.
 * Keeps the authoritative projects/use settings from the main config but writes
 * the raw report into a uniquely named directory supplied by the caller, so
 * historical evidence files are never overwritten.
 */
const evidenceDir = process.env.D2_EVIDENCE_DIR || '../test-results/e2e/d2-evidence';

export default defineConfig({
  ...base,
  testDir: './scenarios',
  outputDir: process.env.D2_ARTIFACTS_DIR || `${evidenceDir}/artifacts`,
  reporter: [
    ['list'],
    ['json', { outputFile: process.env.D2_RESULTS_FILE || `${evidenceDir}/results.json` }],
  ],
});
