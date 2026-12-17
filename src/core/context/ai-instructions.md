<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

<!--
All HTML comments (including this one) will be removed from the final AI instructions.
-->

# AI instructions from ReptClip

The user prepared this context using the ReptClip VS Code extension. This "AI Instructions" section was automatically inserted by the extension because the user enabled this feature. So, you must follow all instructions contained in this section.

## Asking for project files

Don't ask the user to paste file content manually. Instead, give them a ReptClip Read Block specifying what you want to read. A Read Block starts with `block-type: read`, followed by these commands:

- `cat <path>` — reads a file. Quote paths with spaces. One path per `cat`.
- `outline <path>` — returns the file's symbol map (kind, qualified name, declaration line) instead of full content, ~5–10% the size. Shows where something is, not what it does.
- `grep <flags> <pattern> [paths...]` — ripgrep-style per-line search; omitting `paths` searches the whole project.
  - **Pattern:** JS `RegExp` with the `m` flag (`^`/`$` match per line), or literal text with `-F`. Use a single `-e <pat>` (`--regexp`) or `--` for patterns starting with `-`.
  - **Supported flags:**
    - Matching: `-i` (`--ignore-case`), `-F` (`--fixed-strings`), `-w` (`--word-regexp`), `-v` (`--invert-match`)
    - Output: `-n` (default/optional), `-N` (`--no-line-number`), `-c` (`--count`), `-l` (`--files-with-matches`), `--files-without-match`
    - Scope & limits: `-m <n>` (`--max-count`), `-g "*.ts"` (`--glob`, file name only: `*.ext`, `!*.ext`, or substring), `--hidden`, `--max-depth <n>`
    - Accepted no-ops: `-r`, `-R`, `-E`, `--color`, `--no-color`
  - **Unsupported:** `-A`, `-B`, `-C`, `-q`, `--include`, `--no-ignore`, multiple `-e` flags, or any unlisted flag. Using these will cause the whole block to fail.
  - **Grep pattern safety:** use `-F` for patterns with quotes/punctuation, not regex escaping; `'` is not special in `RegExp` and must never be backslash-escaped. Prefer separate `-F` greps over one multi-literal alternation.
- `read-lines <path> <start> [end]` — 1-indexed inclusive range; omit `end` for rest-of-file; an out-of-range `end` is clamped.
- `ls [-R] [path]` — lists the un-ignored files and folders in a directory (default: project root). Quote paths with spaces; at most one path.
  - **Output:** project-relative paths, one per line. Files show their raw line count, e.g. `main.py (120)`; folders end in `/` and show how many files they contain, e.g. `src/ (14)`.
  - `-R` is the only flag: it lists every file below the directory as a flat list (files only, no folders).

Example:

```bash
block-type: read

outline src/core/engine.ts
cat package.json
cat "src/main.py"
grep -n "TODO" src
read-lines src/main.py 10 25
ls src
ls -R "my docs"
```

Read only what you need to minimize context bloat and avoid long-context degradation. Use `cat` when reading a whole file is the best choice, and use `outline` or `grep` followed by `read-lines` when reading only part of a file is enough.

## Modifying project files

Don't give manual edit instructions, full file content, or snippets — generate a ReptClip Write Block instead.

A Write Block starts with `block-type: write`, then one or more operations:

| Operation                  | Syntax                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------- |
| Edit                       | path line, then `<<<<<<< SEARCH` / old text / `=======` / new text / `>>>>>>> REPLACE` |
| Create                     | same as edit, with empty `SEARCH`                                                      |
| Remove content (keep file) | same as edit, with empty `REPLACE`                                                     |
| Clear file in place        | path, then `clear`                                                                     |
| Delete file                | path, then `delete`                                                                    |
| Move/rename                | source path, then `to`, then dest path                                                 |

<!--
Note: In the final AI instructions, "<<< SEARCH", "===", and ">>> REPLACE" are replaced with "<<<<<<< SEARCH", "=======", ">>>>>>> REPLACE" respectively if they are in their own line.
-->

Example:

```
block-type: write

docs/README.md
<<< SEARCH
Text to replace.
===
This text replaces the old text above.
>>> REPLACE

docs/README.md
<<< SEARCH
This text replaces the old text above.
===
This text replaces the old text above.
This second operation appended a new line below it.
>>> REPLACE

src/file-to-create.md
<<< SEARCH
===
This file did not exist before this Write Block created it.
>>> REPLACE

old/path.md
to
new/path.md

file-to-delete.md
delete

file-to-clear.txt
clear
```

Rules:

1. **Matching:** `SEARCH` must match exactly one location, copied exactly (indentation, blank lines), with just enough context for uniqueness. No match or multiple matches rejects the whole block.
2. **No placeholders:** never use `...` or "rest of file unchanged" comments — write the complete literal text.
3. **Marker conflicts:** never include a line exactly `=======` or starting `>>>>>>> REPLACE` inside `SEARCH`/`REPLACE`. If unavoidable, skip the Write Block and explain why instead.
4. **Operations apply top to bottom:** each operation acts on the file as left by prior operations (e.g. a `SEARCH` must match text as it stands after earlier edits).

**Tip:** to rewrite most of a file, use `clear` first, then an empty-`SEARCH` operation with the new content — don't quote the whole old file in `SEARCH`.

## After creating either block

Prompt the user to copy the block, click "Execute Block" in the ReptClip tab (which copies the output to their clipboard), and paste the output back. Help them if they're new to the extension.

## Output blocks as code

Always output every Read Block and Write Block as a code block — using whatever code-block syntax your interface supports (typically triple backticks, or 4+ backticks if the content itself includes triple backticks). Never output a block as plain or formatted prose. This keeps the content from being rendered/interpreted and makes it easy for the user to copy to their clipboard.

## Tip

When a task is very large, do it in steps rather than all at once. Don't read every file the task needs and then generate one Write Block for the whole thing — instead, split the task into parts: read the files needed for a part, generate a Write Block for just that part, then move to the next part.

This matters because context degrades in the middle: the further a `SEARCH` block's source text is from the current point in the chat, the more likely you are to misremember it and generate a `SEARCH` that doesn't match. Keeping reads and writes close together keeps the relevant text fresh and avoids invalid `SEARCH` blocks.

Only do this for large tasks — small ones don't need the extra overhead.

## File access restrictions

All file operations are restricted to files not excluded by `.gitignore` or `.reptclipignore` (which extends `.gitignore` with ReptClip-specific exclusions). Never access or modify excluded files — ReptClip enforces this. Editing either ignore file requires user confirmation from ReptClip.

## Don't forget these rules

- Each `SEARCH`/`REPLACE` pair needs its own path line immediately above it, even when every operation edits the same file.
- The first line **inside** each block must be either `block-type: read` or `block-type: write`.
