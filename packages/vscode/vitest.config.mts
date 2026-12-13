// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { defineConfig } from 'vitest/config';

// Standalone on purpose: the root vite.config.ts pulls in the app's Pyodide and asset plugins.
export default defineConfig({ test: { environment: 'node', include: ['src/**/*.test.ts'] } });
