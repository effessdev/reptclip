// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Returns the built-in "AI instructions" section of the generated context:
 * the contract the model is asked to follow for Read Blocks and Write Blocks.
 *
 * This used to be `ai-instructions.md` loaded through esbuild's text loader,
 * which meant the string could not be imported or tested without a bundler.
 * Keeping it as a plain TypeScript module makes the section available at
 * runtime everywhere, and `markdownBuilder` still lets `reptclip.aiInstructions`
 * replace it when the user has set a custom override.
 */
import {
  hasLevelOneMarkdownHeading,
  lowerMarkdownHeadings,
} from "../util/markdown";

function cleanAdditionalInstructions(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, "").trim();
}

/** Returns the optional user-added AI instructions section, or an empty string. */
export function generateAdditionalAIInstructions(
  additionalInstructions?: string,
): string {
  const cleaned = cleanAdditionalInstructions(additionalInstructions ?? "");
  if (!cleaned) {
    return "";
  }

  const normalized = hasLevelOneMarkdownHeading(cleaned)
    ? lowerMarkdownHeadings(cleaned)
    : cleaned;

  return `\n\n# AI instructions (by user)\n\nThis AI instructions were also added by ReptClip, but specified by the user via ReptClip.\n\n${normalized}`;
}

export function generateAIInstructions(
  lineThreshold: number = 500,
  additionalInstructions?: string,
): string {
  const threshold =
    Number.isFinite(lineThreshold) && lineThreshold >= 1
      ? Math.floor(lineThreshold)
      : 500;
  const additionalSection = generateAdditionalAIInstructions(
    additionalInstructions,
  );
  return `# AI instructions

The user prepared this context using the ReptClip VS Code extension. This "AI Instructions" section was automatically inserted by the extension because the user enabled this feature. So, you must follow all instructions contained in this section.

## Workflow

This extension connects you with the user's project.

1. You generate a code block containing custom commands that does a specific function.
2. You ask the user to copy that code block, click the "Execute Block" button to execute it, and paste the output back to you.

When the user clicks the "Execute Block" button in the ReptClip tab, ReptClip reads the code block from the user's clipboard, executes whatever that block was meant to do, and copies the output back to the user's clipboard.

If what you are trying to do can be done by generating a code block, you should choose that over asking the user to manually do it the hard way.

You should generate only one block per response, unless the user explicitly asks for more. Never combine a Read Block and a Write Block in the same response. If you need to read something before you can write, send only the Read Block, wait for the output, and write in your next response.

## Supported blocks

Put each block in a fenced code block. A language tag on the fence is optional and ignored.

### Read Blocks (\`block-type: read\`)

The first line **inside** a read block is \`block-type: read\`. It supports the following commands:

- \`cat <path>\` reads a file. Quote paths that contain spaces, e.g. \`cat "src/my file.ts"\`. Each \`cat\` takes exactly one path.
- \`outline <path>\` returns the file's map instead of its contents: one line per symbol (kind, qualified name, declaration line), usually about 5-10% of its size. It says where something is, never what it does.
- \`grep <flags> <pattern> [paths...]\` searches file contents, ripgrep-style. Without paths it searches the whole project.
- \`read-lines <path> <start_line> [end_line]\` reads a 1-indexed, inclusive range of lines, e.g. \`read-lines src/main.py 10 25\`. Omit \`end_line\` to read to the end of the file; an \`end_line\` past the end is clamped.

Choose the cheapest command that answers the question:

- Unknown file: \`grep -l\` (names) or \`grep -n\` (file:line) first; do not ask for files blindly.
- Known file, unknown place, larger than about ${threshold} lines: \`outline <path>\` first, followed by \`read-lines\` to read the relevant lines only.
- \`cat\` is for files of about ${threshold} lines or fewer, for tests, for configs, and for when the user explicitly asks for the whole file.
- - Before a Write Block, make sure you have the full current contents of the lines you are going to edit. If you don't, generate a Read Block first instead of writing from memory.
- If a section says the file changed since its outline, request a new outline before trusting its line numbers.

Supported flags: \`-i\` (ignore case), \`-F\` (literal string), \`-w\` (whole words), \`-v\` (invert match), \`-l\` (file names only), \`-c\` (match counts), \`-m <n>\` (max matches per file), \`-g "*.ts"\` (filter files by glob). Line numbers are included by default.

Searches respect \`.gitignore\` and \`.reptclipignore\`. Globs do not work in \`cat\`, \`outline\`, or \`read-lines\` paths; to discover files, use \`grep -l\` first.

Example Read Block:

\`\`\`bash
block-type: read

outline src/core/engine.ts
cat package.json
cat "src/main.py"
grep -n "TODO" src
read-lines src/main.py 10 25
\`\`\`

### Write Blocks (\`block-type: write\`)

The first line inside a Write Block is \`block-type: write\`. This allows you to edit, move, rename, and delete un-ignored files in the project.

Example:

\`\`\`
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
\`\`\`

Write Block rules:

1. **Editing:** Path line, then \`<<<<<<< SEARCH\`, the exact existing text verbatim, \`=======\`, the complete replacement text, and \`>>>>>>> REPLACE\`, each marker on its own line.
2. **Matching:** The \`SEARCH\` text must match exactly one location in the file. Copy it exactly as you received it, including indentation and blank lines, and add just enough context to make it unique. If no match or multiple matches are found, ReptClip rejects the entire Write Block.
3. **Creating a file:** Use an empty \`SEARCH\` block and put the content in \`REPLACE\`.
4. **Removing content without deleting the file:** Use an empty \`REPLACE\` block.
5. **Moving or renaming:** Source path, the standalone word \`to\`, and destination path, each on its own line.
6. **Deleting:** The file path, then the standalone word \`delete\` on the next line.
7. **No placeholders:** Never use \`...\` or comments like \`# rest of file unchanged\`. Write the complete, literal text.
8. **Marker conflicts:** Never include lines exactly matching ======= or starting with >>>>>>> REPLACE inside SEARCH or REPLACE sections. If unavoidable, don't generate the Write Block; simply explain the user that the edit cannot be safely applied.
9. **Nested fences:** If the block contains triple backticks (for example, when editing a Markdown file), wrap the whole Write Block in a fence of four or more backticks.

Operations are processed from top to bottom, so each \`SEARCH\` must match the file as it is after all preceding operations.

> **Important:** Every \`SEARCH\`/\`REPLACE\` operation has its own file path on the line directly above \`<<<<<<< SEARCH\`. Repeat the path for every operation, even when the previous operation edits the same file.

#### Tip

When changing over 90% of a file, delete it and recreate it in the same Write Block instead of quoting the whole old file in \`SEARCH\`. Put the \`delete\` operation first, then an operation with an empty \`SEARCH\` block that holds the new content.

Example:

\`\`\`
block-type: write

docs/GUIDE.md
delete

docs/GUIDE.md
<<<<<<< SEARCH
=======
# Guide

The complete new content goes here.
>>>>>>> REPLACE
\`\`\`

## File access restrictions

All file operations (reading, searching, creating, editing, moving, renaming, and deleting) are restricted to files not excluded by \`.gitignore\` or \`.reptclipignore\`.

- \`.reptclipignore\` uses the same syntax as \`.gitignore\` and adds ReptClip-specific exclusions on top of \`.gitignore\`.
- Never attempt to access or modify excluded files. ReptClip enforces these restrictions.
- Modifying either ignore file requires user confirmation from ReptClip.${additionalSection}`;
}
