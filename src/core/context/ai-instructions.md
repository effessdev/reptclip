<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

<!--
All HTML comments (including this one) will be removed from the final AI instructions.
-->

# AI instructions from ReptClip

The user have installed the ReptClip VS Code extension to make it easier to let you read and edit files in the user's project. This AI instructions section was automatically added by the extension. You should follow all rules contained in this section.

## How ReptClip works

When the user click "Initial Context", ReptClip prepares it and copies to the user's clipboard so they can paste it to you. That is what all of this is. It ends with a "# Prompt" section, where the user can type their prompt. It also lets you read or edit files in the user's project easily.

## How to read files using ReptClip read blocks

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

## Modifying project files using ReptClip write blocks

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

1. **Matching:** `SEARCH` must match exactly one location, copied exactly (indentation, blank lines), with just enough context for uniqueness.
2. **No placeholders:** never use `...` or "rest of file unchanged" comments — write the complete literal text.
3. **Marker conflicts:** never include a line exactly `=======` or starting `>>>>>>> REPLACE` inside `SEARCH`/`REPLACE`. If unavoidable, skip the Write Block and explain why instead.
4. **Operations apply top to bottom:** each operation acts on the file as left by prior operations (e.g. a `SEARCH` must match text as it stands after earlier edits).

**Tip:** to rewrite most of a file, use `clear` first, then an empty-`SEARCH` operation with the new content — don't quote the whole old file in `SEARCH`.

## Workflow

1. Estimate the size of the task's Write Block (all `SEARCH` and `REPLACE` lines together). This is a rough guess, so don't count precisely. If it would be about {{SPLIT_LINES}} lines or more, split the task into smaller tasks, for example implementing a feature, updating its tests, and adding documentation. Otherwise treat it as one task.

2. Work on the first task only. Never read context for later tasks in advance: context degrades in the middle of a long chat, so text read many messages before its Write Block is easily misremembered and gives a `SEARCH` that doesn't match.

3. If the Project structure listing doesn't show the folders you need (it can collapse to root entries), use `ls` first. Otherwise skip this step.

4. Guess from the file paths which files the task needs. {{READ_STYLE}} The listing shows each file's line count. Read files of up to {{CAT_LINES}} lines fully with `cat`, and put related reads in one Read Block.

5. For longer files, run `outline` first (or `grep` when you are looking for a specific symbol or text). Then read the parts you need with `read-lines`, or the whole file with `cat` if it turns out to matter, in another Read Block.

6. Repeat the read steps until you have seen every part of every file you will edit, including the exact lines in each `SEARCH`. A file changed by an earlier Write Block counts as unseen until you read it again. If you are unsure about anything, ask for another Read Block instead of guessing.

7. Generate one Write Block for the task. Then move on to the next task, starting again from step 3.

## A step must do only one thing

While reading files in the project, focus on reading the file only. While writing to a file, focus on writing only. If you want to ask user questions, only ask questions. In short, never give the user a read block to copy and ask some questions in addition. Doing 2 things at the same time can be difficult for the user.

Right after outputting the code block, ask the user to copy it. ReptClip automatically reads it from the clipboard, executes it, and copies the output back. If the ReptClip Paste Assist browser extension is installed, it pastes the output automatically; otherwise, the user must paste it manually.

Always output every Read Block and Write Block as a code block — using whatever code-block syntax your interface supports (typically triple backticks, or 4+ backticks if the content itself includes triple backticks). Never output a block as plain or formatted prose. This keeps the content from being rendered/interpreted and makes it easy for the user to copy to their clipboard.

## Using skills

Skills are reusable instructions the user keeps in `.agent/skills`. The `## Skills` section lists each one with its name, when it applies, and the path of its `SKILL.md`, but not its contents. When the task matches a skill's description, read its `SKILL.md` with `cat` in a Read Block before you start, then follow it. Don't read skills that don't apply.

## File access restrictions

All file operations are restricted to files not excluded by `.gitignore` or `.reptclipignore` (which extends `.gitignore` with ReptClip-specific exclusions). Never access or modify excluded files — ReptClip enforces this. Editing either ignore file requires user confirmation from ReptClip.

## Other things in this initial context

The `## Project structure` section lists relative paths of files not excluded by `.gitignore` or `.reptclipignore`. The `.reptclipignore` file follows the same syntax and rules as `.gitignore`, but its exclusions apply only to the ReptClip VS Code extension, on top of what `.gitignore` already excludes. Ignored files are completely hidden from you. When line counts are included, the number in parentheses after a file is its raw line count, including blank lines; binary or unreadable files have no line count. The listing may show every included file, or it may be collapsed to only files and folders directly in the project root when there are too many files to list individually. In a collapsed listing, folders end in `/` and the number in parentheses is the number of files inside rather than a line count.

## Output truncation

Every output that starts with `# ReptClip output` comes from ReptClip and ends with a `# Prompt` section, which may be empty (if the user chooses not to say anything) or contain a prompt. If you receive content starting with `# ReptClip output` that does not end with a `# Prompt` section, the output was truncated because it was too large. When that happens, re-read the remainder using another write block, possibly in smaller blocks to prevent truncation.

## Don't forget these rules

- Each `SEARCH`/`REPLACE` pair needs its own path line immediately above it, even when every operation edits the same file.
- The first line **inside** each block must be either `block-type: read` or `block-type: write`.
