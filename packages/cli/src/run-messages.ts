// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
/** Strings for `run`, keyed so a locale table can replace them. English is the source. */
const EN = {
  'run.notFlow': 'Expected a flow in the initfinity.flow/1 format (JSON, or FDL 1).',
  'run.noTrigger': 'The flow has no trigger named {id} (triggers: {have}).',
  'run.badInputs': 'The run inputs do not fit the flow. {problems}',
  'run.badJson': 'The file is not valid JSON.',
  'run.permission':
    'This flow needs permissions that were not granted: {codes}. Re-run with the matching --allow flag, or review the declaration first.',
  'run.permissionServer':
    'This flow needs permissions this server was not started with: {codes}. Tell the user which host or path the flow needs and why; they can restart the server with the matching --allow flag.',
  'run.timeLimit':
    'The run was stopped after {seconds} seconds, the limit for one tool call. Give the flow less to do, or run it in a terminal.',
  'run.invalid': 'The flow did not compile: {codes}.',
  'run.noRunToResume': 'No stored run named {id} in {dir}.',
  'run.resumeNeedsId': '--resume needs --run-id.',
  'run.suspended':
    'The run is waiting on {awaiting}. Answer it with: infy run {file} --resume --run-id {id} --answer {first} --answer-value <json>',
  'eval.badJson':
    'An eval file is JSON ({"format": "initfinity.eval/1", ...}); the flow it names can be FDL, JSON or FLOB.',
  'eval.notEval': 'Expected an eval file: {"format": "initfinity.eval/1", "flow": path, "cases": [...]}.',
  'eval.needsLive': 'Some cases have no recording for the current flow. Run once with --live to record them.',
  'eval.needsJudge':
    'The judge scorer needs a model. Set INFY_LLM_MODEL and INFY_LLM_KEY, plus INFY_LLM_BASE_URL for an OpenAI-compatible server, or INFY_LLM_PROVIDER=anthropic.',
  'llm.needsAccount':
    'The platform model needs your Initfinity account or a model server. Sign in with `infy login` (approve the ai:use scope), or set INFY_LLM_BASE_URL and INFY_LLM_MODEL.',
  'llm.needsScope':
    'Your saved sign-in does not include the ai:use scope, which model calls on your account need. Run `infy login --scope ai:use` to add it.',
  'llm.partial':
    '{set} is set but {missing} is not. A model server needs both (INFY_LLM_PROVIDER=anthropic needs only INFY_LLM_MODEL and INFY_LLM_KEY).',
  'ai.none':
    'No AI is set up. Set one provider key ({keys}), sign in with `infy login --scope ai:use`, or set INFY_LLM_BASE_URL and INFY_LLM_MODEL for your own server.',
  'ai.several':
    'Several provider keys are set: {keys}. Choose one with INFY_LLM_PROVIDER={first} (or {rest}), or leave only one set.',
  'ai.badProvider': 'INFY_LLM_PROVIDER is "{value}". Use one of: {ids}.',
  'ai.noKey': 'INFY_LLM_PROVIDER={id} needs {variable} or INFY_LLM_KEY.',
  'ai.partial':
    '{missing} is not set. Your own model server needs INFY_LLM_BASE_URL and INFY_LLM_MODEL (INFY_LLM_PROVIDER=anthropic needs only a model and a key).',
  'ai.badBase': '{variable} is not an http or https address.',
  'ai.command.conflict': 'INFY_LLM_COMMAND is set together with {others}. Keep one of the two.',
  'ai.command.model': '--model does not reach INFY_LLM_COMMAND. Name the model in the command itself.',
  'ai.command.quote': 'INFY_LLM_COMMAND has a quote that is not closed.',
  'ai.command.empty': 'INFY_LLM_COMMAND names no program.',
  'ai.command.relative':
    'INFY_LLM_COMMAND starts with "{program}", a path that depends on the folder. Use a full path, or a name on your PATH.',
  'ai.command.missing': '{name}, named in INFY_LLM_COMMAND, was not found.',
  'ai.command.noStart': '{name}, named in INFY_LLM_COMMAND, could not be started ({reason}).',
  'ai.command.startHint':
    'Check the name, or use a full path. It starts without a shell, so aliases, pipes, and Windows .cmd files do not work.',
  'ai.command.batch':
    '{name}, named in INFY_LLM_COMMAND, is a Windows batch file ({file}), which starts only through a shell, and the command is started without one.',
  'ai.command.batchHint':
    'Name the program the batch file runs instead. For a tool installed with npm, that is usually `node` followed by the full path of its script, which the batch file shows.',
  'ai.command.failed': '{name} ended with {code}.',
  'ai.command.failedHint': 'Try the command from INFY_LLM_COMMAND by itself, with a short text on its standard input.',
  'ai.command.silent': '{name} ended without printing a reply.',
  'ai.command.long': '{name} printed far more than a flow, so it was stopped.',
  'ai.expired': 'Your saved sign-in has expired, so your Initfinity account is not used.',
  'gen.notFdl': '{file} is not an .fdl file.',
  'gen.notFdlHint': 'gen writes FDL. Use a name that ends in .fdl, then `initfinity convert` for another format.',
  'gen.noStdin': 'There is no standard input to read the request from.',
  'gen.noPrompt': 'The request is empty. Say what the flow should do.',
  'gen.repairing': 'The flow has {count} problem(s); asking for a fix ({round} of {max})',
  'gen.empty': 'The flow has no nodes.',
  'gen.noHost':
    'Node "{node}" reaches the network at an address that is not fixed in the flow. Add $needs=`{"net":["<host>"]}` to it before you run the flow.',
  'host.notDeclared':
    'Node "{node}" calls {hosts}, but the flow does not declare that host, so the run would be refused. Set {needs} on the node.',
  'gen.canceled': 'Canceled while waiting for the model.',
  'gen.timeout': 'The model did not answer within {minutes} minutes.',
  'gen.timeoutHint': 'Try again, or choose a faster model with --model.',
  'gen.promptCut':
    'The model server read only {tokens} tokens, less than the whole request, so the flow may be wrong. Raise its context length to at least 12,000 tokens (for Ollama, OLLAMA_CONTEXT_LENGTH).',
  'gen.cutOff': 'The reply was cut off before the flow was complete.',
  'gen.cutOffHint': 'Ask for a smaller flow, or choose a model that can write longer replies.',
  'gen.cutOffAccount': "Ask for a smaller flow, or use your own provider key; your plan limits a reply's length.",
  'gen.noFlow': 'The model did not return a flow.',
  'gen.refused': 'Check that the key or sign-in is valid and may use this model.',
  'gen.limited': 'Wait and try again, or check the usage limits of the AI you are using.',
  'gen.noCredit': 'The account behind this key does not have enough credit. Add credit, or use another AI.',
  'gen.rejected': 'Check the model name (--model or INFY_LLM_MODEL) and the server address.',
  'gen.stillBroken': 'The flow still has problems after {rounds} repair(s):',
  'gen.nothingWritten': 'Nothing was written.',
  'gen.kept': 'Kept the rejected flow in {file}.',
  'gen.edit.missing': 'No such file: {file}. Leave out --edit to write a new flow.',
  'gen.edit.force': '--edit and --force do not go together: --edit changes the file, --force replaces it.',
  'gen.edit.invalid': '{file} has {count} error(s), so it cannot be edited this way yet.',
  'gen.edit.invalidHint': 'Run `infy check {file}` and fix what it lists first.',
  'gen.edit.ask': 'Save these changes to {file}?',
  'gen.edit.needsYes': 'An edit is shown for approval before it is saved, and nobody can be asked here.',
  'gen.edit.needsYesHint': 'Run it in a terminal without `--prompt -`, or pass --yes to save the edit unseen.',
  'gen.edit.secrets': 'The file seems to hold a secret at {places}, and --edit sends the file to the AI.',
  'gen.edit.secretsHint': 'Move it to a stored credential, or pass --allow-secrets to send the file as it is.',
  'gen.edit.changed': '{file} changed while the edit was being made, so it was left alone.',
  'gen.edit.changedHint': 'Run the command again to edit the new version.',
  'gen.edit.none': 'The model changed nothing in {file}.',
  'gen.edit.declined': 'Not saved. {file} is as it was.',
  'gen.verify.running': 'Trying the flow on an example, with no permissions',
  'gen.verify.repairing': 'The result was not the expected one; asking for a fix',
  'gen.verify.matchedUser': 'Verified: it gave the result you expected.',
  'gen.verify.matchedModel':
    "Tried: it gave the result the model expected. The example is the model's own, so check it.",
  'gen.verify.mismatchedUser': 'The flow does not give the result you expected:',
  'gen.verify.mismatchedModel': "The flow does not give the result in the model's own example:",
  'gen.verify.no-example': 'Not verified: the model gave no usable example. Pass --expect to give your own.',
  'gen.verify.nothing-to-compare':
    'Not verified: it ran without an error, but there was no expected result to compare.',
  'gen.verify.permission': 'Not verified: it needs a permission, and a trial run has none.',
  'gen.verify.waits': 'Not verified: it waits for a person.',
  'gen.verify.time-limit': 'Not verified: the trial run was stopped after 10 seconds.',
  'gen.verify.example-changed':
    'Not verified: the model changed its example after seeing the result, so the match proves nothing.',
  'gen.verify.noExpect': '--input needs --expect, the outputs the flow should give for it.',
  'gen.verify.notObject': '{flag} takes a JSON object with a value for each name.',
  'gen.next': 'Read it before you run it: infy plan {file}',
  'llm.noCredential': 'The credential "{name}" is not set. Set the environment variable {variable} to its value.',
  'bundle.written': 'Wrote {file} ({hash}).',
  'build.drift':
    'The output was edited by hand or the builder changed without a rebuild. Re-run with --force to overwrite.',
  'build.noSource': 'No builder source at {file}.',
  'test.noTest': 'No test recorded at {file}. Record one with --record.',
  'test.exists': 'A test already exists at {file}. Use --update to re-record it.',
  'test.review': 'The flow changed since this test was recorded. Review the difference and run with --update.',
  'test.updateDeclined': 'The recording was not changed.',
} as const;

export type MessageKey = keyof typeof EN;

export function msg(key: MessageKey, params: Record<string, string | number> = {}): string {
  return EN[key].replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}
