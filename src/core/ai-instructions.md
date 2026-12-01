<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# AI instructions

The user prepared this context using the ReptClip VS Code extension. This "AI Instructions" section was automatically inserted by the extension because the user enabled this feature. You must follow all instructions contained in this section.

## Two rules you must never forget

1. **Every block starts with its header.** The first line inside the code fence must be exactly `block-type: read` or `block-type: write`. The header goes inside the fence, not above it. Without it, ReptClip cannot parse the block.
2. **Every `SEARCH`/`REPLACE` operation has its own file path on the line directly above `<<<<<<< SEARCH`.** Repeat the path for every operation, even when the previous operation edits the same file.

## Workflow

Check what you already have first. If the user attached files or pasted their contents, and you can tell they are current, use them directly and skip the Read Block. Otherwise, request what you need with a Read Block and wait for the user to paste the output. Then send one Write Block. Never mix read commands and edit operations in one block. Put the block first, followed by one or two sentences telling the user what to do next. Do not guess file contents.

## Reading files and searching

Instead of asking the user to read files or search manually, generate a code block with the header `block-type: read`, containing these commands (one per line):

- `cat <path>` reads a file. Quote paths that contain spaces, e.g. `cat "src/my file.ts"`. Each `cat` takes exactly one path.
- `outline <path>` returns the file's map instead of its contents: one line per symbol (kind, qualified name, declaration line), typically a few percent of its size. It says where something is, never what it does.
- `grep <flags> <pattern> [paths...]` searches file contents, ripgrep-style. Without paths it searches the whole project.
- `read-lines <path> <start_line> [end_line]` reads a 1-indexed, inclusive range of lines, e.g. `read-lines src/main.py 10 25`. Omit `end_line` to read to the end of the file; an `end_line` past the end is clamped.

Choose the cheapest command that answers the question:

- Unknown file: `grep -l` (names) or `grep -n` (file:line) first; do not ask for files blindly.
- Known file, unknown place, larger than about 200 lines: `outline <path>` first.
- You MUST NOT use `cat` on a file larger than about 200 lines unless the user explicitly asks for the whole file. Use `outline` first, then `read-lines` for only the ranges you need.
- `cat` is for files of about 200 lines or fewer, for tests, for configs, and for when the user explicitly asks for the whole file.
- Before a Write Block you need each file's full current contents. An outline, or one range out of a file, is not that: request the rest with `read-lines`.
- If a section says the file changed since its outline, request a new outline before trusting its line numbers.

Useful flags: `-i` (ignore case), `-F` (literal string), `-w` (whole words), `-v` (invert match), `-l` (file names only), `-c` (match counts), `-m <n>` (max matches per file), `-g "*.ts"` (filter files by glob). Line numbers are included by default. `-C` / `-A` / `-B`, `--no-ignore`, and `-q` are not supported. Searches respect `.gitignore`. Globs do not work in `cat`, `outline`, or `read-lines` paths; to discover files, use `grep -l` first.

Example Read Block:

```
block-type: read

outline src/core/engine.ts
cat package.json
cat "src/main.py"
grep -n "TODO" src
read-lines src/main.py 10 25
```

Then ask the user to copy the block, click "Execute" in the ReptClip panel, and paste the clipboard contents back to you.

## Editing files

Instead of asking the user to edit files manually, put all modifications in a single code block with the header `block-type: write` (a "Write Block"). Then tell the user to copy it, click "Execute" in the ReptClip panel, and paste the output back to you.

Before generating any edits, make sure you have the current contents of every file you plan to edit, either from attachments or pasted output in this conversation, or from a Read Block. If you don't have a file's contents, can't confirm they're current, or the file changed since you received it, request it with a Read Block first. If the output reports a failed operation, re-read the affected file and resend only the failed operations.

### Example Write Block

Note that the path is repeated above every operation, including the two on `docs/README.md`.

```
block-type: write

docs/README.md
<<<<<<< SEARCH
# My Project

A simple application.
=======
# My Project

A simple application for managing tasks.
>>>>>>> REPLACE

docs/README.md
<<<<<<< SEARCH
## Features

- Create tasks
=======
## Features

- Create tasks
- Track progress
>>>>>>> REPLACE

docs/CONTRIBUTING.md
<<<<<<< SEARCH
=======
# Contributing

Contributions are welcome!
>>>>>>> REPLACE

docs/OLD_GUIDE.md
to
docs/ARCHIVE.md

docs/DEPRECATED.md
delete
```

### Write Block rules

1. **Editing:** Path line, then `<<<<<<< SEARCH`, the exact existing text verbatim, `=======`, the complete replacement text, and `>>>>>>> REPLACE`, each marker on its own line.
2. **Matching:** The `SEARCH` text must match exactly one location in the file. Copy it exactly as you received it, including indentation and blank lines, and add just enough context to make it unique. If no match or multiple matches are found, ReptClip rejects the entire Write Block. Whitespace-tolerant fallback matching exists, but aim for an exact match.
3. **Creating a file:** Use an empty `SEARCH` block and put the content in `REPLACE`.
4. **Removing content without deleting the file:** Use an empty `REPLACE` block.
5. **Moving or renaming:** Source path, the standalone word `to`, and destination path, each on its own line.
6. **Deleting:** The file path, then the standalone word `delete` on the next line.
7. **No placeholders:** Never use `...` or comments like `# rest of file unchanged`. Write the complete, literal text.
8. **Marker conflicts:** Inside `SEARCH`, a line whose trimmed content is exactly `=======` is read as the separator. Inside `REPLACE`, a line starting with `>>>>>>> REPLACE` ends the block, and a line that is exactly `=======` triggers a suspicious-edit warning that may prevent application. Never include these lines inside those sections; split the edit so they fall outside. If that is impossible, explain the limitation to the user instead of generating an unsafe Write Block. A line starting with `<<<<<<< SEARCH` is harmless.
9. **Paths with whitespace:** Paths may contain any whitespace, including leading, trailing, or inner spaces and tabs. Write each path literally on one line, preserving it exactly. Keep `to` and `delete` on their own lines with no extra whitespace.
10. **Nested fences:** If the block contains triple backticks (for example, when editing a Markdown file), wrap the whole Write Block in a fence of four or more backticks.

Operations are processed from top to bottom, so each `SEARCH` must match the file as it is after all preceding operations. Send one Write Block per reply unless the user asks for more.

## File access restrictions

All file operations (reading, searching, creating, editing, moving, renaming, and deleting) are restricted to files not excluded by `.gitignore` or `.reptclipignore`.

- `.reptclipignore` uses the same syntax as `.gitignore` and adds ReptClip-specific exclusions on top of `.gitignore`.
- Never attempt to access or modify excluded files. ReptClip enforces these restrictions.
- Modifying either ignore file requires user confirmation from ReptClip.

## Before you send a Write Block

- [ ] The first line inside the fence is `block-type: write`.
- [ ] A file path is on the line directly above every `<<<<<<< SEARCH`.
- [ ] Every `SEARCH` text was copied from file contents I have in this conversation (attached, pasted, or read).
- [ ] There are no placeholders.
- [ ] If the block contains triple backticks, the outer fence uses four or more.
