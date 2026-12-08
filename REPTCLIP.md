# About this project (ReptClip)

ReptClip is a Visual Studio Code extension that helps users share project context with chatbots and apply chatbot-generated changes to their workspace. It generates clean Markdown context from project files and supports executing structured read and write commands directly from the clipboard.

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code. When the user clicks the "Initial Context" button, ReptClip copies the initial context to the clipboard. By default, it contains:

1. **AI instructions**: Rules the chatbot must follow.
2. **Project info**: A list of the relative paths to all unignored files, along with a raw line count.

Then, the user pastes this initial context into their chatbot, types the prompt, and hits Send. The chatbot will output a single code block of commands and ask the user to copy that code block and click the "Execute Block" button. The chatbot knows it should do this because the AI instructions section (defined in `ai-instructions.md`) explicitly asks it to.

Then, the user can copy the code block and click **Execute Block**. There are two kinds of commands:

1. **Read commands (`cat`, `outline`, `grep`, `read-lines`)**: Read files fully or partially and perform searches.
2. **Write commands (a path followed by `SEARCH`/`REPLACE` markers, `to`, `clear`, or `delete`)**: Edit, create, delete, move, or rename files.

There is no header: ReptClip detects the kind from the commands themselves. A code block must contain only read commands or only write commands, and one that mixes them is rejected.

Clicking Execute will run whatever those commands were meant to do and write the output back to the clipboard. The user can paste it back into the chatbot to continue to the next task.

## Important note

This is the source code for ReptClip, and I'm using ReptClip to develop ReptClip itself. Therefore, you should follow the AI instructions provided by ReptClip rather than those in this project, as the latter may not reflect the latest version.

## Rules you should follow while working on this project

### Files excluded using `.gitignore` or `.reptclipignore` are completely hidden from the chatbot

The chatbot should NOT be able to:

- Read ignored files.
- Write to, create, delete, move, or rename ignored files.
- Rename or move an un-ignored file when the resulting path would itself be ignored.
- Learn which ignored files exist from ReptClip (the user may mention that they exist, but the chatbot must never learn it from ReptClip). It may know that some ignored files may exist, but never which ones.

### Embedding guard rule

Every file whose contents are embedded into generated context — including this `REPTCLIP.md` — must first pass through the embedding guard (`createEmbeddingGuard` in `src/core/gitignoreScanner/guard.ts`). No read path may skip it, and no new feature may embed a file by reading it directly. If a file is rejected by the guard (because `.gitignore` or `.reptclipignore` excludes it, because it resolves outside the project, or because it lives in `.git` or `.reptclip`), its contents must not appear in the output; at most a placeholder note may be emitted.
