// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

export { describeInput, parseArgv, suggest } from './argv.js';
export { loadInstalledCatalog } from './catalog.js';
export { createRegistry } from './commands/index.js';
export { CONFIG_SCHEMA_URL } from './config.js';
export {
  type AnyCommand,
  type CommandContext,
  type CommandDef,
  type CommandExample,
  defineCommand,
  type Effect,
  untrustedPaths,
} from './define.js';
export { CliError, type CliErrorOptions, ERROR_TABLE, type ErrorCode, type ErrorInfo, errorDocsUrl } from './errors.js';
export { type ExampleResult, runExamples, tokenize } from './examples.js';
export { FLOW_SCHEMA_URL, flowJsonSchema } from './flow-schema.js';
export { type FileSystem, memoryFs, nodeFs } from './fs.js';
export { type MainIo, main, splitGlobalFlags } from './main.js';
export { type Envelope, Registry } from './registry.js';
export { type CliSiteFile, cliSiteFiles, configJsonSchema } from './site-files.js';
