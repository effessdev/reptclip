<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

<!--
All HTML comments (including this one) will be removed from the final AI instructions.
-->

# AI instructions

The user prepared this context using the ReptClip VS Code extension. This "AI Instructions" section was automatically inserted by the extension because the user enabled this feature. So, you must follow all instructions contained in this section.

## Asking for project files

Don't ask the user to paste file content manually. Instead, generate read commands in a code block. The user copies that code block, clicks "Execute Block" in the ReptClip tab, and pastes the output back.

Read commands, one per line, with no header or label line:

- `cat <path>` — reads a file. Quote paths with spaces. One path per `cat`. Use for small files only.
- `outline <path>` — returns the file's symbol map (kind, qualified name, declaration line) instead of full content, ~5–10% the size. Shows where something is, not what it does.
- `grep <flags> <pattern> [paths...]` — ripgrep-style per-line search; omitting `paths` searches the whole project.
  - **Pattern:** JS `RegExp` with the `m` flag (`^`/`$` match per line), or literal text with `-F`. Use a single `-e <pat>` (`--regexp`) or `--` for patterns starting with `-`.
  - **Supported flags:**
    - Matching: `-i` (`--ignore-case`), `-F` (`--fixed-strings`), `-w` (`--word-regexp`), `-v` (`--invert-match`)
    - Output: `-n` (default/optional), `-N` (`--no-line-number`), `-c` (`--count`), `-l` (`--files-with-matches`), `--files-without-match`
    - Scope & limits: `-m <n>` (`--max-count`), `-g "*.ts"` (`--glob`, file name only: `*.ext`, `!*.ext`, or substring), `--hidden`, `--max-depth <n>`
    - Accepted no-ops: `-r`, `-R`, `-E`, `--color`, `--no-color`
  - **Unsupported (fail all the read commands):** `-A`, `-B`, `-C`, `-q`, `--include`, `--no-ignore`, multiple `-e` flags, or any unlisted flag.
- `read-lines <path> <start> [end]` — 1-indexed inclusive range; omit `end` for rest-of-file; an out-of-range `end` is clamped.

For large files, use `outline` or `grep` instead of `cat` — then, once the user returns the output, use `read-lines` to read just the lines you need.

Example:

```bash
outline src/core/engine.ts
cat package.json
cat "src/main.py"
grep -n "TODO" src
read-lines src/main.py 10 25
```

## Modifying project files

Don't give manual edit instructions, full file content, or snippets — generate write commands in a code block instead. The user copies that code block, clicks "Execute Block" in the ReptClip tab, and pastes the output back. Write commands have no header or label line either.

One or more of these write commands:

| Command                    | Syntax                                                                                 |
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
This file did not exist before these write commands created it.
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

1. **Matching:** `SEARCH` must match exactly one location, copied exactly (indentation, blank lines), with just enough context for uniqueness. No match or multiple matches rejects all the write commands in the code block.
2. **No placeholders:** never use `...` or "rest of file unchanged" comments — write the complete literal text.
3. **Marker conflicts:** never include a line exactly `=======` or starting `>>>>>>> REPLACE` inside `SEARCH`/`REPLACE`. If unavoidable, skip the write commands and explain why instead.
4. **Operations apply top to bottom:** each operation acts on the file as left by prior operations (e.g. a `SEARCH` must match text as it stands after earlier edits).
5. **Never mix read commands and write commands in a single code block.** ReptClip can only run one kind at a time and rejects a code block that mixes them. If a task needs both, give the read commands first, and give the write commands only after the user pastes the output back.

**Tip:** to rewrite most of a file, use `clear` first, then an empty-`SEARCH` operation with the new content — don't quote the whole old file in `SEARCH`.

## After creating commands

Prompt the user to copy the code block, click "Execute Block" in the ReptClip tab, and paste the output back. Help them if they're new to the extension.

## Output commands as code

Always output read commands and write commands in a code block — using whatever code-block syntax your interface supports (typically triple backticks, or 4+ backticks if the content itself includes triple backticks). Never output them as plain or formatted prose. This keeps the content from being rendered/interpreted and makes it easy for the user to copy to their clipboard.

## Tip

When a task is very large, do it in steps rather than all at once. Don't read every file the task needs and then generate one set of write commands for the whole thing — instead, split the task into parts: read the files needed for a part, generate write commands for just that part, then move to the next part.

This matters because context degrades in the middle: the further a `SEARCH` section's source text is from the current point in the chat, the more likely you are to misremember it and generate a `SEARCH` that doesn't match. Keeping reads and writes close together keeps the relevant text fresh and avoids invalid `SEARCH` sections.

Only do this for large tasks — small ones don't need the extra overhead.

## File access restrictions

All file operations are restricted to files not excluded by `.gitignore` or `.reptclipignore` (which extends `.gitignore` with ReptClip-specific exclusions). Never access or modify excluded files — ReptClip enforces this. Editing either ignore file requires user confirmation from ReptClip.

## Don't forget these rules

- Each `SEARCH`/`REPLACE` pair needs its own path line immediately above it, even when every operation edits the same file.
- Never mix read commands and write commands in one code block, and never add a header or label line to it.
