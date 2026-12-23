## ReptClip

This is the source code for ReptClip, and I'm using ReptClip to develop ReptClip itself. Therefore, you should follow the AI instructions attached to your context rather than the one present in the project, as the version of the extension I am using may be older.

## Safety Invariants

- **Ignore isolation:** No read, write, create, delete, move, rename, or existence disclosure for paths ignored by `.gitignore`/`.reptclipignore` (including renames into ignored paths).
- **Embedding guard:** Route all embedded file reads (including `REPTCLIP.md`) through `createEmbeddingGuard` (`src/core/gitignoreScanner/guard.ts`); emit at most a placeholder on rejection.
- **Path & link guards:** Enforce `resolveFile` (`src/core/writeBlock/paths.ts`), `stripAdsSuffix` (Windows only), and `assertWritableTarget` (hard-link protection on rewrites/undo/redo).
- **Write gates:** Keep `validateGitignoreEdits` (+ `aliasesProtectionFile`), fail-closed `confirmDestructive` with post-dialog state re-checks in `applyWriteBlocks`, and `validateSuspiciousReplacements`.
- **MCP boundaries:** Keep structured `toReadCommand`/`checkArguments` (`src/core/mcp/tools.ts`) and `isAutoRunPath` (`src/core/mcp/sensitivePaths.ts`).
- **Secret scanning:** Keep `scanSections` (`src/core/secrets/scan.ts`) fail-open without leaking matched values or sensitive headings.

Verify that all edits preserve these invariants before finishing.

### No CHANGELOG updates

CHANGELOG.md is automatically generated.

### No README updates

README.md is automatically generated from the docs contained in `docs/`. Update the docs instead.

### ReptClip Paste Assist browser extension

This browser extension watches the clipboard. Whenever the clipboard content starts with the `TIP` defined in [clipboard.ts](./src/panel/clipboard.ts), it removes that tip, automatically pastes it into the chat box, and clears the clipboard.

Two benefits:

1. A user not using the browser extension sees the tip, while a user using the browser extension doesn't.
2. When the user copies or cuts the current message, the browser extension doesn't fill it back into the chat box, since it doesn't start with the tip.

There is another option called "Auto-send", which automatically sends the message as well when enabled. But it doesn't send if the final message (after removing the `TIP`) starts with "# Initial context\n\n" even with that option enabled.

Whatever changes you make, make sure it doesn't stop this browser extension from working properly (so, don't edit the TIP, and the "# Initial context\n\n" string.)
