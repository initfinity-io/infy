// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
/**
 * The package name.
 * @internal
 */
export const PACKAGE = '@initfinity/toolchain';
export {
  type BuilderLock,
  type BuildOptions,
  type BuildResult,
  build,
  checkBuilder,
  flowText,
  LOCK_FORMAT,
  lockPath,
} from './build.js';
export {
  BUNDLE_FORMAT,
  type Bundle,
  type BundleResult,
  bundleFiles,
  createBundle,
  type PackRef,
  type SubflowRef,
  verifyBundle,
} from './bundle.js';
export {
  type Contract,
  type ContractChange,
  type ContractReport,
  checkAgainst,
  contractChanges,
  contractOf,
} from './contract.js';
export { type DeployTarget, deploy, type Receipt, sigPath, type Upload, verifierTarget } from './deploy.js';
export {
  type CaseResult,
  type CaseStatus,
  createTest,
  EVAL_FORMAT,
  type EvalCase,
  type EvalFile,
  evalCases,
  evalTask,
  type Judge,
  type Judgment,
  judgePrompt,
  parseJudgeScore,
  runTestFile,
  type Scorer,
  scorers,
  TEST_FORMAT,
  type TestFile,
  updateTestFile,
} from './flowtest.js';
export { memoryFs, type ProjectFs } from './fs.js';
export { type McpTool, mcpToolOf } from './mcp-tool.js';
export { blank, lintNodeSource } from './packlint.js';
export { applyPatch } from './patch.js';
export { isSubschema } from './subschema.js';
export {
  applyUpgrade,
  checkPins,
  checkPublish,
  DECLARATIONS,
  type Declaration,
  type Delta,
  type PackInfo,
  planUpgrade,
  type UpgradePlan,
} from './upgrade.js';
