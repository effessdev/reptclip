# Safe writes

<a id="write-validation"></a>

## Validation and matching

- **The watcher processes a copied block once.** It reads the full clipboard contents, including the `block-type` header, after detecting a new clipboard value. Contents already present when you click **Start** are ignored.
- **A command that can't be applied is skipped, not fatal.** By default (`reptclip.collectFailedCommands`), a command that fails on its own content (a SEARCH with no match, a delete, move or clear on a missing or conflicting file, an edit after a delete) is skipped and reported back, while the other commands are applied. Safety refusals are never skipped: a path excluded by `.gitignore` or outside the project, or a confirmation you decline, still cancels the entire Write Block. If every command fails, nothing is applied and you get an error message stating the reason. Set `reptclip.collectFailedCommands` to `false` to get the old all-or-nothing behavior, where any failing command cancels the whole block.
- **SEARCH blocks support fuzzy matching.** They try an exact match first and only then fall back to tolerant matching: line-ending differences (CRLF/LF), trailing whitespace, shifted indentation, and tabs-vs-spaces. A unique match is still required at every level. The number of fuzzy SEARCH blocks (did not match the file byte-for-byte) will be displayed.
- **A `=======` line in the REPLACE half asks for confirmation.** It usually means the parser read the second separator as the boundary and the intended SEARCH tail was folded into the replacement, so the Write Block would change more than intended. Split the block instead, or confirm to apply anyway.
- **The last applied Write Block won't be silently re-applied.** When a copied write block has the same parsed SEARCH/REPLACE content as the last applied Write Block, ReptClip asks before re-applying. That hash is stored per project in `.reptclip/last-applied.json` (only the most recent one is remembered), so the check still holds after restarting VS Code; with `reptclip.storeProjectState` turned off, it is remembered only until VS Code reloads. When it matches, a confirmation dialog asks before re-applying, which you can accept to bypass the guard.

<a id="write-paths"></a>

## Paths that are refused

- **An Write Block can only write files that aren't gitignored.** This is enforced by the exact same guard that governs reading, so whatever is off-limits for context (including `.gitignore` and `$GIT_DIR/info/exclude`) is off-limits for Write Blocks too, including through a symlink or junction. This has no override: if a path is ignored, writing it is refused outright.
- **`.git` is always refused.** At any depth, regardless of `.gitignore` content. Git executes content from there (hooks, aliases, `core.fsmonitor`), so an Write Block must never be able to write to it. The `.reptclip` state folder is refused the same way (also through a symlink or junction), so a chatbot cannot tamper with the saved panel state or the "already applied" hash.
- **A Windows NTFS alternate-data-stream alias can't bypass a `.gitignore` rule.** `.env::$DATA` refers to the same file as `.env`, so an Write Block targeting that alias is checked against `.gitignore` as if it were the plain path.
- **An Write Block path must stay inside the workspace, even through symlinks and junctions.** Paths are resolved with `fs.realpath` before anything is written, including dangling links, and resolved again immediately before the edit, so a directory swapped for a link while a dialog is open cannot carry the write outside.
- **Hard links are no shortcut.** They are not followed as paths (they are one file under two names); instead, an Write Block refuses to edit any existing file that has another hard-link name, because the write would silently change every one of them — so a link to `.git/config` or an ignored `.env` cannot be rewritten through an innocent-looking path.
