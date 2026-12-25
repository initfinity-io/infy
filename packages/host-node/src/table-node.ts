// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright (c) 2026 Magos Holdings, LLC
import { existsSync, statSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeError } from '@initfinity/node-api';
import type { SqlCell, TableDriver } from './table-types.js';

/** How long a call waits for another program to release the file. */
const BUSY_MS = 5000;

/** Tables in SQLite files on this machine, through the SQLite built into Node. */
export function nodeTables({ busyMs = BUSY_MS }: { busyMs?: number } = {}): TableDriver {
  return {
    async transaction(file, o, fn) {
      if (file.trim() === '') throw new NodeError('no-file', 'The node needs a file.');
      // An absolute path is never read as a `file:` address or as `:memory:`.
      const path = resolve(file);
      const missing = !existsSync(path);
      if (missing && !o.create) throw new NodeError('no-file', `There is no file ${file}.`);
      if (!missing && !statSync(path).isFile()) throw new NodeError('no-file', `${file} is not a file.`);
      // Loaded on first use, so a flow with no table never starts SQLite.
      const { DatabaseSync } = await import('node:sqlite');
      let done = false;
      const db = new DatabaseSync(path, { readOnly: o.mode === 'read' });
      try {
        db.exec(`PRAGMA busy_timeout = ${Math.trunc(busyMs)}; PRAGMA trusted_schema = OFF`);
        const statements = new Map<string, ReturnType<typeof db.prepare>>();
        db.exec(o.mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN');
        const out = fn({
          all(sql, params = []) {
            let s = statements.get(sql);
            if (!s) {
              s = db.prepare(sql);
              s.setReadBigInts(true);
              statements.set(sql, s);
            }
            return s.all(...params).map((row) => Object.values(row as object) as SqlCell[]);
          },
        });
        db.exec('COMMIT');
        done = true;
        return out;
      } finally {
        // Closing ends an open transaction without saving it.
        db.close();
        if (missing && !done && existsSync(path) && statSync(path).size === 0) unlinkSync(path);
      }
    },
  };
}
