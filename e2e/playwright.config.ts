import { defineConfig, devices } from '@playwright/test';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3000';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

export default defineConfig({
  testDir: './scenarios',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  // Playwright refuses to run when the HTML report folder is nested inside the
  // test output folder (the HTML reporter clears its folder before generating).
  // Keep both under `test-results/e2e/` but as siblings: raw artifacts go to
  // `artifacts/`, the HTML report stays at `html/`.
  outputDir: '../test-results/e2e/artifacts',
  reporter: [
    ['html', { outputFolder: '../test-results/e2e/html' }],
    ['junit', { outputFile: '../test-results/e2e/junit.xml' }],
    ['json', { outputFile: '../test-results/e2e/results.json' }],
    ['list'],
  ],
  use: {
    baseURL: FRONTEND_URL,
    trace: 'on-first-retry',
    video: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: 15000,
    navigationTimeout: 30000,
  },
  // CZ-033 E1-R: projects no longer depend on `smoke`. The smoke project's
  // login spec writes a user to the database, and Playwright runs project
  // dependencies even when the selected tests are skipped. The `smoke` project
  // is retained, but must now be selected explicitly.
  projects: [
    {
      name: 'smoke',
      testMatch: '**/smoke/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
      timeout: 120_000,
    },
    {
      name: 'critical',
      testMatch: [
        '**/booking/*.spec.ts',
        '**/payments/*.spec.ts',
        '**/notifications/*.spec.ts',
        '**/match/*.spec.ts',
        '**/wallet/*.spec.ts',
        '**/tournament/*.spec.ts',
      ],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'realtime',
      testMatch: '**/realtime/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'admin',
      testMatch: '**/admin/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // E3 — read-only axe accessibility scan (public pages only).
      // Standalone: no `smoke` dependency, no DB-writing fixtures.
      name: 'a11y',
      testMatch: '**/a11y/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
      timeout: 180_000,
    },
    {
      name: 'all',
      testMatch: '**/*.spec.ts',
      // E3 a11y scans run in their own project only.
      testIgnore: '**/a11y/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
