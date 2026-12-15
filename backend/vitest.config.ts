import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.spec.ts"],
    exclude: ["src/**/*.integration.spec.ts", "node_modules"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.spec.ts",
        "src/**/*.test.ts",
        "src/**/*.integration.spec.ts",
        "src/**/__tests__/**",
        "src/tests/**",
        "node_modules",
      ],
      thresholds: {
        // P7-08 measured baseline on the Production host (2026-12-15, commit
        // 5d129fa0, isolated container, 598 files / 8047 tests):
        // statements 51.38%, branches 48.30%, functions 46.87%, lines 52.89%.
        // Thresholds sit just below the baseline and ratchet upward from here.
        statements: 49,
        branches: 46,
        functions: 44,
        lines: 50,
      },
    },
  },
});