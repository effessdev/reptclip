<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-Marketplace-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=effessdev.reptclip-for-vscode)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-Registry-purple)](https://open-vsx.org/extension/effessdev/reptclip-for-vscode)

Paste your project as clean Markdown context into any free Chatbot, and execute its read requests or apply its generated diffs with one click!

Watch the video demo below to see it in action (fullscreen recommended):

https://github.com/user-attachments/assets/7511352d-5db7-4e2f-8182-970405924406

## Getting started

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code. This is where everything happens:

<img width="1289" alt="image" src="https://github.com/user-attachments/assets/2e431c8b-7c8e-4915-800a-1d8981770a67" />

You can move it anywhere you want (like the sidebar), and the ReptClip UI will adapt!

### Step 1: Copy initial context to clipboard

By default, initial context consists of the following sections in this order, all in Markdown:

1. **AI instructions**: For the chatbot.
2. **Project structure**: A list of the relative paths to all un-ignored files along with a raw line count.
3. **Files**: The files you attached.

Use "Files to attach" text box to attach files to the context. You can use relative paths or glob patterns (e.g., `**/*.py` to add all Python files). You will get **live suggestion dropdowns** and **syntax highlighting** as you type. Press "Enter" or click the "Initial Context" button to copy the initial context **straight to your clipboard**. [See example initial context](#example-context)

### Step 2: Paste the initial context into your chatbot, type the prompt, and hit Send

The chatbot will give you a single code block. Its first line identifies what ReptClip should do: `block-type: read` for requests to read or search the project, or `block-type: write` for Search/Replace changes. The body contains the commands or changes for that operation. A `read` block is handled by the cat/outline/grep/read-lines pipeline; a `write` block is handled by the Search/Replace pipeline. The write pipeline covers line removals, additions, edits, updates, file moves or renames, file creation, and file deletion.

### Step 3: Execute the response

Copy the block's content, and click **Execute Block**. There are two types of blocks:

1. **Read Blocks (starts with `block-type: read`)**: Reads files fully or partially and perform searches.
2. **Write Blocks (starts with `block-type: write`)**: To Edit, create, delete, move, or rename files.

Clicking Execute will copy the output to your clipboard. Paste it back to the chatbot to continue to your next task. Undo and Redo are available for applied changes.

## Features

### Zero runtime dependencies

ReptClip has no runtime dependencies of its own: it doesn't need Git, `grep`, or anything else installed, and it works even without a `.git` folder (though without one there's nothing to scope the project to or revert to). All ignore-rule parsing, searching, and diffing happen in-process.

### UI state is stored project-wise

Every box, checkbox, and output path is remembered per project, so returning to a project restores exactly how you left it, and nothing bleeds across projects.

### Context customization

The generated context has the following sections, each can be toggled ON or OFF from the panel:

- **AI instructions:** contains the instructions regarding how to generate the output.
- **Project structure:** lists the relative paths to all files in the project that have not been ignored using `.gitignore`, with their line count.
- **Files:** the files you attached (specified in "Files to attach" text box).

<a id="example-context"></a>

Example generated context when all sections are enabled and only `AGENTS.md` is attached:

````markdown
# AI instructions

[Content of ai-instructions.md]
[Skipped here due to large length]
[It will be included in the actual context]

# Project structure

The number in parentheses after a file is its raw line count (including blank lines); binary or unreadable files are listed without one.

```
.gitignore (12)
AGENTS.md (9)
media/icon.png
src/main.py (387)
```

# Files

## AGENTS.md

```
Do not make mistakes.
```

# Prompt
````

You can type your prompt in the `# Prompt` section. It's left empty.

To view the full contents of the "AI instructions" section, see [ai-instructions.md](./src/core/ai-instructions.md).

### Attach files to the context

You can attach files by entering their relative paths or a matching glob pattern in the **Files to attach** text box, separated by spaces (`'...'`/`"..."` for paths containing spaces); narrow that down with the **Files to exclude** box. Both get **live suggestion dropdowns** and **syntax highlighting**: a pattern in "Files to attach" turns **green** once it matches at least one file and **yellow** if it matches none, while in "Files to exclude" green means it matches at least one _attached_ file.

### Grandular control over the order of attached files

**Order is preserved and the last match wins.** Patterns are applied in the order you typed them, and when a file matches more than one attach pattern, the _last_ matching pattern decides where it lands in the output. For example:

- **Files to attach:** `AGENTS.md **/*.py src/main.py`
- **Files to exclude:** `src/secret.py src/**/*.py`

This attaches `AGENTS.md` and all Python files, excludes `src/secret.py` and every Python file under `src` (including `tests`), and, because `src/main.py` was the last matching pattern, places it last in the output. This is particularly useful for putting the most important files closest to the prompt.

### Enter inside any input runs "Context"

You never have to reach for the button. While the suggestion dropdown is open, Enter/Tab _accepts_ the highlighted file instead, and `Shift + Enter` always inserts a newline.

### Rough token estimate

After generating context via the "Context" button or executing a read block, the status area shows a rough estimate of its token count (e.g. `~1.2K token(s)` or `~1.2M token(s)`), computed as characters divided by 4: a quick ballpark for how much of a chatbot's context window the output will use, not an exact count for any particular model's tokenizer.

### Write context to a file

Enter a relative or absolute path in the "Output file" text box to also save the generated Markdown there (parent directories are created as needed; relative paths resolve against the project root). Leave it empty to skip writing a file entirely. Uncheck "Copy to clipboard" if you only need the file and don't want to write the context to the clipboard.

### Flexible execute-block clipboard parsing

Execute accepts either a plain block or one wrapped in a Markdown code fence. The fence may use 3 or more backticks or tildes and an arbitrary info string, and the body remains unchanged. Headers tolerate decoration such as bold, inline code, list markers, or blockquotes, and `read`/`write` matching is case-insensitive: `block-type: read`, `BLOCK-TYPE: READ`, and mixed-case variants are accepted. Multiple pasted blocks and incomplete or mismatched fences are rejected.

### Executing write blocks

When you click **Execute** with a `block-type: write` block on your clipboard, ReptClip sends the block body through the Search/Replace pipeline and applies the changes to your files. The changes can rename, move, delete, and edit files in your project.

### Undo and redo applied diffs

Next to the status message, **Undo** and **Redo** buttons step backward and forward through your last 10 applied diffs (each **Execute** click that applies a write block counts as one checkpoint). Undo restores every file touched by that diff to its exact pre-apply state, including recreating a file the diff deleted, or deleting one it created, and Redo reverses that. Both buttons are greyed out when there's nothing to step to. This history is kept in memory for the current VS Code session, separately from your regular per-file `Ctrl + Z` undo, and from the single remembered "already applied" fingerprint used to warn against re-applying the same diff.

### Letting the chatbot read more context

If the chatbot needs to see more of the project mid-conversation, whether that's reading a few more files in full, asking for a file's outline before reading parts of it, peeking at specific line ranges, or searching for something, it writes a `block-type: read` block as part of its reply, following the rules baked into the "AI instructions" section.

Copy the entire block, including its header, and click **Execute**. ReptClip validates the block up front (so a bad path or unsupported option is reported before anything runs), then routes its body through the cat/outline/grep/read-lines pipeline. The result is put back on the clipboard and/or written to the "Output file", ready to paste back to the chatbot. While a search is running, the status area shows live progress as a percentage. Once finished, it reports how many files were read and how many searches matched, along with a rough token estimate.

### Side-by-side text areas

The "Files to attach" and "Files to exclude" text areas are displayed side by side to make efficient use of screen space. When the available width is insufficient, they automatically switch to a vertical layout. You can drag the divider between them to adjust their relative widths. Both text areas automatically expand as you type and maintain the same height, eliminating the need for manual resizing.

### Always-visible controls

The "Context" and "Execute" buttons, along with the status area and undo/redo buttons, remain visible at all times. When the available space is limited, the rest of the content becomes scrollable instead. This keeps the most important controls accessible without requiring you to scroll.

### Overflow-free status area

Status messages and errors wrap automatically instead of overflowing their container. If the content exceeds the available space, the status area becomes scrollable. This is rarely necessary, as there is usually enough room to display the messages.

### Show labels checkbox

You can uncheck "Show labels" in "Other settings" to hide labels to save space. Useful when you have memorized the UI layout and needs more vertical space.

### Adaptive UI

You can dock the ReptClip tab in the bottom panel, the sidebar, or right below the Explorer, keeping ReptClip, your files, and the terminal all in view at the same time. The ReptClip UI will adapt to fit the location.

## Safety measures

### ReptClip only touches the files tracked by Git

Anything your `.gitignore` files (at any depth) exclude is completely off-limits, for reading, searching, writing, creating, deleting, whatever. A `.reptclipignore` file (same syntax, works the same way) lets you exclude additional files on top of that, and a negation in it can only re-include files git does not ignore — unless you opt in to the override described below. So if anything does go wrong anyway, you can revert to the last commit.

Here's the complete picture, in one place, covering context generation, applying diffs, and undo/redo alike.

### Only files not excluded by the supported ignore sources are ever considered

Rules are layered the way git does: `$GIT_COMMON_DIR/info/exclude` (scoped to the repository root, including a linked worktree's common dir) first, then every `.gitignore` and `.reptclipignore` from the repository root down to each directory, with deeper files taking precedence and negation (`!pattern`) honoured per directory.

This applies even when the panel is opened on a subdirectory: the file walk itself starts from the real, symlink-resolved repository root (so a symlinked or junctioned parent still finds the repo above it), and rules are inherited from there. `core.ignorecase` is read from the repository's git config, or, if it isn't set, detected by probing the filesystem itself; symlinks are never followed during the walk, and a `.gitignore`/`.reptclipignore` that is itself a symlink is skipped, matching git's own behaviour.

Two git sources are deliberately **not** read: `core.excludesFile` and `include.path`. A file ignored only through one of those is still considered, so don't rely on a global excludes file alone.

### An opt-in setting can let .reptclipignore reclaim git-ignored files

`reptclip.overrideGitignore` (per folder, off by default) makes a `.reptclipignore` negation (`!`) win over `.gitignore` at the same or a deeper directory, so a local config or a build artifact can be pulled into the context without editing `.gitignore`.

The usual git limits still apply: a negation cannot reach inside an excluded directory (`secrets/` plus `!secrets/public.txt` stays excluded; re-include the directory itself first, the way git's `/*`, `!/foo`, `/foo/*` recipe does), and a deeper `.gitignore` still beats a shallower negation.

The application file keeps the last word. Enabling the override never lets a `.gitignore` negation un-hide something `.reptclipignore` excludes — the setting only works in the other direction, from the application file to git.

A line that is only `!` is not a rule in either file, matching git (the `ignore` parser would otherwise treat it as "negate everything"). A line that starts with a space (` !`) is a pattern for a file whose name starts that way and is kept.

The setting is declared per folder, but the reads use the workspace configuration without a resource URI (the same way the extension's other settings are read), so in a multi-root window every folder uses the first folder's value.

The override is read-only. It changes what "Context" and `block-type: read` blocks may read; a diff still cannot write a file the repository ignores.

### .gitignore (or .reptclipignore) is a noise filter, not a secret filter

A `.env` or key file that isn't listed there is embedded verbatim and ends up in the chatbot and on the clipboard. Keep secrets ignored, or name them in **Files to exclude**. Opening the panel on a folder that git itself ignores gives an empty file list, since git wouldn't track files there either — unless the override below is on and a `.reptclipignore` negation re-includes it.

### .git is always excluded, at any depth

Regardless of `.gitignore` content, `.git` is always excluded at any depth: not just a top-level `.git` folder, but a nested one too (e.g. inside a submodule).

### Every embedded file passes through one shared "embedding guard," with no way around it

Absolute paths, and paths resolving outside the project root, are rejected; a symlink inside the project pointing outside it (or to an ignored file, or into `.git`) is rejected based on where it actually resolves, not its lexical name.

This is the single chokepoint every file read passes through, so no individual feature and no hand-written path list can bypass it.

### Oversized, binary, and non-UTF-8 files are skipped automatically

They are replaced by a descriptive placeholder in the output (limit: 1 MB; binaries detected via NUL-byte sniffing, legacy encodings rejected instead of pasted as ``). They still appear in the project structure listing without a line count.

Up to 32 files are read, or line-counted, concurrently.

### Embedded file content can't break out of its own code fence

Each file's fence is made one backtick longer than the longest backtick run already inside that file, so a file's own content can never prematurely close the section it's embedded in.

### Read blocks use the same guarded pipeline as context generation

A `block-type: read` block uses the same `.gitignore` enforcement, size/binary guards, and Markdown builder as context generation, so there is no separate implementation for it to slip through. A `block-type: write` block is routed to the Search/Replace pipeline instead.

### Outlines come from the editor's own language server

`outline <path>` asks VS Code for the file's symbol list (the same one the Outline view and breadcrumbs use) and prints it as one line per symbol: kind, qualified name, declaration line. Nothing is re-implemented per language, so every language with a working language server — TypeScript, Pylance, rust-analyzer, clangd — is covered the moment that server answers. If there is no server, the server is still starting, or it does not answer within about a second, the command returns the file's full text instead and says so at the top of the section: a block never fails just because an outline is unavailable. If the file changed between the outline and a later `read-lines`, that section carries a note, above the code, saying the line numbers may have moved.

### Search patterns are sandboxed

A pattern shaped for catastrophic backtracking (e.g. `(a+)+`) is refused outright before it runs, and every search batch executes inside an isolated, time-boxed sandbox, so even an unexpected runaway pattern is forcibly stopped instead of freezing the editor.

Every match is also re-checked through the same embedding guard, re-validated as proper UTF-8, and dropped if its matched line contains a NUL byte.

### A slow search gets a second chance before it fails

Rather than one uninterruptible call against the full 15-second bound, it's split into batches by combined file size, and only the current batch is held against however much of that bound is left.

If the deadline is reached, you're asked whether to continue; accepting doubles the remaining time and picks up from that same batch, keeping every earlier batch's results, while declining ends the search with the same error as before.

### Execute reads the clipboard the instant you click

Execute acts on the entire block that was on the clipboard at that moment, including its `block-type` header, not on anything a later confirmation dialog might let you change in the meantime.

### Applying a diff is all-or-nothing

If any SEARCH block fails to validate (no match, not unique, edits a deleted file, etc.), the entire diff isn't applied, and you get an error message stating the reason.

### SEARCH blocks support fuzzy matching

They try an exact match first and only then fall back to tolerant matching: line-ending differences (CRLF/LF), trailing whitespace, shifted indentation, and tabs-vs-spaces.

A unique match is still required at every level. The number of fuzzy SEARCH blocks (did not match the file byte-for-byte) will be displayed.

### Dirty editor buffers win over the disk copy

If a file is open with unsaved changes, matching and the checkpoint use the buffer, so a block that only exists in the editor is found and the unrelated unsaved lines are kept.

Nothing is matched against a stale copy anymore.

### If a file changes underneath while the diff is being prepared

If you keep typing, or something else edits it, the apply aborts harmlessly instead of writing over stale content, with a message asking you to run **Execute** again.

This is checked more than once, right up to the moment of the final write.

### A diff can only write files that aren't gitignored

This is enforced by the exact same guard that governs reading, so whatever is off-limits for context (including `.gitignore` and `$GIT_DIR/info/exclude`) is off-limits for diffs too, including through a symlink or junction.

This has no override: if a path is ignored, writing it is refused outright.

### Text that looks like a secret asks before it is copied

Context and `block-type: read` results are built from your project, and the clipboard is how they reach a chat. Before that copy, ReptClip scans the text it is about to send for common credential shapes: private-key blocks, AWS/GitHub/Slack/Stripe/Google/OpenAI-style tokens, JWTs and bearer tokens, connection URLs with a password, and `KEY=…` / `password: "…"` assignments whose value looks real.

If something matches, a dialog names the file and the kind of secret (never the value) and asks before copying. **Cancel** leaves the clipboard and the output file untouched. Placeholders such as `your-key`, `${TOKEN}` and `changeme` are ignored, and `reptclip.warnOnSecrets` turns the prompt off entirely.

The scan does not trust the fences to decide whether to look: every line is checked except a real section heading and the fence lines themselves, so an unbalanced fence in a custom AI instructions example cannot hide the file bodies after it. A `## comment` line inside a file body is content, not a heading, and is checked like any other line. Fences only decide which section a match is reported under; if that state is wrong, the match is still reported, under the previous section.

The scan is a heuristic, not a guarantee: it knows the shapes listed above, and a credential in an unusual format can still pass. It also errs toward silence: an unquoted YAML value (`password: abcd1234efgh5678`) and a bearer token without a digit are not flagged, and only values with a digit are treated as secrets.

### .git is always refused

At any depth, regardless of `.gitignore` content, `.git` is always refused. Git executes content from there (hooks, aliases, `core.fsmonitor`), so a diff must never be able to write to it.

### A Windows NTFS alternate-data-stream alias can't bypass a .gitignore rule

`.env::$DATA` refers to the same file as `.env`, so a diff targeting that alias is checked against `.gitignore` as if it were the plain path.

### Editing, creating, deleting, or moving a .gitignore or .reptclipignore file asks for confirmation first

This includes when it is reached through a symlink or junction. Since changing one can un-ignore something previously protected (like `.env`), ReptClip won't apply such a change silently; you'll see a dialog explaining the risk before it goes through.

A hard link cannot be used as a shortcut either: a diff refuses to edit a file that has other hard-link names, because the write would silently change every one of them.

Undo and redo restore a state you already confirmed, so they do not ask again.

### A diff path must stay inside the workspace, even through symlinks and junctions

Diff paths are resolved with `fs.realpath` before anything is written, including dangling links, and resolved again immediately before the edit, so a directory swapped for a link while a dialog is open cannot carry the write outside.

Hard links are not followed as paths (they are one file under two names); instead, a diff refuses to edit any existing file that has another hard-link name, so a link to `.git/config` or an ignored `.env` cannot be rewritten through an innocent-looking path.

### Inserted lines follow the file's line endings

A single-line SEARCH used to leave LF lines inside a CRLF file; the replacement is now converted to whichever convention the matched region (or the file) uses.

### A ======= line in the REPLACE half asks for confirmation

It usually means the parser read the second separator as the boundary and the intended SEARCH tail was folded into the replacement, so the edit would change more than intended.

Split the block instead, or confirm to apply anyway.

### The last applied diff won't be silently re-applied

Clicking **Execute** with a write block hashes the parsed SEARCH/REPLACE blocks and compares the hash against the last applied diff.

That hash is stored persistently per project (only the most recent one is remembered), so the check still holds after restarting VS Code.

When it matches, a confirmation dialog asks before re-applying, which you can accept to bypass the guard.

### Every change lands as one atomic edit

All creates, edits, and deletions in a diff are committed together as a single VS Code workspace edit, so you never end up with only some of the files updated.

### Apply, Undo, and Redo can't interleave

All three are queued behind the same per-project lock (keyed to the repository root), so two clicks, or an apply racing an undo, can never partially overlap and silently drop one of the edits.

The queue and history live in the current VS Code window; a second window on the same folder keeps its own.

### Undo and Redo check for changes you'd lose first

If a touched file has changed on disk since the checkpoint was recorded (edited elsewhere, or by another tool), you're warned before it gets overwritten, and declining leaves the checkpoint untouched so you can retry later.

Dirty, unsaved editor buffers are also taken into account, the same way **Execute** does.

### A failed Undo or Redo doesn't cost you the checkpoint

If something goes wrong partway through, the checkpoint is put back onto its stack before the error surfaces, so you can simply try again without losing history.

### Applying a new diff clears the redo stack

This works the same way it would in any other editor: once you make a new change, the old "redo" path no longer applies.

## UI

The UI consists of the following sections:

- **Checkboxes (to control what goes in the context; all are ON by default):**
  - **AI instructions:** Turn this on so the chatbot will know that you are using ReptClip and respond accordingly.
  - **Project structure:** The relative paths to the project files, along with a line count.
  - **Files:** Includes attatched files (continue reading to learn how to attach files!)

- **Text boxes:**
  - **Files to attach:** Specify which files you want to include in the context. Enter relative file paths or glob patterns to match multiple files. Syntax highlighting and suggestions are supported!
  - **Files to exclude (off by default):** Specify which files to exclude from the attached files.

- **Buttons:**
  - **Initial Context:** Clicking this button copies the project context to your clipboard.
  - **Execute Block:** Reads the entire block from your clipboard, including its `block-type: read` or `block-type: write` header, and routes the body through the corresponding pipeline. Read results are copied to the clipboard and/or written to the output file; write blocks apply their changes.
  - **Button with a counterclockwise arrow icon:** Undoes the last diff (supports up to the last 10 diffs).
  - **Button with a clockwise arrow icon:** Redoes the last undone diff.

The space between the **Execute Block** button and the undo button is used to display status messages and errors, including a rough estimate of the generated context's token count (e.g., `~1.2K token(s)` or `~1.2M token(s)`), shown after "Context" or a read-block execution finishes.

The "Initial Context" button turns to "Context" and "Execute Block" button turns to "Execute" when you dock ReptClip in the sidebar. This is to save space.

## Settings

Open VS Code's Settings (`Ctrl+,` / `Cmd+,`) and search for **"ReptClip"** to configure the extension.

The `default…` settings configure the default panel state used for any project that hasn't been opened in the panel yet (i.e. has no saved per-project state). Once a project has been used with the panel, its saved state takes over and these settings no longer apply to it. The other settings (clipboard, output file, labels, secrets warning, AI instructions, search, and ignore handling) apply at all times.

| Setting                            | Default   | Description                                                                                                   |
| ---------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `reptclip.defaultAttach`           | `""`      | Default value for the **Files to attach** field.                                                              |
| `reptclip.defaultExclude`          | `""`      | Default value for the **Files to exclude** field.                                                             |
| `reptclip.showExcludeField`        | `false`   | Show the **Files to exclude** text area in the panel.                                                         |
| `reptclip.showLabels`              | `true`    | Show the descriptive labels above each field in the panel.                                                    |
| `reptclip.defaultProjectStructure` | `true`    | Whether the **Project structure** section is checked by default.                                              |
| `reptclip.defaultDiffFormat`       | `true`    | Whether the **AI instructions** section is checked by default.                                                |
| `reptclip.defaultFiles`            | `true`    | Whether the **Files** section is checked by default.                                                          |
| `reptclip.includePromptSection`    | `true`    | Include the empty **Prompt** section at the end of the generated context.                                     |
| `reptclip.copyToClipboard`         | `true`    | Copy the generated context to the clipboard when **Context** or **Execute** runs.                             |
| `reptclip.outputFile`              | `""`      | Workspace-relative path to also write the generated context to, e.g. `out.md`. Empty disables the file write. |
| `reptclip.showLineCounts`          | `true`    | Show each file's raw line count in the **Project structure** section.                                         |
| `reptclip.warnOnSecrets`           | `true`    | Ask before copying text that looks like it contains a credential.                                             |
| `reptclip.aiInstructions`          | `""`      | Markdown that replaces the built-in **AI instructions** section; empty uses the default.                      |
| `reptclip.searchBatchSize`         | `4194304` | Target combined file size in bytes for each `grep` search batch.                                              |
| `reptclip.searchTimeout`           | `15000`   | Overall wall-clock timeout in milliseconds for one `grep` search.                                             |
| `reptclip.overrideGitignore`       | `false`   | Let `.reptclipignore` negations (`!`) re-include git-ignored files. Reads only.                               |

## Frequently Asked Questions (FAQs)

**Q: Why can't I see the ReptClip tab in the bottom panel?**

**A:** If there's not enough space to display all panel tabs, ReptClip may be hidden under the `...` menu. To keep it easily accessible, simply drag its tab to the beginning of the list. You can open the bottom panel using ``Ctrl + ` ``.

## A little behind-the-scenes

The video demos you see above were captured, edited, and exported using [GiffyPy](https://github.com/effessdev/GiffyPy), an all-in-one screen recording and video editing tool that I built myself, specifically for GitHub READMEs! Feel free to check it out!

The screenshots above have GitHub-like borders. I added them using this website I built:

- [Live website](https://effessdev.github.io/readme-img-border)
- [GitHub repo](https://github.com/effessdev/readme-img-border)
