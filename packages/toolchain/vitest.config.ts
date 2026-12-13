// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Standalone on purpose: the root vite.config.ts pulls in the app's Pyodide and
// asset plugins, which fail when vitest is run from a workspace package.
export default defineConfig({
  // Test node types, read from the runtime's source: they are not part of any published package.
  resolve: { alias: { '@initfinity/runtime-testing': fileURLToPath(new URL('../runtime/src/testing/plan-fixtures.ts', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Test code, test support that ships in the package, and generated files are not what the tests are about.
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts', 'src/testing/**', 'src/schema.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      // Just under the measured values, so coverage can rise but not quietly fall.
      thresholds: { lines: 87, statements: 81, functions: 86, branches: 70 },
    },
  },
});
