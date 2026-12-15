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
        // P7-08 measured baseline on the Production host (2026-12-15):
        // statements 56.01%, branches 52.18%, functions 40.73%, lines 61.00%.
        // Thresholds sit just below the baseline and ratchet upward from here.
        statements: 54,
        branches: 50,
        functions: 38,
        lines: 58,
      },
    },
  },
});
