# How ReptClip works under the hood

## Context

Clicking **Context** runs the following, in order:

1. If no folder is open, the panel reports `Open a folder first.` and stops.
2. The current panel state (attach/exclude patterns, checkboxes, output file) is persisted for this project before anything runs.
3. The project's non-ignored file list is built by walking the directory tree from the git repository root (not just the opened folder) downward:
   - The real (symlink-resolved) path of the workspace is used as the walk root, so a junction or symlinked parent still finds the repository above it.
   - `core.ignorecase` is read from the repository's git config (`[core] ignorecase`, parsed the way git's own bool parser reads `true/false/yes/no/on/off/1/0`); if it isn't set, the tool probes the filesystem itself (case-flipping the folder name and checking if it resolves to the same inode) to decide case sensitivity.
   - Rules are layered the way git does: `$GIT_COMMON_DIR/info/exclude` first (scoped to the repository root), then every `.gitignore` and `.reptclipignore` from the repository root down to each directory, with deeper files taking precedence and negation (`!pattern`) honored per directory.
   - `.git` directories are always skipped, symlinks are never followed during the walk, and `.gitignore`/`.reptclipignore` files that are themselves symlinks are ignored (matching git's own behavior).
   - The resulting file list is sorted and cached for reuse within the same run.
4. The **attach** and **exclude** boxes are tokenized (whitespace-separated, with `'...'`/`"..."` allowing embedded spaces) and matched against the file list with micromatch:
   - A file "belongs" to the _last_ attach pattern that matches it, so more specific/later patterns push their files later in the output.
   - Exclude patterns are applied second, narrowing the attach result.
   - If "Files" isn't checked, no files are attached at all.
5. If "Project structure" and the `reptclip.showLineCounts` setting are both on, every non-ignored file's raw line count (including blank lines) is computed, up to 32 files read concurrently; a file that can't be counted (binary, over 1 MB, not valid UTF-8, or that errors while being read) is simply listed with no count rather than a 0.
6. Every attached file is read through the same safety chokepoint used everywhere in the extension:
   - The file is re-checked against the same ignore rules (the "embedding guard"), so nothing `.gitignore`/`.reptclipignore` excludes can ever be embedded, regardless of what the attach pattern matched.
   - Absolute paths, and paths resolving outside the project root, are rejected.
   - A symlink inside the project pointing outside it (or to an ignored file, or into `.git`) is rejected based on where it actually resolves, not its lexical name.
   - Files over 1 MB are skipped with a placeholder (`[File skipped: exceeds 1 MB (...)]`).
   - Files containing a NUL byte anywhere in their content are treated as binary and skipped.
   - Files that don't decode as strict UTF-8 are skipped (rather than being silently mangled into replacement characters).
   - Up to 32 files are read concurrently.
7. The Markdown is assembled in a fixed order: `# Project structure` (optional, with per-file line counts and an explanatory line if enabled) → `## AI instructions` (optional, a fixed block describing the Search/Replace diff format) → `# Files` (optional, one fenced section per attached file, each fence made one backtick longer than the longest backtick run already inside the file so it can never be closed early) → `# Prompt` (optional trailing heading).
8. A rough token count is estimated (`characters / 4`) for the status line.
9. If "Copy to clipboard" is checked, the Markdown is copied to the clipboard.
10. If an output file path is set, parent directories are created as needed and the Markdown is written there (relative paths resolve against the project root).
11. The panel reports the number of attached files, the total files in the structure listing, whether it copied/wrote, and the token count — or an error message if any step above failed.

## Execute (block-type gate)

The clipboard must hold exactly one block. Its first line is `block-type: read` or `block-type: write`; everything after it is routed to the matching pipeline below. A paste with a second block header outside a SEARCH/REPLACE span is refused before either pipeline runs, and a paste copied together with its ``` fence gets a message saying the fence must be removed.

## More Context (block-type: read)

Clicking **Execute** with a `block-type: read` clipboard expects `cat`/`grep`/`read-lines` commands (one per line), generated earlier from a code block in chat. It runs as follows:

1. If no folder is open, or the clipboard is empty/whitespace-only, the panel reports an error and stops.
2. The clipboard text is parsed into commands:
   - Lines are trimmed; blank lines and exact duplicate lines are dropped (order otherwise preserved).
   - `cat <path>` must have exactly one argument (quoted if it contains spaces).
   - `read-lines <path> <start_line> [end_line]` requires 1-indexed positive integers, with `end_line >= start_line` when given.
   - `grep <flags> <pattern> [paths...]` is parsed into a request: supported short/long flags map onto `-i/-n/-N/-c/-l/-w/-F/-v/-U/-g/-m/-e` (and the long-form equivalents); `-r/-R/-E/--color/--no-color` are accepted as harmless no-ops; context flags (`-C/-A/-B`/`--context`/etc.), `--no-ignore`, and `-q`/`--quiet` are explicitly refused with a reason.
   - A grep pattern that isn't a fixed string (`-F`) is scanned for a catastrophic-backtracking shape (an unbounded repetition whose entire body is itself a single unbounded-repeating atom, e.g. `(a+)+`); such a pattern is refused up front with a message suggesting simplification or `-F`.
   - Any malformed line is collected with its line number; if there is at least one, the whole clipboard is rejected before anything runs, listing every problem line at once.
   - If no commands remain, the panel reports `No cat/grep commands found in the clipboard.`
3. Every parsed command is validated as a whole batch before anything is read or searched (all-or-nothing):
   - `cat`/`read-lines` targets must pass the same embedding guard as Context (ignored/out-of-root/symlink-escape checks) and must resolve to a real file.
   - `read-lines` additionally checks that `start_line` doesn't exceed the file's total line count.
   - `grep` targets must pass the guard and resolve to a file or directory (an omitted path, or `.`, means the project root).
   - Any failures are collected and reported together, and nothing is executed if even one command fails validation.
4. Validated commands are then executed strictly in order:
   - `cat` and `read-lines` are read through the identical safe-read pipeline as Context (1 MB size cap, binary/NUL sniff, strict UTF-8 decode), with `read-lines` additionally slicing out the requested 1-indexed, inclusive line range (clamping `end_line` to the file's last line, or defaulting to it if omitted). Each becomes one fenced section headed by the file path (`cat`) or the literal command line (`read-lines`), with content embedded verbatim (no trailing-whitespace trimming).
   - `grep` runs an in-process search (via `grepts`, not a subprocess):
     - The pattern is compiled once; directories in the search path are expanded into their concrete non-ignored files (computed once per More Context run and reused across multiple `grep` commands), while an explicitly named file bypasses that directory filter.
     - Target files are packed into batches sized near 4 MB combined (a single file larger than that still gets its own batch).
     - Each batch is searched inside a V8 sandbox (`vm.runInNewContext`) with a wall-clock timeout, so a runaway pattern can be forcibly stopped instead of freezing the editor. The overall search has a 15-second budget shared across all its batches.
     - If the deadline is hit — either before a batch starts or because a batch itself timed out — the user is asked "Searching is taking longer than expected (…). Continue anyway?"; confirming doubles the remaining budget and resumes exactly where it stopped (no batch is re-run), while declining fails the search with an explicit timeout message.
     - Progress (0–100%) is reported back to the panel after each batch completes.
     - Every match is re-checked against the embedding guard (so grep can never surface an ignored file's contents), re-checked for valid UTF-8 text (streamed, not loaded whole), and dropped if its matched line contains a NUL byte.
     - Match/file counts are accumulated according to the active mode (`-c` count, `-l`/`files-without-match`, or raw match count).
   - Unlike Context, only the listed files and search output are included — no `# Project structure`, `## AI instructions`, or `# Prompt` sections — so the result pastes cleanly onto context the chatbot already has.
5. The resulting Markdown is copied to the clipboard and/or written to the output file exactly as in Context, and the panel reports the attached-file count, number of searches run, total search results, and estimated token count.

## Apply Diffs (block-type: write)

Clicking **Execute** with a `block-type: write` clipboard expects one or more Search/Replace blocks (or move/delete lines). It runs as follows:

1. If no folder is open, the panel reports an error and stops.
2. The clipboard is read immediately, before anything is queued, so the apply acts on whatever was on the clipboard at the moment of the click — not on anything a later dialog might change.
3. The whole operation is then queued behind a per-project lock (keyed to the repository root, found by walking up from the workspace folder to the nearest `.git`), so two clicks, or an apply racing an undo/redo, can never interleave and silently drop one of the edits. Everything from this point runs inside that lock:
   1. If the clipboard text is empty, the apply is aborted with an error.
   2. A stable fingerprint is computed from the _parsed_ diff (not the raw text, so whitespace/fence differences don't matter).
   3. If this fingerprint matches the last diff successfully applied to this project (remembered persistently, so it survives a restart), the user is warned: "This is the same diff as the last one applied to this project. Applying it again may duplicate changes. Re-apply anyway?" Declining stops here with nothing changed and nothing reported as an error.
   4. Every open file-scheme document in the editor is snapshotted: dirty buffers are captured as the authoritative content (overriding the stale on-disk copy), and every open document's version number is recorded so a later step can detect if anything changed underneath the apply.
   5. The diff is parsed into blocks: a file path must appear on its own line directly before `<<<<<<< SEARCH`; `path -> path` is a move; `path delete` is a delete; code fences around the whole dump are ignored; consecutive blocks with no new path reuse the last file; an unclosed block or a block with no preceding path is a parse error.
   6. Any `REPLACE` body that contains a trimmed `=======` line (usually meaning a `SEARCH` separator was accidentally swallowed) triggers a confirmation: "The REPLACE block for … contains a `=======` line. That usually means a SEARCH separator was swallowed and more code will change than intended. Apply anyway?" Declining cancels the whole apply.
   7. Every target path (and move destination) is resolved safely — rejecting absolute escapes, following real symlinks/junctions step by step to confirm the final target stays inside the workspace, and rejecting dangling symlinks — and is required to be either absent (new file) or a plain regular file with exactly one hard link (editing a multiply-linked file is refused, since it would silently rewrite every other name for that same data). Every target is also re-checked against the embedding guard; any refusals (ignored files, escapes, non-regular files) are collected and reported together, and nothing is applied.
   8. If any touched path is — literally, by its resolved real path, or by hard-link identity — a `.gitignore` or `.reptclipignore` file, the user is warned: "This diff modifies an ignore file (…). Changing it can un-ignore sensitive files, such as `.env`, so they would start being read and written by ReptClip. Apply anyway?" Declining cancels the apply.
   9. The whole batch of operations is simulated in memory, in order, with nothing yet touching disk:
      - A delete requires the file to currently exist.
      - A move requires the source to exist, rejects moving a file onto itself, explicitly refuses a case-only rename on a case-insensitive filesystem (telling the user to rename it in the editor instead), and requires the destination to not already exist.
      - A `SEARCH`/`REPLACE` block with an empty `SEARCH` creates a new file (or appends, if the file is mid-creation in this same diff) and is rejected if the target already exists with content; otherwise the `SEARCH` text is located by trying, in order: an exact match (tried across CRLF/LF variants and with/without a trailing newline), then three progressively more lenient whitespace-tolerant matches (ignoring trailing whitespace, then also leading indentation, then collapsing internal whitespace runs). A match found only via one of the lenient passes is counted as "fuzzy." Multiple candidate matches at any stage abort the whole apply as ambiguous; no match at all aborts it as unmatched. The replacement text's line endings are normalized to match whatever was actually matched.
   10. A checkpoint is captured from the simulated plans — the exact before/after content of every touched file — for undo/redo, before anything is written.
   11. The buffer-version check from step (iv) is asserted again right here, immediately before committing: if anything changed underneath while the diff was being validated, the apply is aborted with "A file changed while the diff was being prepared, so nothing was applied. Copy the block again, then run Execute again."
   12. All changes are committed together as a single VS Code workspace edit (creates, full-content replacements, and deletions). Immediately before that edit is applied, every target is re-validated one final time — re-resolved, re-checked that it doesn't now land inside `.git`, re-checked against the embedding guard, and (for non-deletions) re-checked for the single-hard-link rule — since dialogs and awaits earlier in the process could have let something change; the buffer-version assertion is also checked one last time at this final moment. If VS Code itself refuses to apply the edit, the apply fails outright.
   13. Every created or modified document is then saved to disk (preserving the editor's own undo history), opened as a pinned (non-preview) tab, and the first touched file is revealed/focused.
   14. The diff's fingerprint is saved as the project's "last applied," the resulting checkpoint is pushed onto the undo stack (capped at 10 entries, oldest dropped first), and the redo stack is cleared.
4. Once the lock releases, the panel reports how many files were modified/created/deleted, how many `SEARCH` matches were fuzzy, and updates the Undo/Redo button state — or reports the first error encountered at any step above, with nothing having been written to disk.

## Undo

Clicking **Undo** runs as follows:

1. If no folder is open, the panel reports an error and stops.
2. The whole operation is queued behind the same per-project lock used by Apply Diffs (keyed to the repository root), so it can never interleave with a concurrent apply, redo, or another undo. Everything below runs inside that lock:
   1. The most recent checkpoint is popped off this project's undo stack. If the stack is empty, nothing happens and the panel reports "Nothing to undo."
   2. For every file in that checkpoint, the current on-disk content is compared against the checkpoint's recorded **after** state (the state the file was expected to be in since the apply). This is checked file-by-file: existence mismatches (file deleted or recreated since) and content differences both count as "changed."
   3. If any file changed on disk since the checkpoint, the user is warned: "… changed on disk since this diff was applied. Undo will overwrite those changes. Continue?" Declining puts the checkpoint back on the undo stack unused and aborts with "Undo cancelled: files changed on disk."
   4. Every open file-scheme document in the editor is snapshotted the same way as Apply Diffs: dirty buffers override the stale disk copy, and every open document's version is recorded so a later step can detect concurrent edits.
   5. For each file in the checkpoint, its restore plan is built against the path as it resolves _now_ (re-validated for safety exactly as in Apply Diffs — safe resolution inside the workspace, single-hard-link requirement for any file being written):
      - If the checkpoint's **before** state is undefined, the file is deleted (if it currently exists).
      - Otherwise the file is written with the checkpoint's **before** content.
      - While building these plans, the current content is compared again against what was _expected_ at this point (the checkpoint's **after** state); any further mismatch is collected as a conflict.
   6. If conflicts were found, the user is asked to confirm overwriting them ("… changed since this diff was applied. Undo will overwrite those edits. Continue?"); declining aborts the undo (with the checkpoint already popped — see the failure handling below).
   7. The buffer-version assertion from step (iv) is checked immediately before committing, aborting if anything changed underneath.
   8. All restores are committed as a single VS Code workspace edit — identical commit path to Apply Diffs: one final re-validation of every target (ignore rules, `.git` escape, single-hard-link, buffer-version) immediately before the edit, then the edit is applied, affected documents are saved, and they're opened as pinned tabs with the first one focused.
   9. If anything in this sequence throws after the checkpoint was popped, the checkpoint is pushed back onto the undo stack before the error propagates, so a failed undo doesn't lose the ability to retry it.
   10. On success, the restored checkpoint is pushed onto the redo stack (also capped at 10 entries).
3. Once the lock releases, the panel reports how many files were modified/created/deleted by the undo and updates the Undo/Redo button state — or reports the error, with the undo stack left as if the undo had never been attempted.

## Redo

Clicking **Redo** is the mirror image of Undo, running under the same per-project lock:

1. If no folder is open, the panel reports an error and stops.
2. Inside the lock:
   1. The most recent checkpoint is popped off this project's redo stack. If empty, nothing happens and the panel reports "Nothing to redo."
   2. For every file in that checkpoint, the current on-disk content is compared against the checkpoint's recorded **before** state (the state the file was in prior to the original apply/undo being reversed here) — existence and content mismatches both count as "changed."
   3. If any file changed on disk since that point, the user is warned: "… changed on disk since this diff was applied. Redo will overwrite those changes. Continue?" Declining puts the checkpoint back on the redo stack and aborts with "Redo cancelled: files changed on disk."
   4. Open editor buffers are snapshotted the same way as Undo/Apply Diffs (dirty buffers win over disk; document versions recorded).
   5. For each file, a restore plan is built against the path as it resolves now (same safety re-validation as Undo/Apply Diffs):
      - If the checkpoint's **after** state is undefined, the file is deleted (if present).
      - Otherwise the file is written with the checkpoint's **after** content.
      - Current content is compared again against the expected **before** state; mismatches are collected as conflicts.
   6. Conflicts, if any, require explicit confirmation ("… changed since this diff was applied. Redo will overwrite those edits. Continue?"); declining aborts.
   7. The buffer-version assertion is checked immediately before committing.
   8. All restores are committed as a single workspace edit via the identical commit path as Apply Diffs/Undo (final re-validation of every target, apply the edit, save affected documents, open them as pinned tabs, focus the first one).
   9. If anything throws after the checkpoint was popped, it is pushed back onto the redo stack before the error propagates.
   10. On success, the restored checkpoint is pushed back onto the undo stack (capped at 10 entries).
3. Once the lock releases, the panel reports how many files were modified/created/deleted by the redo and updates the Undo/Redo button state — or reports the error, with the redo stack left as if the redo had never been attempted.
