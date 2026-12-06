<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-Marketplace-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=effessdev.reptclip-for-vscode)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-Registry-purple)](https://open-vsx.org/extension/effessdev/reptclip-for-vscode)

Paste your project as clean Markdown context into any free Chatbot, and execute its read requests or apply its generated diffs in one click!

<img width="1612" alt="ReptClip Preview" src="https://github.com/user-attachments/assets/cf87c781-8513-4460-9b69-8051a9756d1d" />

## Getting started

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code.

### Step 1: Click the "Initial Context" button

This copies the initial context to the clipboard. By default, it contains:

1. **AI instructions**: Rules the chatbot must follow.
2. **Project info**: Basic information about your project.

### Step 2: Paste it into your chatbot, type the prompt, and hit Send

The chatbot will give you a single code block, and ask you to copy that block and click the "Execute Block" button.

### Step 3: Execute the response

Copy the code block, and click **Execute Block**. There are two types of blocks:

1. **Read Blocks (starts with `block-type: read`)**: Reads files fully or partially and perform searches.
2. **Edit Blocks (starts with `block-type: write`)**: To Edit, create, delete, move, or rename files.

Clicking Execute will execute whatever that block was meant to do, and writes the output back to your clipboard. Paste it back to the chatbot to continue to your next task. Undo and Redo are available for applied Edit Blocks.

## Features

### General & setup

#### Zero runtime dependencies

ReptClip has no runtime dependencies of its own: it doesn't need Git, `grep`, or anything else installed, and it works even without a `.git` folder (though without one there's nothing to scope the project to or revert to). All ignore-rule parsing, searching, and applying Edit Blocks happen in-process.

#### UI state is stored project-wise in a .reptclip folder

#### Project state is stored in a .reptclip folder

**Run "ReptClip: Initialize Project" from the command palette to turn this feature on.** It creates a `.reptclip` folder in your project root and adds it to `.gitignore`.

Once initialized, this folder stores exactly three files:

- `ui-state.json`: the panel's checkboxes and file patterns
- `last-applied.json`: the hash of the last applied diff (the "already applied" guard)
- `undo-redo.json`: the undo/redo checkpoint stacks

So, everything is right where you left it when you come back.

A few things to know:

- The folder is hidden from the chatbot, just like `.git`: never read into context, never touched by a write block.
- If you don't initialize, your settings still work during the session, but nothing is saved, and you lose undo/redo history as soon as VS Code reloads.
- To disable this entirely, turn off `reptclip.storeProjectState`. Simply not initializing the project has the same effect — this setting is for when you already have a `.reptclip` folder in your project and want to make sure ReptClip never touches it.

#### Adaptive UI

You can dock the ReptClip tab in the bottom panel, the sidebar, or right below the Explorer, keeping ReptClip, your files, and the terminal all in view at the same time. The ReptClip UI will adapt to fit the location. It takes a very minimal amount of space, especially when Files is turned off.

#### Status line

The status line beside the buttons reports what ReptClip is doing and what it produced:

- **Before an action:** it starts with instructions for copying the initial context, or is blank after a completed preview or another action that has already cleared it.
- **While an action is running:** "Working…" or "Copying files…" indicates generation or file copying, "Undoing…" or "Redoing…" indicates history changes, and searches show live text or a percentage such as `Searching… 42%`.
- **After Initial Context or an Execute read:** it names the destination (clipboard, output file, both, or neither), the number of attached files, the number of searches run and results found, the number of files in Project info, and a rough token estimate. For example: `Context copied to clipboard. 3 file(s) attached, 12 search(es) run, 5 result(s) found. 12 file(s) in Project info. ~1.2K token(s).`
- **After copying with Enter in the Files fields:** it says that only the matched files were copied, followed by the file count and rough token estimate. It does not include Project info or AI instructions.
- **After an Edit Block:** it reports the outcome, such as modified, created, deleted, and fuzzy-match counts, whether the summary was copied to the clipboard, or that the diff was already applied. "Not applied" and "Cancelled" outcomes explain when no files were changed.
- **While an Edit Block preview is open:** it asks you to click "Apply" and explains that closing the preview discards the changes. The Execute button becomes Apply while this is pending.
- **After Undo or Redo:** it reports `Undone:` or `Redone:` with the number of modified, created, and deleted files. The line stays informative if there is nothing to undo or redo.
- **For failures and refusals:** the line is marked as an error and explains the reason, including clipboard/output-file failures, invalid blocks, secret-copy cancellation, conflicts, an apply already in progress, or a preview that could not be opened.

The status is an activity and result summary; it is not a notification replacement. For example, a copy or write failure is included in the status message, and an open preview is handled from the panel or VS Code status-bar entry rather than by a notification.

### Building the initial context

#### Initial context customization

The generated context has the following sections, each can be toggled ON or OFF from the panel:

- **AI instructions:**
  - **AI instructions from ReptClip:** Defines how to generate Read and Write blocks and other ReptClip tool-specific info.
  - **AI instructions from the user:** Add it via the `reptclip.additionalAiInstructions` setting.
- **Project-specific instructions:**
  1. A list of the relative file paths of all un-ignored files in the project.
  2. Content of `REPTCLIP.md` (if present).
- **Attached files:** Along with their relative paths.

Unchecking the "AI instructions" checkbox removes the whole "# AI instructions" section from the initial context. Unchecking "Project info" removes the whole "# Project-specific instructions" section. Unchecking "Files" hides the text areas to attach files and also ensures no files are attached.

<a id="example-context"></a>

Example generated context when all sections are enabled and only `AGENTS.md` is attached:

````markdown
# AI instructions

## AI instructions from ReptClip

[Skipped here due to large length]
[It will be included in the actual context]

## AI instructions from the user

[Content of `reptclip.additionalAiInstructions`]
[Shown only when the setting is not empty]

# Project-specific instructions

## Un-ignored files in the project

A list of the relative paths of all files not excluded by `.gitignore` or `.reptclipignore` appears here. The number in parentheses after a file is its raw line count (including blank lines); binary or unreadable files are listed without one.

```
.gitignore (12)
AGENTS.md (9)
media/icon.png
src/main.py (387)
```

## Project specific instructions from user

These are instructions specific to this project only, from `REPTCLIP.md`. All headings are normalized to preserve the hierarchy.

[Content of REPTCLIP.md]

# Attached files

## AGENTS.md

```
Do not make mistakes.
```

# Prompt
````

You can type your prompt in the `# Prompt` section. It's left empty.

To view the full contents of the "AI instructions" section, see [aiInstructions.ts](./src/core/context/aiInstructions.ts).

#### Add project-specific instructions via REPTCLIP.md

Create a `REPTCLIP.md` file in the project root to include persistent project instructions in generated initial context. ReptClip adds the file under `## Project specific instructions from user` inside `# Project-specific instructions` when Project info is enabled. Nested `REPTCLIP.md` files are not included.

This feature is enabled by default with `reptclip.includeProjectInstructions`. It requires the **Project info** checkbox to be enabled.

#### Add custom AI instructions

Set `reptclip.additionalAiInstructions` in VS Code settings to append your own Markdown under `## AI instructions from the user`, inside `# AI instructions`. Leave the setting empty to omit that subsection. ReptClip lowers all headings outside code fences until the highest heading is level 3.

This custom section is omitted when the **AI instructions** checkbox is disabled. The `REPTCLIP.md` project-specific section is omitted when the **Project info** checkbox is disabled.

If the additional instructions contain at least one level 1 ATX heading (`# Heading`), ReptClip lowers every heading outside code fences by one level before adding it to the context. For example, `# Rules` becomes `## Rules` and `## Details` becomes `### Details`. Headings already inside code fences are unchanged.

#### Rough token estimate

After generating context via the "Context" button, copying files with Enter, or executing a read block, the status area shows a rough estimate of its token count (e.g. `~1.2K token(s)` or `~1.2M token(s)`), computed as characters divided by 4: a quick ballpark for how much of a chatbot's context window the output will use, not an exact count for any particular model's tokenizer.

#### Write context to a file and disable clipboard

Specify the relative or absolute path to the target file in the `reptclip.outputFile` setting to write the output to that file. A path outside the workspace is honored only when the setting comes from user settings; a workspace setting may only write inside the project. If you only need to write output to a file, you can disable the `reptclip.copyToClipboard` setting to make everything exclusive to Files.

### Attaching & selecting files

#### Attach files to the context

Turn on the "Files" checkbox to show the inputs to attach files. Enter the relative path to the file you want to attach, or type a glob pattern to match multiple files (e.g., `**/*.py` matches all Python files).

#### Exclude certain files from attached files

Enable the `reptclip.showExcludeField` setting to show a "Files to exclude from attached files" textarea. The files that match this textarea are removed from the attached files.

#### Live suggestions and syntax highlighting

Both "Files to include" and "Files to exclude" text areas get **live suggestion dropdowns** and **syntax highlighting**: a pattern in "Files to attach" turns **green** once it matches at least one file and **yellow** if it matches none, while in "Files to exclude" green means it matches at least one _attached_ file.

While the suggestion dropdown is open, Enter/Tab _accepts_ the highlighted file instead, and `Shift + Enter` always inserts a newline.

#### Grandular control over the order of attached files

**Order is preserved and the last match wins.** Patterns are applied in the order you typed them, and when a file matches more than one attach pattern, the _last_ matching pattern decides where it lands in the output. For example:

- **Files to attach:** `AGENTS.md **/*.py src/*.py src/main.py`
- **Files to exclude:** `src/secret.py src/tests/**`

This gives the following order:

1. `AGENTS.md`
2. All other Python files (those not matched by a later, more specific pattern)
3. Python files directly in the `src/` folder (from `src/*.py`)
4. `src/main.py`

`src/secret.py` and all files in the `src/tests/` folder are not attached.

#### Enter inside "Files to include" or "Files to exclude" copies only the files

Press Enter in either text area to copy just the files they match, without reaching for a button. Unlike the "Initial Context" button, this copies **only** the attached files: no AI instructions, no project-specific instructions, and no project info.

**Use this mid-conversation**, when you just need to hand the model one or two more files and don't want to resend instructions or project info it already has, or re-copy the whole context just to add a file.

The output is a `# Attached files` heading followed by one `## <path>` section per file, then an empty `# Prompt` section to type into (omitted when `reptclip.includePromptSection` is off).

- **Status line:** it says that only the files were copied, followed by the number of files and a rough token estimate, e.g. `Files copied to clipboard (files only: no AI instructions or project info). 3 file(s), ~1.2K token(s).`
- **Nothing matches:** you get an error and your clipboard is left untouched, so an empty box never overwrites what you had copied.


### Reading & executing blocks

#### Flexible execute-block clipboard parsing

Execute accepts either a plain block or one wrapped in a Markdown code fence. The fence may use 3 or more backticks or tildes and an arbitrary info string, and the body remains unchanged. Headers tolerate decoration such as bold, inline code, list markers, or blockquotes, and `read`/`write` matching is case-insensitive: `block-type: read`, `BLOCK-TYPE: READ`, and mixed-case variants are accepted. Multiple pasted blocks and incomplete or mismatched fences are rejected.

#### Executing edit blocks

When you click **Execute** with a `block-type: write` block on your clipboard, ReptClip sends the block body through the Search/Replace pipeline and applies the changes to your files. The changes can rename, move, delete, and edit files in your project.

#### Letting the chatbot read more context

If the chatbot needs to see more of the project mid-conversation, whether that's reading a few more files in full, asking for a file's outline before reading parts of it, peeking at specific line ranges, or searching for something, it writes a `block-type: read` block as part of its reply, following the rules baked into the "AI instructions" section.

Copy the entire block, including its header, and click **Execute**. ReptClip validates the block up front (so a bad path or unsupported option is reported before anything runs), then routes its body through the cat/outline/grep/read-lines pipeline. The result is put back on the clipboard and/or written to the "Output file", ready to paste back to the chatbot. While a search is running, the status area shows live progress as a percentage. Once finished, it reports how many files were read and how many searches matched, along with a rough token estimate.

### Undo & redo

#### Undo and redo applied Edit Blocks

Next to the status message, **Undo** and **Redo** buttons step backward and forward through your last 10 applied Edit Blocks (each **Execute** click that applies an edit block counts as one checkpoint). Undo restores every file touched by that Edit Block to its exact pre-apply state, including recreating a file the Edit Block deleted, or deleting one it created, and Redo reverses that. Both buttons are greyed out when there's nothing to step to. This history is separate from your regular per-file `Ctrl + Z` undo.

## Safety features

### Git & ignore-rule enforcement

#### ReptClip only touches the files tracked by Git

Anything your `.gitignore` files (at any depth) exclude is completely off-limits, for reading, searching, writing, creating, deleting, whatever. A `.reptclipignore` file (same syntax, works the same way) lets you exclude additional files on top of that, and a negation in it can only re-include files git does not ignore — unless you opt in to the override described below. So if anything does go wrong anyway, you can revert to the last commit.

#### Only files not excluded by the supported ignore sources are ever considered

Rules are layered the way git does: `$GIT_COMMON_DIR/info/exclude` (scoped to the repository root, including a linked worktree's common dir) first, then every `.gitignore` and `.reptclipignore` from the repository root down to each directory, with deeper files taking precedence and negation (`!pattern`) honoured per directory.

This applies even when the panel is opened on a subdirectory: the file walk itself starts from the real, symlink-resolved repository root (so a symlinked or junctioned parent still finds the repo above it), and rules are inherited from there. `core.ignorecase` is read from the repository's git config, or, if it isn't set, detected by probing the filesystem itself; symlinks are never followed during the walk, and a `.gitignore`/`.reptclipignore` that is itself a symlink is skipped, matching git's own behaviour.

Two git sources are deliberately **not** read: `core.excludesFile` and `include.path`. A file ignored only through one of those is still considered, so don't rely on a global excludes file alone.

#### An opt-in setting can let .reptclipignore reclaim git-ignored files

`reptclip.overrideGitignore` (per folder, off by default) makes a `.reptclipignore` negation (`!`) win over `.gitignore` at the same or a deeper directory, so a local config or a build artifact can be pulled into the context without editing `.gitignore`.

The usual git limits still apply: a negation cannot reach inside an excluded directory (`secrets/` plus `!secrets/public.txt` stays excluded; re-include the directory itself first, the way git's `/*`, `!/foo`, `/foo/*` recipe does), and a deeper `.gitignore` still beats a shallower negation.

The application file keeps the last word. Enabling the override never lets a `.gitignore` negation un-hide something `.reptclipignore` excludes — the setting only works in the other direction, from the application file to git.

A line that is only `!` is not a rule in either file, matching git (the `ignore` parser would otherwise treat it as "negate everything"). A line that starts with a space (` !`) is a pattern for a file whose name starts that way and is kept.

The setting is declared per folder, but the reads use the workspace configuration without a resource URI (the same way the extension's other settings are read), so in a multi-root window every folder uses the first folder's value.

The override is read-only. It changes what "Context" and `block-type: read` blocks may read; an Edit Block still cannot write a file the repository ignores.

#### .gitignore (or .reptclipignore) is a noise filter, not a secret filter

A `.env` or key file that isn't listed there is embedded verbatim and ends up in the chatbot and on the clipboard. Keep secrets ignored, or name them in **Files to exclude**. Opening the panel on a folder that git itself ignores gives an empty file list, since git wouldn't track files there either — unless the override below is on and a `.reptclipignore` negation re-includes it.

#### .git is always excluded, at any depth

Regardless of `.gitignore` content, `.git` is always excluded at any depth: not just a top-level `.git` folder, but a nested one too (e.g. inside a submodule).

ReptClip's own `.reptclip` state folder is treated the same way: it is never listed, searched, attached or read into the context, at any depth, and no ignore file can re-include it.

### Embedding & content safety

#### Every embedded file passes through one shared "embedding guard," with no way around it

Absolute paths, and paths resolving outside the project root, are rejected; a symlink inside the project pointing outside it (or to an ignored file, or into `.git`) is rejected based on where it actually resolves, not its lexical name.

This is the single chokepoint every file read passes through, so no individual feature and no hand-written path list can bypass it.

#### Oversized, binary, and non-UTF-8 files are skipped automatically

They are replaced by a descriptive placeholder in the output (limit: 1 MB; binaries detected via NUL-byte sniffing, legacy encodings rejected instead of pasted as ``). They still appear in the project info listing without a line count.

Up to 32 files are read, or line-counted, concurrently.

#### Embedded file content can't break out of its own code fence

Each file's fence is made one backtick longer than the longest backtick run already inside that file, so a file's own content can never prematurely close the section it's embedded in.

#### Read blocks use the same guarded pipeline as context generation

A `block-type: read` block uses the same `.gitignore` enforcement, size/binary guards, and Markdown builder as context generation, so there is no separate implementation for it to slip through. A `block-type: write` block is routed to the Search/Replace pipeline instead.

#### Outlines come from the editor's own language server

`outline <path>` asks VS Code for the file's symbol list (the same one the Outline view and breadcrumbs use) and prints it as one line per symbol: kind, qualified name, declaration line. Nothing is re-implemented per language, so every language with a working language server — TypeScript, Pylance, rust-analyzer, clangd — is covered the moment that server answers. If there is no server, the server is still starting, or it does not answer within about a second, the command returns the file's full text instead and says so at the top of the section: a block never fails just because an outline is unavailable. If the file changed between the outline and a later `read-lines`, that section carries a note, above the code, saying the line numbers may have moved.

#### Text that looks like a secret asks before it is copied

Context and `block-type: read` results are built from your project, and the clipboard is how they reach a chat. Before that copy, ReptClip scans the text it is about to send for common credential shapes: private-key blocks, AWS/GitHub/Slack/Stripe/Google/OpenAI-style tokens, JWTs and bearer tokens, connection URLs with a password, and `KEY=…` / `password: "…"` assignments whose value looks real.

If something matches, a dialog names the file and the kind of secret (never the value) and asks before copying. **Cancel** leaves the clipboard and the output file untouched. Placeholders such as `your-key`, `${TOKEN}` and `changeme` are ignored, and `reptclip.warnOnSecrets` turns the prompt off entirely.

The scan does not trust the fences to decide whether to look: every line is checked except a real section heading and the fence lines themselves, so an unbalanced fence in a custom AI instructions example cannot hide the file bodies after it. A `## comment` line inside a file body is content, not a heading, and is checked like any other line. Fences only decide which section a match is reported under; if that state is wrong, the match is still reported, under the previous section.

The scan is a heuristic, not a guarantee: it knows the shapes listed above, and a credential in an unusual format can still pass. It also errs toward silence: an unquoted YAML value (`password: abcd1234efgh5678`) and a bearer token without a digit are not flagged, and only values with a digit are treated as secrets.

### Search safety

#### Search patterns are sandboxed

A pattern shaped for catastrophic backtracking (e.g. `(a+)+`) is refused outright before it runs, and every search batch executes inside an isolated, time-boxed sandbox, so even an unexpected runaway pattern is forcibly stopped instead of freezing the editor.

Every match is also re-checked through the same embedding guard, re-validated as proper UTF-8, and dropped if its matched line contains a NUL byte.

#### A slow search gets a second chance before it fails

Rather than one uninterruptible call against the full 15-second bound, it's split into batches by combined file size, and only the current batch is held against however much of that bound is left.

If the deadline is reached, you're asked whether to continue; accepting doubles the remaining time and picks up from that same batch, keeping every earlier batch's results, while declining ends the search with the same error as before.

### Edit Block application safety

#### Execute reads the clipboard the instant you click

Execute acts on the entire block that was on the clipboard at that moment, including its `block-type` header, not on anything a later confirmation dialog might let you change in the meantime.

#### Applying an Edit Block is all-or-nothing

If any SEARCH block fails to validate (no match, not unique, edits a deleted file, etc.), the entire Edit Block isn't applied, and you get an error message stating the reason.

Deleting or moving ordinary files asks for confirmation first, and the dialog lists the affected paths (up to eight, then a count). Set **ReptClip: Confirm Destructive Operations** (`reptclip.confirmDestructiveOperations`) to `false` to silence this ordinary delete/move/rename confirmation; that setting controls only the dialog, so the preview described below still runs. If one of those files changes while confirmation is open, the whole diff is cancelled instead of applying a stale plan. The preview does not replace this dialog: when a delete or move is previewed, the dialog still asks after you approve the diff. A move into or out of an ignore file is always confirmed by the ignore-file dialog instead, and its contents are read after that dialog.

#### SEARCH blocks support fuzzy matching

They try an exact match first and only then fall back to tolerant matching: line-ending differences (CRLF/LF), trailing whitespace, shifted indentation, and tabs-vs-spaces.

A unique match is still required at every level. The number of fuzzy SEARCH blocks (did not match the file byte-for-byte) will be displayed.

### The edit Block is shown as a diff before it is applied

Every write block opens the prepared changes in VS Code's diff editor instead of writing them. The proposal is a virtual document, so nothing on disk changes until you press **Apply**; closing the diff tab discards it. While the preview is open the **Execute Block** button becomes **Apply**, and the status line says _Click "Apply" to accept the changes. Close the preview to discard._ The panel's **Apply** decides; when the panel is hidden, the status-bar entry opens the same decision, and there is no notification. An unanswered preview expires after five minutes.

If the editor cannot open the multi-file diff, only the first file is shown. If more than one file changes, a confirmation lists the files that were not shown and requires **Apply all** before anything is written. The delete/move confirmation always runs, whether every file was shown or only the first, so a file operation is never approved by the diff alone.

The first write block applied in a project also creates the `.reptclip` state folder, so its preview additionally shows the `.gitignore` change that adds the `.reptclip/` entry (or creates `.gitignore`). That entry is ReptClip's own housekeeping: it does not count towards the `auto` file limit, it does not trigger the ignore-file confirmation, it is not included in the applied summary, and Undo does not revert it. If `.gitignore` already ignores `.reptclip/`, nothing is added. Nothing is created or added when `reptclip.storeProjectState` is off.

If the diff cannot be opened at all, nothing is applied and the status says so; set `reptclip.previewBeforeApply` to `never` to apply without a preview.

Set **ReptClip: Preview Before Apply** (`reptclip.previewBeforeApply`) to `always` (the default) to review every write block, to `auto` to see the diff only for a fuzzy match, a delete or move, or a change to more than three files, or to `never` to apply immediately and rely on Undo.

### Dirty editor buffers win over the disk copy

If a file is open with unsaved changes, matching and the checkpoint use the buffer, so a block that only exists in the editor is found and the unrelated unsaved lines are kept.

Nothing is matched against a stale copy anymore.

#### If a file changes underneath while the Edit Block is being prepared

If you keep typing, or something else edits it, the apply aborts harmlessly instead of writing over stale content, with a message asking you to run **Execute** again.

This is checked more than once, right up to the moment of the final write.

#### An Edit Block can only write files that aren't gitignored

This is enforced by the exact same guard that governs reading, so whatever is off-limits for context (including `.gitignore` and `$GIT_DIR/info/exclude`) is off-limits for Edit Blocks too, including through a symlink or junction.

This has no override: if a path is ignored, writing it is refused outright.

### Text that looks like a secret asks before it is copied

Context and `block-type: read` results are built from your project, and the clipboard is how they reach a chat. Before that copy, ReptClip scans the text it is about to send for common credential shapes: private-key blocks, AWS/GitHub/Slack/Stripe/Google/OpenAI-style tokens, JWTs and bearer tokens, connection URLs with a password, and `KEY=…` / `password: "…"` assignments whose value looks real.

If something matches, a dialog names the file and the kind of secret (never the value) and asks before copying. **Cancel** leaves the clipboard and the output file untouched. Placeholders such as `your-key`, `${TOKEN}` and `changeme` are ignored. The prompt covers both destinations: the clipboard and a file written with `reptclip.outputFile`. `reptclip.warnOnSecrets` turns the prompt off for the user; a value supplied by a workspace can turn it on but never off.

The scan does not trust the fences to decide whether to look: every line is checked except a real section heading and the fence lines themselves, so an unbalanced fence in a custom AI instructions example cannot hide the file bodies after it. A `## comment` line inside a file body is content, not a heading, and is checked like any other line. Fences only decide which section a match is reported under; if that state is wrong, the match is still reported, under the previous section.

The scan is a heuristic, not a guarantee: it knows the shapes listed above, and a credential in an unusual format can still pass. It also errs toward silence: an unquoted YAML value (`password: abcd1234efgh5678`) and a bearer token without a digit are not flagged, and only values with a digit are treated as secrets.

### .git is always refused

At any depth, regardless of `.gitignore` content, `.git` is always refused. Git executes content from there (hooks, aliases, `core.fsmonitor`), so an Edit Block must never be able to write to it.

The `.reptclip` state folder is refused the same way (also through a symlink or junction), so a chatbot cannot tamper with the saved panel state or the "already applied" hash.

#### A Windows NTFS alternate-data-stream alias can't bypass a .gitignore rule

`.env::$DATA` refers to the same file as `.env`, so an Edit Block targeting that alias is checked against `.gitignore` as if it were the plain path.

#### Editing, creating, deleting, or moving a .gitignore or .reptclipignore file asks for confirmation first

This includes when it is reached through a symlink or junction. Since changing one can un-ignore something previously protected (like `.env`), ReptClip won't apply such a change silently; you'll see a dialog explaining the risk before it goes through.

A hard link cannot be used as a shortcut either: an Edit Block refuses to edit a file that has other hard-link names, because the write would silently change every one of them.

Undo and redo restore a state you already confirmed, so they do not ask again.

#### An Edit Block path must stay inside the workspace, even through symlinks and junctions

Edit Block paths are resolved with `fs.realpath` before anything is written, including dangling links, and resolved again immediately before the edit, so a directory swapped for a link while a dialog is open cannot carry the write outside.

Hard links are not followed as paths (they are one file under two names); instead, an Edit Block refuses to edit any existing file that has another hard-link name, so a link to `.git/config` or an ignored `.env` cannot be rewritten through an innocent-looking path.

#### Inserted lines follow the file's line endings

A single-line SEARCH used to leave LF lines inside a CRLF file; the replacement is now converted to whichever convention the matched region (or the file) uses.

#### A ======= line in the REPLACE half asks for confirmation

It usually means the parser read the second separator as the boundary and the intended SEARCH tail was folded into the replacement, so the Edit Block would change more than intended.

Split the block instead, or confirm to apply anyway.

#### The last applied Edit Block won't be silently re-applied

Clicking **Execute** with an edit block hashes the parsed SEARCH/REPLACE blocks and compares the hash against the last applied Edit Block.

That hash is stored per project in `.reptclip/last-applied.json` (only the most recent one is remembered), so the check still holds after restarting VS Code. With `reptclip.storeProjectState` turned off, it is remembered only until VS Code reloads.

When it matches, a confirmation dialog asks before re-applying, which you can accept to bypass the guard.

#### Every change lands as one atomic edit

All creates, edits, and deletions in an Edit Block are committed together as a single VS Code workspace edit, so you never end up with only some of the files updated.

### Undo & redo safety

#### Apply, Undo, and Redo can't interleave

All three are queued behind the same per-project lock (keyed to the repository root), so two clicks, or an apply racing an undo, can never partially overlap and silently drop one of the edits.

The queue and history live in the current VS Code window; a second window on the same folder keeps its own.

#### Undo and Redo check for changes you'd lose first

If a touched file has changed on disk since the checkpoint was recorded (edited elsewhere, or by another tool), you're warned before it gets overwritten, and declining leaves the checkpoint untouched so you can retry later.

Dirty, unsaved editor buffers are also taken into account, the same way **Execute** does.

#### A failed Undo or Redo doesn't cost you the checkpoint

If something goes wrong partway through, the checkpoint is put back onto its stack before the error surfaces, so you can simply try again without losing history.

#### Applying a new Edit Block clears the redo stack

This works the same way it would in any other editor: once you make a new change, the old "redo" path no longer applies.

## UI

The UI consists of the following sections:

- **Checkboxes:**
  - **AI instructions:** Turn this on so the chatbot will know that you are using ReptClip and respond accordingly.
  - **Project info:** The relative paths to the project files, along with a line count.
  - **Files:** Includes attatched files (continue reading to learn how to attach files!)

- **Text boxes:**
  - **Files to attach:** Specify which files you want to include in the context. Enter relative file paths or glob patterns to match multiple files. Syntax highlighting and suggestions are supported! Press Enter to copy only the matched files, or click "Initial Context" for the full initial context with those files attached.
  - **Files to exclude (hidden by default):** Specify which files to exclude from the attached files. Enable it with the `reptclip.showExcludeField` setting.

- **Status:** Displays status messages and errors, like the number of files attached or in the project info, rough token count, etc.

- **Buttons:**
  - **Initial Context:** Clicking this button copies the project context to your clipboard.
  - **Execute Block:** Reads the entire block from your clipboard, including its `block-type: read` or `block-type: write` header, and routes the body through the corresponding pipeline. Read results are copied to the clipboard and/or written to the output file; write blocks apply their changes.
  - **Button with a counterclockwise arrow icon:** Undoes the last Edit Block (supports up to the last 10 Edit Blocks).
  - **Button with a clockwise arrow icon:** Redoes the last undone Edit Block.

The "Initial Context" button turns to "Context" and "Execute Block" button turns to "Execute" when you dock ReptClip in the sidebar to save space.

## Settings

Open VS Code's Settings (`Ctrl+,` / `Cmd+,`) and search for **"ReptClip"** to configure the extension.

The `default…` settings configure the default panel state used for any project that hasn't been opened in the panel yet (i.e. has no saved state in its `.reptclip` folder). Once a project has been used with the panel, its saved state takes over and these settings no longer apply to it. With `reptclip.storeProjectState` turned off nothing is saved, so they apply again every time VS Code reloads. The other settings (clipboard, output file, exclude field visibility, secrets warning, AI instructions, project instructions, search, and ignore handling) apply at all times.

| Setting                                | Default   | Description                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reptclip.defaultAttach`               | `""`      | Default value for the **Files to attach** field.                                                                                                                                                                                                                                                                                                                            |
| `reptclip.defaultExclude`              | `""`      | Default value for the **Files to exclude** field.                                                                                                                                                                                                                                                                                                                           |
| `reptclip.showExcludeField`            | `false`   | Show the **Files to exclude** text area in the panel.                                                                                                                                                                                                                                                                                                                       |
| `reptclip.defaultProjectStructure`     | `true`    | Whether the **Project info** section is checked by default.                                                                                                                                                                                                                                                                                                                 |
| `reptclip.defaultDiffFormat`           | `true`    | Whether the **AI instructions** section is checked by default.                                                                                                                                                                                                                                                                                                              |
| `reptclip.defaultFiles`                | `false`   | Whether the **Files** section is checked by default.                                                                                                                                                                                                                                                                                                                        |
| `reptclip.storeProjectState`           | `true`    | Remember the panel's checkboxes and file patterns, the hash of the last applied diff, and the undo/redo checkpoint stacks, per project in a `.reptclip` folder (created by running **ReptClip: Initialize Project** from the Command Palette, which also adds `.reptclip/` to `.gitignore`). When off, nothing is saved or read and state lasts only until VS Code reloads. |
| `reptclip.includeProjectInstructions`  | `true`    | Include project-root `REPTCLIP.md` content under **Project specific instructions from user** when **Project info** is enabled.                                                                                                                                                                                                                                              |
| `reptclip.includePromptSection`        | `true`    | Include the empty **Prompt** section at the end of the generated context.                                                                                                                                                                                                                                                                                                   |
| `reptclip.copyToClipboard`             | `true`    | Copy the generated context to the clipboard when **Context** or **Execute** runs.                                                                                                                                                                                                                                                                                           |
| `reptclip.outputFile`                  | `""`      | Path to also write the generated context to, e.g. `out.md`. Relative paths resolve against the workspace; a path outside it is allowed only when set in user settings, never by a workspace. Empty disables the file write.                                                                                                                                                 |
| `reptclip.showLineCounts`              | `true`    | Show each file's raw line count in the **Project info** section.                                                                                                                                                                                                                                                                                                            |
| `reptclip.warnOnSecrets`               | `true`    | Ask before copying or writing text that looks like it contains a credential. A workspace value can turn this on, not off.                                                                                                                                                                                                                                                   |
| `reptclip.aiInstructions`              | `""`      | Markdown that replaces the built-in **AI instructions** section; empty uses the default.                                                                                                                                                                                                                                                                                    |
| `reptclip.additionalAiInstructions`    | `""`      | Markdown shown under **AI instructions from the user** when **AI instructions** is enabled; empty omits the subsection.                                                                                                                                                                                                                                                     |
| `reptclip.searchBatchSize`             | `4194304` | Target combined file size in bytes for each `grep` search batch.                                                                                                                                                                                                                                                                                                            |
| `reptclip.searchTimeout`               | `15000`   | Overall wall-clock timeout in milliseconds for one `grep` search.                                                                                                                                                                                                                                                                                                           |
| `reptclip.overrideGitignore`           | `false`   | Let `.reptclipignore` negations (`!`) re-include git-ignored files. Reads only.                                                                                                                                                                                                                                                                                             |
| `reptclip.aiInstructionsLineThreshold` | `500`     | Line-count threshold used by the built-in AI instructions to recommend `outline` instead of `cat`. Custom Markdown overrides this setting.                                                                                                                                                                                                                                  |
| `reptclip.previewBeforeApply`          | `always`  | Show a before/after diff before writing: `always` (default), `auto` (fuzzy, delete/move, >3 files), or `never`.                                                                                                                                                                                                                                                             |

## Frequently Asked Questions (FAQs)

**Q: Why can't I see the ReptClip tab in the bottom panel?**

**A:** If there's not enough space to display all panel tabs, ReptClip may be hidden under the `...` menu. To keep it easily accessible, simply drag its tab to the beginning of the list. You can open the bottom panel using ``Ctrl + ` ``.

## A little behind-the-scenes

The video demos you see above were captured, edited, and exported using [GiffyPy](https://github.com/effessdev/GiffyPy), an all-in-one screen recording and video editing tool that I built myself, specifically for GitHub READMEs! Feel free to check it out!

The screenshots above have GitHub-like borders. I added them using this website I built:

- [Live website](https://effessdev.github.io/readme-img-border)
- [GitHub repo](https://github.com/effessdev/readme-img-border)
