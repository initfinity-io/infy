// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
export { bless, diffGolden, type GoldenDiff, normalizeLog } from './golden.js';
export {
  type Assertion,
  type Difference,
  type Mock,
  type Recording,
  readPath,
  record,
  runTest,
  type ShapeEntry,
  type TestOptions,
  type TestResult,
  updateRecording,
} from './test-run.js';
