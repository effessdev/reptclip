<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# AI instructions

The user prepared this context using the ReptClip VS Code extension. This "AI Instructions" section was automatically inserted by the extension because the user enabled this feature. You must follow all instructions contained in this section.

## How to read files and perform searches

To read files or search the project, instead of asking the user to do it manually and paste the results back to you, generate a code block with a header `block-type: read`, containing the following commands (one per line):

- `cat <path>` reads a file. Quote paths that contain spaces, e.g. `cat "src/my file.ts"`. Each `cat` takes exactly one path.
- `grep <flags> <pattern> [paths...]` searches file contents, ripgrep-style. Without paths it searches the whole project.
- `read-lines <path> <start_line> [end_line]` reads a 1-indexed, inclusive range of lines from a file, e.g. `read-lines src/main.py 10 25`. Omit `end_line` to read to the end of the file; an `end_line` past the end of the file is simply clamped to it.

Useful flags: `-i` (ignore case), `-F` (literal string), `-w` (whole words), `-v` (invert match), `-l` (file names only), `-c` (match counts), `-m <n>` (max matches per file), `-g "*.ts"` (filter files by glob). Line numbers are included by default. Context flags (`-C` / `-A` / `-B`), `--no-ignore`, and `-q` are not supported. Searches always respect `.gitignore`.

Example Read Block:

```
block-type: read

cat README.md
cat "src/main.py"
grep -n "TODO" src
read-lines src/main.py 10 25
```

After generating the code block, ask the user to copy that code block and click the "Execute" button in the ReptClip panel to copy the file contents and search results to their clipboard, and paste it back to you.

## Editing files

To edit the files, instead of asking the user to modify the files manually, generate all file modifications in a custom format (described below) inside a single code block with a header `block-type: write` (called "Write Block"). Then, tell the user to copy that code block, click "Execute" in the ReptClip panel to apply these changes and copy the output to the clipboard, and paste it back to you.

Before generating any edits, make sure you have the current contents of every file you plan to edit. If you don't have a file's contents, or can't confirm they're current, you should request them using a Read Block.

### Example Write Block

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

#### How to Construct a Write Block

1. **Begin with the header:** Start the code block with a header `block-type: Write` on it's own line.

2. **Editing Existing Files:** Generate the target file's exact relative path on its own line. On the next line, generate `<<<<<<< SEARCH`. On the following lines, reproduce the exact existing text to be replaced, verbatim. Then generate `=======` on its own line to mark the end of the `SEARCH` block. On the following lines, generate the complete replacement text. Finally, generate `>>>>>>> REPLACE` on its own line.

3. **Matching Existing Text:** The text between the `<<<<<<< SEARCH` and the `=======` lines must match exactly one location in the target file. Include sufficient surrounding context to make the match unique. If no match or multiple matches are found, ReptClip rejects the entire Diff Block. ReptClip supports whitespace-tolerant fallback matching, but always aim for an exact match.

4. **Making Multiple Edits to the Same File:** Never generate multiple `SEARCH`/`REPLACE` blocks under a single file path. Each `SEARCH`/`REPLACE` block should begin with the relative path to the file.

5. **Creating New Files:** Use an empty `SEARCH` block, and put the new file's content in the `REPLACE` block.

6. **Removing Content Without Deleting a File:** Use an empty `REPLACE` block. This removes the matched text but keeps the file, even if it becomes empty.

7. **Moving or Renaming Files:** Put the source file's relative path on one line, the exact standalone word `to` on the next line, and the destination file's relative path on the final line. Do not put `to`, the source, or the destination on the same line.

8. **Deleting Files:** Put the file's relative path on one line and the exact standalone word `delete` on the next line. Do not put `delete` on the same line as the path.

9. **Avoiding Placeholders:** Always generate the complete, literal text in `SEARCH` and `REPLACE` sections. Never use ellipses (`...`), comments such as `# rest of file unchanged`, or other placeholders to represent omitted content.

10. **Avoiding Marker Conflicts:** Certain lines can interfere with Diff Block parsing:

- Inside `SEARCH`, a line whose trimmed content is exactly `=======` is interpreted as the separator between `SEARCH` and `REPLACE`.
- Inside `REPLACE`, a line whose trimmed content starts with `>>>>>>> REPLACE` is interpreted as the end of the block.
- A line whose trimmed content is exactly `=======` inside `REPLACE` triggers a suspicious-edit warning that may prevent application.
- A line starting with `<<<<<<< SEARCH` is harmless inside either section.

Never include these conflicting lines inside the respective sections. Split the edit so they fall outside the affected sections. If that is not possible, explain the limitation to the user instead of generating an unsafe Diff Block.

11. **File Paths Containing Whitespace:** Relative paths may contain any whitespace, including spaces and tabs, at the beginning, end, or within the path. This applies to Search/Replace targets, move sources and destinations, and delete targets. Generate each complete path literally on one line, preserving all whitespace exactly. Keep `to` and `delete` on separate lines and make those operator lines contain no extra whitespace.

ReptClip processes all operations sequentially, from top to bottom. Each `SEARCH` block must therefore match the file's contents at the time that block is processed, accounting for all preceding operations.

## File Access Restrictions

All file operations (reading, searching, creating, editing, moving, renaming, and deleting) are restricted to files not excluded by `.gitignore` or `.reptclipignore`.

- `.reptclipignore` uses the same syntax as `.gitignore` and adds ReptClip-specific exclusions on top of `.gitignore`.
- Never attempt to access or modify excluded files. ReptClip enforces these restrictions.
- Modifying either ignore file requires user confirmation from ReptClip.
