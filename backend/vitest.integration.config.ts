import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Pin process isolation explicitly. The suite mixes Testcontainers specs
    // (which spawn their own disposable DB) with specs that pin the shared
    // disposable test DB target (127.0.0.1:3307/courtzon_v3 inside the
    // explicitly authorized isolated test environment; owner decision
    // 2026-12-16 / Amendment A1-R1). isolate + the forks pool run each spec
    // file in its own child process, so process.env mutations cannot leak
    // into another spec file.
    isolate: true,
    pool: "forks",
    setupFiles: ["./vitest.integration.setup.ts"],
    // Test-only: opens a platform accounting period for the current business date
    // in the shared DISPOSABLE isolated test DB, when the disposable DB is
    // provisioned for the run. No persistent development DB is targeted.
    globalSetup: ["./vitest.integration.global-setup.ts"],
    include: ["src/**/*.integration.spec.ts"],
    testTimeout: 180000,
    hookTimeout: 180000,
    fileParallelism: false,
    maxWorkers: 1,
  },
});
