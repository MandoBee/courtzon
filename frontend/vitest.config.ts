import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    css: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.{test,spec}.{ts,tsx}',
        'src/test/**',
        'src/**/*.d.ts',
        'src/main.tsx',
        'node_modules',
      ],
      thresholds: {
        // P7-08 measured baseline on the Production host (2026-12-15, commit
        // 8b3e1ed9, isolated container, 196 files / 1783 tests) across all
        // included source files: statements 33.33%, branches 31.56%,
        // functions 22.91%, lines 36.81%. Thresholds sit just below the
        // measured baseline and ratchet upward from here.
        statements: 31,
        branches: 29,
        functions: 20,
        lines: 34,
      },
    },
  },
});
