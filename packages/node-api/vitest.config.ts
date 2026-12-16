// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { defineConfig } from 'vitest/config';

// Standalone on purpose: the root vite.config.ts pulls in the app's Pyodide and
// asset plugins, which fail when vitest is run from a workspace package.
export default defineConfig({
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
      thresholds: { lines: 50, statements: 52, functions: 27, branches: 45 },
    },
  },
});
