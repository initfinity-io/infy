// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
// Empties a package's build output. `tsc` never deletes, so without this the output of a removed source file
// stays in `dist` and gets packed. Run from the package folder, before the compiler:
//   node ../../scripts/release/clean.mjs
import { rmSync } from 'node:fs';
import path from 'node:path';

rmSync(path.resolve('dist'), { recursive: true, force: true });
