// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { LanguageClient } from 'vscode-languageclient/node';
import { flobHtml, type Graph, graphHtml } from './graph';

let client: LanguageClient | undefined;

/** Setting, then the workspace's node_modules/.bin, then PATH. */
export function resolveServer(root: string | undefined): string {
  const configured = vscode.workspace.getConfiguration('initfinity').get<string>('path');
  if (configured) return configured;
  if (root) {
    const bin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'initfinity.cmd' : 'initfinity');
    if (fs.existsSync(bin)) return bin;
  }
  return 'initfinity';
}

const INSTALL_URL = 'https://github.com/initfinity-io/infy#readme';

/** True when the executable itself was not found, as opposed to a failure while it ran. */
export function isMissingCli(err: unknown, stderr = ''): boolean {
  const e = err as { code?: unknown; message?: unknown } | null | undefined;
  if (e?.code === 'ENOENT') return true;
  // On Windows the command runs through cmd.exe, which reports a missing program on stderr with exit code 1.
  return /is not recognized as an internal or external command/i.test(
    `${stderr}\n${typeof e?.message === 'string' ? e.message : ''}`,
  );
}

/** What to tell someone who has the extension but not the CLI it runs. */
export function missingCliText(command: string): string {
  return `Initfinity could not find "${command}". The extension needs the Initfinity CLI for diagnostics, completion, and the graph view. Install it with "npm install -g initfinity", or set "initfinity.path" to the executable.`;
}

async function reportMissingCli(command: string): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    missingCliText(command),
    'Install instructions',
    'Open settings',
  );
  if (choice === 'Install instructions') await vscode.env.openExternal(vscode.Uri.parse(INSTALL_URL));
  else if (choice === 'Open settings')
    await vscode.commands.executeCommand('workbench.action.openSettings', 'initfinity.path');
}

/** Whether `command` can be started at all; any other failure is left for the caller to report. */
function cliMissing(command: string, cwd: string | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      command,
      ['--version'],
      { cwd, shell: process.platform === 'win32', timeout: 10_000 },
      (err, _out, stderr) => resolve(err ? isMissingCli(err, stderr) : false),
    );
  });
}

async function start(context: vscode.ExtensionContext): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const command = resolveServer(root);
  if (await cliMissing(command, root)) {
    await reportMissingCli(command);
    return;
  }
  const started = new LanguageClient(
    'initfinity',
    'Initfinity',
    { command, args: ['lsp'], options: { cwd: root, shell: process.platform === 'win32' } },
    {
      documentSelector: [
        { scheme: 'file', language: 'fdl' },
        { scheme: 'untitled', language: 'fdl' },
      ],
      middleware: {
        provideCodeLenses: (document, token, next) =>
          vscode.workspace.getConfiguration('initfinity').get('codeLens', true) ? next(document, token) : [],
      },
    },
  );
  client = started;
  context.subscriptions.push({ dispose: () => void client?.stop() });
  try {
    await started.start();
  } catch (err) {
    client = undefined;
    vscode.window.showErrorMessage(
      `Initfinity could not start "${command} lsp": ${err instanceof Error ? err.message : err}. Install the CLI (npm install -g initfinity) or set "initfinity.path".`,
    );
  }
}

async function restart(context: vscode.ExtensionContext): Promise<void> {
  if (client) await client.stop().catch(() => undefined);
  client = undefined;
  await start(context);
}

/** Launch the flow in the web app through the CLI (`initfinity open`). */
async function openInApp(uri: string): Promise<void> {
  const target = vscode.Uri.parse(uri);
  if (target.scheme !== 'file') {
    vscode.window.showInformationMessage('Save the flow to a file first, then open it in Initfinity.');
    return;
  }
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === target.toString());
  if (doc?.isDirty) await doc.save();
  const folder = vscode.workspace.getWorkspaceFolder(target);
  const command = resolveServer(folder?.uri.fsPath);
  execFile(
    command,
    ['open', target.fsPath],
    { cwd: folder?.uri.fsPath, shell: process.platform === 'win32' },
    (err, _out, stderr) => {
      if (err && isMissingCli(err, stderr)) void reportMissingCli(command);
      else if (err)
        vscode.window.showErrorMessage(`Initfinity could not open the flow: ${(stderr || err.message).trim()}`);
    },
  );
}

async function showReferences(uri: string, line: number, character: number): Promise<void> {
  const target = vscode.Uri.parse(uri);
  await vscode.commands.executeCommand('editor.action.findReferences', target, new vscode.Position(line, character));
}

const nonce = (): string => randomBytes(16).toString('base64');

/** The message the graph page posts when a node is clicked: the line to reveal, or nothing usable. */
export function revealLine(msg: unknown): number | undefined {
  const line = Number((msg as { line?: unknown } | null | undefined)?.line);
  return Number.isInteger(line) && line >= 0 ? line : undefined;
}

/** One graph view per flow file; it redraws when the file changes. */
const graphViews = new Map<string, { panel: vscode.WebviewPanel; draw: () => Promise<void> }>();

async function showGraph(context: vscode.ExtensionContext, uriString?: string): Promise<void> {
  const active = vscode.window.activeTextEditor?.document;
  const chosen = uriString || (active?.languageId === 'fdl' ? active.uri.toString() : undefined);
  if (!chosen) {
    vscode.window.showInformationMessage('Open an FDL flow first, then run "Initfinity: Show Graph".');
    return;
  }
  const target = vscode.Uri.parse(chosen);
  const key = target.toString();
  const existing = graphViews.get(key);
  if (existing) {
    existing.panel.reveal(vscode.ViewColumn.Beside, true);
    return existing.draw();
  }
  const panel = vscode.window.createWebviewPanel(
    'initfinity.graph',
    `Graph: ${path.basename(target.path)}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const draw = async (): Promise<void> => {
    let graph: Graph | null = null;
    try {
      graph = client
        ? await client.sendRequest<Graph | null>('initfinity/graph', { textDocument: { uri: key } })
        : null;
    } catch {
      graph = null;
    }
    panel.webview.html = graphHtml(graph, nonce());
  };
  const subs = [
    panel.webview.onDidReceiveMessage(async (msg: unknown) => {
      const line = revealLine(msg);
      if (line === undefined) return;
      const doc = await vscode.workspace.openTextDocument(target);
      const editor = await vscode.window.showTextDocument(doc, {
        viewColumn: vscode.ViewColumn.One,
        preserveFocus: false,
      });
      const pos = new vscode.Position(Math.min(line, doc.lineCount - 1), 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== key) return;
      clearTimeout(timer);
      timer = setTimeout(() => void draw(), 250);
    }),
  ];
  panel.onDidDispose(() => {
    clearTimeout(timer);
    for (const s of subs) s.dispose();
    graphViews.delete(key);
  });
  graphViews.set(key, { panel, draw });
  context.subscriptions.push(panel);
  await draw();
}

/** What `initfinity convert --json` prints: the FDL text, or an error message. */
export function flobResult(stdout: string): { text: string; error?: string } {
  const out: unknown = JSON.parse(stdout);
  const o = out as { ok?: boolean; data?: { text?: string }; error?: { message?: string } } | null;
  if (o?.ok) return { text: o.data?.text ?? '' };
  return { text: '', error: o?.error?.message };
}

/** Opens `.flob` files read-only, as FDL text produced by `initfinity convert`. */
class FlobEditorProvider implements vscode.CustomReadonlyEditorProvider {
  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): Promise<void> {
    panel.webview.options = { enableScripts: false };
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const command = resolveServer(folder?.uri.fsPath);
    return new Promise((resolve) => {
      execFile(
        command,
        ['convert', document.uri.fsPath, '--to', 'fdl', '--json'],
        { cwd: folder?.uri.fsPath, shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 },
        (err, stdout, stderr) => {
          let text = '';
          let error: string | undefined;
          try {
            ({ text, error } = flobResult(stdout));
          } catch {
            error = isMissingCli(err, stderr)
              ? missingCliText(command)
              : (stderr || err?.message || 'Could not run initfinity').trim();
          }
          panel.webview.html = flobHtml(text, error, nonce());
          resolve();
        },
      );
    });
  }
}

/** Called by VS Code when a flow file is opened. */
export function activate(context: vscode.ExtensionContext): Promise<void> {
  context.subscriptions.push(
    vscode.commands.registerCommand('initfinity.open', openInApp),
    vscode.commands.registerCommand('initfinity.showReferences', showReferences),
    vscode.commands.registerCommand('initfinity.showGraph', (uri?: string) => showGraph(context, uri)),
    vscode.window.registerCustomEditorProvider('initfinity.flob', new FlobEditorProvider(), {
      supportsMultipleEditorsPerDocument: true,
    }),
  );
  context.subscriptions.push(vscode.commands.registerCommand('initfinity.restartServer', () => restart(context)));

  // The server reads `initfinity.json` (extra catalogs, rule levels) when it starts, so restart it after a change.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void restart(context), 300);
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/initfinity.json');
  context.subscriptions.push(
    watcher,
    watcher.onDidChange(later),
    watcher.onDidCreate(later),
    watcher.onDidDelete(later),
    vscode.workspace.onDidChangeConfiguration(
      (e) => (e.affectsConfiguration('initfinity.path') || e.affectsConfiguration('initfinity.codeLens')) && later(),
    ),
    { dispose: () => clearTimeout(timer) },
  );
  return start(context);
}

/** Called by VS Code when the extension shuts down. */
export async function deactivate(): Promise<void> {
  if (client) await client.stop();
}
