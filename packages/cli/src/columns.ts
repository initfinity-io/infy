// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC

/** One line per command, with the summaries lined up past the longest name. Its own file, so `--help` loads nothing else. */
export function columns(commands: ReadonlyArray<{ path: readonly string[]; summary: string }>): string[] {
  const width = Math.max(0, ...commands.map((c) => c.path.join(' ').length)) + 2;
  return commands.map((c) => `  ${c.path.join(' ').padEnd(width)}${c.summary}`);
}
