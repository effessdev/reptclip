## Note

This is the source code for ReptClip, and I'm using ReptClip to develop ReptClip itself. Therefore, you should follow the AI instructions attached to your context rather than the one present in the project, as the version of the extension I am using may be older.

## Rules you should follow while working on this project

### Files excluded using `.gitignore` or `.reptclipignore` are completely hidden from the chatbot

The chatbot should NOT be able to:

- Read ignored files.
- Write to, create, delete, move, or rename ignored files.
- Rename or move an un-ignored file when the resulting path would itself be ignored.
- Learn which ignored files exist from ReptClip (the user may mention that they exist, but the chatbot must never learn it from ReptClip). It may know that some ignored files may exist, but never which ones.

### Embedding guard rule

Every file whose contents are embedded into generated context — including this `REPTCLIP.md` — must first pass through the embedding guard (`createEmbeddingGuard` in `src/core/gitignoreScanner/guard.ts`). No read path may skip it, and no new feature may embed a file by reading it directly. If a file is rejected by the guard (because `.gitignore` or `.reptclipignore` excludes it, because it resolves outside the project, or because it lives in `.git` or `.reptclip`), its contents must not appear in the output; at most a placeholder note may be emitted.

### No CHANGELOG updates

CHANGELOG.md is automatically generated.

### ReptClip Paste Assist browser extension

This extension watches the clipboard. Whenever the clipboard content starts with the `TIP` defined in [clipboard.ts](./src/panel/clipboard.ts), it removes that tip, automatically pastes it into the chat box, and clears the clipboard.

Two benefits:

1. A user not using the browser extension sees the tip, while a user using the browser extension doesn't.
2. When the user copies or cuts the current message, the browser extension doesn't fill it back into the chat box, since it doesn't start with the tip.

There is another option called "Auto-send", which automatically sends the message as well when enabled. But it doesn't send if the final message (after removing the `TIP`) starts with "# Initial context\n\n" even with that option enabled.
