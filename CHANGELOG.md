<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

## Unreleased

- Clearer Execute errors: an empty block says it has no commands or no changes, a pasted code fence is explained, and a paste containing two blocks is refused instead of running only the first.
- The block header tolerates a byte-order mark and a header on the last line without a trailing newline.
- Fixed the stale "Run Apply Diffs again" message to name the Execute button.

## v2.3.0

- "More Context" and "Apply Diffs" are now a single "Execute" action. The block on the clipboard starts with `block-type: read` or `block-type: write`, and a paste cannot mix both operations.
- When Execute fails, the error text is copied to the clipboard so it can be pasted back to the chatbot.

## v2.2.0

- Fixed a Markdown escaping issue where file contents could break out of their fenced block (by [ManSio](https://github.com/ManSio))
- Fixed silent corruption of non-UTF-8 file content (by [ManSio](https://github.com/ManSio))
- Added ReDoS protection in `grep` (by [ManSio](https://github.com/ManSio))
- Fixed a race condition where overlapping Apply/Undo/Redo operations on the same project could lose edits or corrupt the history stack (by [ManSio](https://github.com/ManSio))
- Sped up "Context" generation for large projects via parallel file reads (by [ManSio](https://github.com/ManSio))
- Add timeout, progress, and resumability for `grep` searches
- Restored `grep` directory filters after batching: `--hidden`, `-g/--glob` and `--max-depth` were accepted but ignored, so a plain search also read dotfiles such as `.env` (by [ManSio](https://github.com/ManSio))
- Added support for `.reptclipignore` files (by [ManSio](https://github.com/ManSio))
- Added an opt-in `reptclip.overrideGitignore` setting that lets `.reptclipignore` negations reclaim git-ignored files for reading, with reads-only enforcement (by [ManSio](https://github.com/ManSio))
- Fixed workspace folders being incorrectly excluded when re-included by a nested `.gitignore` (by [ManSio](https://github.com/ManSio))
- Added VS Code settings to override AI instructions and configure `grep` search batch size and timeout
- Updated status token counts to use uppercase `K` and to scale into millions with `M`.

## v2.1.0

- Create "Other settings section". Add "Show labels" checkbox in "Other settings" (persisted globally, not project-wise). Move "Copy to clipboard" to "Other settings".
- Show estimated context token count in status after "Context" or "More Context" (cheap, chars/4).
- Add icon for ReptClip panel.
- Add sidebar support.

## v2.0.4 (2026-11-21)

No changelog entries recorded for this version and earlier versions.
