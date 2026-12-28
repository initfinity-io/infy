// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { Registry } from '../registry.js';
import agent from './agent.js';
import { login, logout, whoami } from './auth.js';
import { backupsCreate, backupsList } from './backups.js';
import build from './build.js';
import bundle from './bundle.js';
import catalogUpdate from './catalog-update.js';
import check from './check.js';
import cliSearch from './cli-search.js';
import complete from './complete.js';
import completion from './completion.js';
import convert from './convert.js';
import { credentialsCreate, credentialsDelete, credentialsList, credentialsReplace } from './credentials.js';
import deploy from './deploy.js';
import dev from './dev.js';
import diff from './diff.js';
import { docsGet, docsLlms, docsSearch } from './docs.js';
import doctor from './doctor.js';
import evalCmd from './eval.js';
import explain from './explain.js';
import {
  flowsDiff,
  flowsDisable,
  flowsEnable,
  flowsLink,
  flowsList,
  flowsLogs,
  flowsPublish,
  flowsPublished,
  flowsPull,
  flowsPush,
  flowsRestore,
  flowsRun,
  flowsRuns,
  flowsSchedules,
  flowsUnlink,
  flowsUnpublish,
  flowsVersions,
  flowsWebhookTokenNew,
  flowsWebhookTokenRevoke,
  flowsWebhookTokenStatus,
  usage,
} from './flows.js';
import format from './format.js';
import gen from './gen.js';
import git from './git.js';
import gitMergeDriver from './git-merge.js';
import gitTextconv from './git-textconv.js';
import init from './init.js';
import lsp from './lsp.js';
import mcp from './mcp.js';
import mcpServe from './mcp-serve.js';
import merge from './merge.js';
import newFlow from './new.js';
import { nodesDescribe, nodesList, nodesSearch } from './nodes.js';
import open from './open.js';
import { orgsList, orgUse } from './orgs.js';
import packLint from './pack-lint.js';
import plan from './plan.js';
import plugin, { pluginNew, pluginPack, pluginPublish, pluginStatus, pluginTerms, pluginWithdraw } from './plugin.js';
import run from './run.js';
import runsPrune from './runs-prune.js';
import schema from './schema.js';
import selfUpdate from './self-update.js';
import testCmd from './test.js';
import { toolsCall, toolsList, toolsSchema } from './tools.js';
import triggerFire from './trigger-fire.js';
import upgrade from './upgrade.js';
import version from './version.js';
import watch from './watch.js';

/**
 * The registry the `initfinity` binary, the MCP server and the docs generator all share.
 * @internal
 */
export function createRegistry(): Registry {
  return new Registry().register(
    agent,
    backupsCreate,
    backupsList,
    catalogUpdate,
    check,
    complete,
    cliSearch,
    completion,
    convert,
    credentialsCreate,
    credentialsDelete,
    credentialsList,
    credentialsReplace,
    diff,
    docsGet,
    docsLlms,
    docsSearch,
    doctor,
    explain,
    flowsEnable,
    flowsDiff,
    flowsLink,
    flowsList,
    flowsLogs,
    flowsPublish,
    flowsPublished,
    flowsPull,
    flowsPush,
    flowsRestore,
    flowsRun,
    flowsRuns,
    flowsSchedules,
    flowsDisable,
    flowsUnlink,
    flowsUnpublish,
    flowsVersions,
    flowsWebhookTokenNew,
    flowsWebhookTokenRevoke,
    flowsWebhookTokenStatus,
    format,
    gen,
    git,
    gitMergeDriver,
    gitTextconv,
    init,
    login,
    logout,
    lsp,
    mcp,
    mcpServe,
    merge,
    newFlow,
    nodesDescribe,
    nodesList,
    nodesSearch,
    open,
    orgUse,
    orgsList,
    plan,
    plugin,
    pluginNew,
    pluginPack,
    pluginPublish,
    pluginStatus,
    pluginTerms,
    pluginWithdraw,
    run,
    dev,
    deploy,
    evalCmd,
    packLint,
    triggerFire,
    toolsList,
    toolsSchema,
    toolsCall,
    runsPrune,
    bundle,
    build,
    testCmd,
    schema,
    selfUpdate,
    upgrade,
    usage,
    version,
    watch,
    whoami,
  );
}
