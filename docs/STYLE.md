# Writing style

This applies to everything people read: READMEs, documentation, package descriptions, command help and error text, code comments, and commit and pull request text.

- **U.S. spelling.** color, center, neighbor, canceled, initialize, behavior, license (the noun too).
- **The Oxford comma.** In a list of three or more, put a comma before the "and" or "or": "run, test, and ship".
- **Say what it does.** Replace an adjective with a fact someone can check. "No account, no telemetry" is a claim; "powerful" is not.
- **Retired words.** Do not use *ultimate*, *powerful*, *high-performance*, or *massive* in READMEs, package descriptions, or site copy. `scripts/guards/retired-words.test.mjs` checks the places that ship.
- **The name.** Write "Initfinity" with a capital I, as one word, and follow [TRADEMARK.md](../TRADEMARK.md).

Claims about privacy need care. The command line sends no telemetry and needs no account, but hosted features (sign-in, hosted commands, AI features in the app) do send data. Keep that carve-out next to the claim.
