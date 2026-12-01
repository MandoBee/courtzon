import { defineConfig, devices } from '@playwright/test';

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';

export default defineConfig({
  testDir: './scenarios',
  testMatch: '**/tournament/p0-public-readonly.spec.ts',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  outputDir: '../test-results/e2e-smoke/artifacts',
  reporter: [
    ['html', { outputFolder: '../test-results/e2e-smoke/html', open: 'never' }],
    ['junit', { outputFile: '../test-results/e2e-smoke/junit.xml' }],
    ['json', { outputFile: '../test-results/e2e-smoke/results.json' }],
    ['line'],
  ],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: FRONTEND_URL,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
});
