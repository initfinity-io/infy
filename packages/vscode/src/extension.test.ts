// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import assert from 'node:assert';
import { test, vi } from 'vitest';

vi.mock('vscode', () => ({ workspace: { getConfiguration: () => ({ get: () => '/opt/initfinity' }) } }));
vi.mock('vscode-languageclient/node', () => ({ LanguageClient: class {} }));

const { flobResult, resolveServer, revealLine } = await import('./extension');

test('server resolution prefers the setting', () => {
  assert.strictEqual(resolveServer('/nowhere'), '/opt/initfinity');
});

test('the graph page can only ask for a line number', () => {
  assert.strictEqual(revealLine({ line: 3 }), 3);
  assert.strictEqual(revealLine({ line: '4' }), 4);
  for (const bad of [null, undefined, 'x', {}, { line: -1 }, { line: 1.5 }, { line: 'a' }]) {
    assert.strictEqual(revealLine(bad), undefined);
  }
});

test('reads the converted text, or the error, from the CLI output', () => {
  assert.deepStrictEqual(flobResult('{"ok":true,"data":{"text":"flow"}}'), { text: 'flow' });
  assert.deepStrictEqual(flobResult('{"ok":false,"error":{"message":"bad"}}'), { text: '', error: 'bad' });
  assert.throws(() => flobResult('not json'));
});
