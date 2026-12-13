# Developing the extension

```sh
pnpm --filter initfinity-vscode build      # bundles the extension and its client into dist/extension.js
pnpm --filter initfinity-vscode package    # writes initfinity.vsix
pnpm --filter initfinity-vscode test:e2e   # starts a real VS Code against the built CLI (needs a display; xvfb-run on CI)
```

Set `VSCODE_PATH` to the VS Code executable (the Electron binary, not the `code` launcher script) to skip the download.

