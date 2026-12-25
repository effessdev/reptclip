<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# <img width="32" height="32" alt="ReptClip icon" src="https://github.com/user-attachments/assets/d41b89fc-0330-4b28-8178-3f1bcacb2c11" /> ReptClip

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-Marketplace-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=effessdev.reptclip-for-vscode)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-Registry-purple)](https://open-vsx.org/extension/effessdev/reptclip-for-vscode)

Paste your project as clean Markdown context into any free Chatbot, and let ReptClip watch for read requests or apply generated edits. [Read the docs](https://effessdev.github.io/reptclip/)

<img width="1920" alt="Applying changes with ReptClip" src="https://github.com/user-attachments/assets/f21dfb4c-8186-4a14-8de4-68610f0a1f4e" />

<!-- START_REPTCLIP_DOCUMENTATION -->

# Getting started

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code.

## Step 1: Click the "Initial Context" button

This copies the initial context to the clipboard, and automatically starts watching the clipboard. By default, the initial context contains:

1. **AI instructions**: Rules the chatbot must follow.
2. **Project structure**: The project root directory name and relative file paths.

## Step 2: Paste it into your chatbot, type the prompt, and hit Send

The chatbot will give you a single code block.

## Step 3: Run the code block

There are two types of blocks:

1. **Read Blocks (starts with `block-type: read`)**: Reads files fully or partially, outline files, and perform searches.
2. **Write Blocks (starts with `block-type: write`)**: To Edit, create, delete, move, or rename files.

Copy the code block to run it. ReptClip will automatically read it from the clipboard, runs it, and puts the output back to the clipboard. Paste it back to continue chatting.

Write Blocks can be reviewed and modified before applying, and Undo and Redo are available for applied changes. Click **Stop** to pause clipboard watching.

## Step 4: ReptClip Paste Assist (Optional, Highly Recommended)

[ReptClip Paste Assist](https://github.com/effessdev/reptclip-paste-assist) browser extension detects ReptClip output on your clipboard and automatically pastes and submits it on supported chatbot sites.

**Before:**

1. Copy the code block
2. Click the message box
3. Press Ctrl+V
4. Press Enter

**After:**

1. Copy the code block

No extra configuration required, just installing is enough.

## Official documentation website

If you are reading this from the README, please go to [effessdev.github.io/reptclip](https://effessdev.github.io/reptclip/) for a much better experience.

## Other key features

1. **Zero dependencies:** not even Git
2. **`.gitignore` aware:** the chatbot cannot read/write to ignored files, and more files can be ignored using `.reptclipignore`
3. **Customizable AI instructions:** via settings and `REPTCLIP.md`
4. **Skills:** Add custom skills in a `.agent` folder
5. **Responsive UI:** works on the panel, sidebar, below the explorer, etc.
6. **Undo/redo:** for edit blocks
7. **Strict and Lazy modes:** Lazy mode means fewer rounds, but more wasted tokens.
8. **Persistent UI state:** run the initialize command from the command palette to store data in a `.reptclip` folder
9. **Attach files:** Toggle the "Files" checkbox to show inputs with live suggestions and syntax highlighting
10. **Saftey:** project boundary and link guards, embedding guard, secret scanning, etc.

Continue reading to learn more about these features and others.

# The status line

The status line reports what ReptClip is doing and what it produced:

- **Before an action:** it starts with instructions for copying the initial context, or is blank after a completed preview or another action that has already cleared it.
- **While an action is running:** "Working…" or "Copying files…" indicates generation or file copying, "Undoing…" or "Redoing…" indicates history changes, and searches show live text or a percentage such as `Searching… 42%`.
- **After Initial Context or a read block:** it names the destination (clipboard, output file, both, or neither), the number of attached files, the number of searches run and results found, the number of files in Project struct, and a rough token estimate. For example: `Context copied to clipboard. 3 file(s) attached, 12 search(es) run, 5 result(s) found. 12 file(s) in Project struct. ~1.2K token(s).`
- **After copying with Enter in the Files fields:** it says that only the matched files were copied, followed by the file count and rough token estimate. It does not include Project struct or AI instructions.
- **After an Write Block:** it reports the outcome, such as modified, created, deleted, and fuzzy-match counts, whether the summary was copied to the clipboard, or that the diff was already applied. "Not applied" and "Cancelled" outcomes explain when no files were changed.
- **While a Write Block preview is open:** it asks you to click **Apply** and explains that closing the preview discards the changes.
- **After Undo or Redo:** it reports `Undone:` or `Redone:` with the number of modified, created, and deleted files. The line stays informative if there is nothing to undo or redo.
- **For failures and refusals:** the line is marked as an error and explains the reason, including clipboard/output-file failures, invalid blocks, secret-copy cancellation, conflicts, an apply already in progress, or a preview that could not be opened.

The status is an activity and result summary; it is not a notification replacement. For example, a copy or write failure is included in the status message, and an open preview is handled from the panel or VS Code status-bar entry rather than by a notification.

# Generating the initial context

The generated context has the following sections:

- **AI instructions:**
  - **AI instructions from ReptClip:** defines how to generate Read and Write blocks and other ReptClip tool-specific info. It also explains the "Project structure" section and how to use skills.
  - **AI instructions from the user:** added via the `reptclip.additionalAiInstructions` setting. Omitted when that setting is empty. Headings are lowered to preserve hirearchy.
  - **Project-specific instructions from user:** Content of `REPTCLIP.md`, when present. `REPTCLIP.md` supports `@path/to/file.md` references relative to the project root. Headings are lowered to preserve hirearchy.
  - **Skills:** Skills found in `.agent/skills/<name>/SKILL.md`.
- **Project struct:**
  1. The project root directory name.
  2. A list of the relative file paths of all un-ignored files in the project.
- **Attached files:** along with their relative paths.

Example generated context:

````markdown
# Initial context

## AI instructions

### AI instructions from ReptClip

[Skipped here due to large length]
[It will be included in the actual context]

### AI instructions from the user

[Content of `reptclip.additionalAiInstructions`]
[Shown only when the setting is not empty]

### Project specific instructions from user

These are instructions specific to this project only, specified by the user. The content comes from REPTCLIP.md, with headings lowered to preserve the hierarchy.

[Content of REPTCLIP.md]

### Skills

[A list of skills]

## Project structure

### Project root directory name

reptclip

### Un-ignored files in the project

```
.gitignore (12)
AGENTS.md (9)
media/icon.png
src/main.py (387)
```

## Attached files

### AGENTS.md

```
Do not make mistakes.
```

# Prompt
````

You can type your prompt in the `# Prompt` section.

To view the full contents of the "AI instructions" section, see `src/core/context/ai-instructions.md`.

# Customizing the instructions

Three sources let you feed your own instructions into the context: a `REPTCLIP.md` file, skills, and a VS Code setting.

## Project instructions via REPTCLIP.md

Create a `REPTCLIP.md` file in the project root to include persistent project instructions in the generated initial context. ReptClip adds the file under `## Project specific instructions from user` inside `# AI instructions`, with all headings normalized to preserve the hierarchy. Nested `REPTCLIP.md` files are not included.

This feature is enabled by default with `reptclip.includeProjectInstructions`. It requires the **AI instructions** checkbox to be enabled — with AI instructions off, the `REPTCLIP.md` section is omitted.

To create it quickly, run **ReptClip: Create REPTCLIP.md** from the Command Palette. ReptClip creates `REPTCLIP.md` in the project root with the project directory name as a level-one heading and a placeholder instruction. Running the command when `REPTCLIP.md` already exists opens the existing file instead of overwriting it.

## Skills via .agent/skills

A skill is a reusable set of instructions the chatbot reads only when the task needs it. Create one folder per skill, each with a `SKILL.md`:

```
.agent/skills/release-notes/SKILL.md
```

```markdown
---
name: release-notes
description: Use when writing a changelog entry or release notes.
---

# Release notes

Steps and conventions the chatbot should follow...
```

The initial context lists each skill under `## Skills` inside `# AI instructions`. The section shows the name, applicable description and `SKILL.md` path for each skill. How to use them is explained once, under `# Using skills` in the AI instructions from ReptClip, which tells the chatbot to read a matching skill with `cat` before starting, follow it, and not read skills that do not apply. That subsection appears only when the project has skills. If `reptclip.aiInstructions` replaces the built-in instructions, the explanation stays in the Skills section itself. The body of `SKILL.md` is not included in the initial context.

- `name` and `description` are optional. A missing `name` falls back to the folder name, and a missing `description` to the first line of text in the file. Long descriptions are shortened to 400 characters.
- Only `.agent/skills/<name>/SKILL.md` is recognized. Other files in a skill folder are not listed, but the chatbot can read them like any other un-ignored file.
- Skills excluded by `.gitignore` or `.reptclipignore` are never listed, and the chatbot cannot read them.
- Skills are listed only when **AI instructions** is enabled. The instruction for reading them is added only when the project has skills, so projects without skills add nothing to the context.

This feature is enabled by default with `reptclip.includeSkills`.

To create a skill quickly, run **ReptClip: Create Skill** from the Command Palette. Enter a folder name, and ReptClip creates `.agent/skills/<name>/SKILL.md` with placeholder frontmatter and instructions, then opens it for editing. Running the command with an existing skill name opens the existing file instead of overwriting it.

## Your own AI instructions

Set `reptclip.additionalAiInstructions` in VS Code settings to append your own Markdown under `## AI instructions from the user`, inside `# AI instructions`. Leave the setting empty to omit that subsection. (To replace the built-in instructions entirely instead of appending, use `reptclip.aiInstructions`.)

ReptClip lowers all headings outside code fences until the highest heading is level 3. If the additional instructions contain at least one level 1 ATX heading (`# Heading`), ReptClip lowers every heading outside code fences by one level before adding it to the context. For example, `# Rules` becomes `## Rules` and `## Details` becomes `# Details`. Headings already inside code fences are unchanged.

This custom section is omitted when the **AI instructions** checkbox is disabled.

# Context detail modes

The small dropdown button on the left of **Initial Context** sets how much the chatbot is encouraged to read per round. It shows the current mode as a letter: **S**, **N** or **L**.

| Mode       | What it does                                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Strict** | Minimal Read Blocks. The chatbot reads only files that clearly match the task, uses `cat` only for files up to 50 lines, and splits a task when its Write Block would reach about 200 lines. Higher accuracy, more copy-paste rounds.                                    |
| **Normal** | The default. Standard Read Blocks that balance accuracy and copy-paste rounds. Files up to 250 lines are read with `cat`, and a task is split when its Write Block would reach about 500 lines.                                                                          |
| **Lazy**   | Broader Read Blocks. The chatbot reads every file that might be related with `cat` (up to 1000 lines each) and splits a task only when its Write Block would reach about 1000 lines. Fewer copy-paste rounds, but the chatbot may lose focus on long chats or big tasks. |

The mode changes two things in the initial context:

- **The `## Workflow` section of AI instructions.** It is a numbered list of steps that is the same in every mode, except for two thresholds: when to split a task (about 200, 500 or 1000 lines of Write Block for Strict, Normal and Lazy) and how long a file may be and still be read fully with `cat` (50, 250 or 1000 lines). The rest of the built-in AI instructions is identical in every mode. If you replace the built-in instructions with `reptclip.aiInstructions`, there is no built-in Workflow, so the mode has no effect on it.
- **The file listing limit.** When the **Un-ignored files in the project** listing is estimated to exceed the limit, it collapses to the entries directly in the project root, with folders shown as `<name>/ (<file count>)`. Strict and Normal use `reptclip.fileListTokenLimit` (default 1000 tokens). Lazy uses `reptclip.lazyModeFileListTokenLimit` (default 5000 tokens), so larger projects keep their full listing.

The chosen mode is saved per project in `.reptclip/ui-state.json` together with the other panel settings, and restored when you come back. For a project with no saved state, `reptclip.defaultRunMode` decides the starting mode. Pressing Enter in the attach field copies only the matched files, so it ignores the mode.

# Attaching files

Turn on the **Files** checkbox to show the inputs to attach files. Enter the relative path to the file you want to attach, or type a glob pattern to match multiple files (e.g., `**/*.py` matches all Python files).

## Excluding files

Enable the `reptclip.showExcludeField` setting to show a "Files to exclude from attached files" textarea. The files that match this textarea are removed from the attached files.

## Granular control over file order

**Order is preserved and the last match wins.** Patterns are applied in the order you typed them, and when a file matches more than one attach pattern, the _last_ matching pattern decides where it lands in the output. For example:

- **Files to attach:** `AGENTS.md **/*.py src/*.py src/main.py`
- **Files to exclude:** `src/secret.py src/tests/**`

This gives the following order:

1. `AGENTS.md`
2. All other Python files (those not matched by a later, more specific pattern)
3. Python files directly in the `src/` folder (from `src/*.py`)
4. `src/main.py`

`src/secret.py` and all files in the `src/tests/` folder are not attached.

<a id="suggestions"></a>

## Live suggestions and syntax highlighting

Both "Files to include" and "Files to exclude" text areas get **live suggestion dropdowns** and **syntax highlighting**: a pattern in "Files to attach" turns **green** once it matches at least one file and **yellow** if it matches none, while in "Files to exclude" green means it matches at least one _attached_ file.

While the suggestion dropdown is open, Enter/Tab _accepts_ the highlighted file instead, and `Shift + Enter` always inserts a newline.

## Enter copies only the matched files

Press Enter in either text area to copy just the files they match, without reaching for a button. Unlike the "Initial Context" button, this copies **only** the attached files: no AI instructions, no project-specific instructions, and no project info.

**Use this mid-conversation**, when you just need to hand the model one or two more files and don't want to resend instructions or project info it already has, or re-copy the whole context just to add a file.

The output is a `# Attached files` heading followed by one `## <path>` section per file, then an empty `# Prompt` section to type into.

- **Status line:** it says that only the files were copied, followed by the number of files and a rough token estimate, e.g. `Files copied to clipboard (files only: no AI instructions or project info). 3 file(s), ~1.2K token(s).`
- **Nothing matches:** you get an error and your clipboard is left untouched, so an empty box never overwrites what you had copied.

# Running blocks

<a id="block-parsing"></a>

## What blocks accept

Execute accepts either a plain block or one wrapped in a Markdown code fence:

- The fence may use 3 or more backticks or tildes and an arbitrary info string; the body remains unchanged.
- Headers tolerate decoration such as bold, inline code, list markers, or blockquotes.
- `read`/`write` matching is case-insensitive: `block-type: read`, `BLOCK-TYPE: READ`, and mixed-case variants are all accepted.
- Multiple pasted blocks and incomplete or mismatched fences are rejected.

<a id="read-blocks"></a>

## Read blocks: letting the chatbot see more context

If the chatbot needs to see more of the project mid-conversation — whether that's reading a few more files in full, asking for a file's outline before reading parts of it, peeking at specific line ranges, or searching for something — it writes a `block-type: read` block as part of its reply, following the rules baked into the "AI instructions" section.

Click **Start** once to enable clipboard watching (clicking "Initial Context" automatically starts it), then copy the entire block, including its header. ReptClip validates the block up front (so a bad path or unsupported option is reported before anything runs), then routes its body through the cat/outline/grep/read-lines/ls pipeline. The result is put back on the clipboard and/or written to the "Output file", ready to paste back to the chatbot.

While a search is running, the status area shows live progress as a percentage. Once finished, it reports how many files were read and how many searches matched, along with a rough token estimate. Clipboard contents already present when you start watching are ignored.

**Outlines come from the editor's own language server.** `outline <path>` asks VS Code for the file's symbol list (the same one the Outline view and breadcrumbs use) and prints it as one line per symbol: kind, qualified name, declaration line. Nothing is re-implemented per language, so every language with a working language server — TypeScript, Pylance, rust-analyzer, clangd — is covered the moment that server answers. If there is no server, the server is still starting, or it does not answer within about a second, the command returns the file's full text instead and says so at the top of the section: a block never fails just because an outline is unavailable. If the file changed between the outline and a later `read-lines`, that section carries a note, above the code, saying the line numbers may have moved.

**Listing folders with `ls`.** `ls [-R] [path]` lists the un-ignored files and folders in a directory (the project root when no path is given), so the chatbot can explore the project without guessing paths. Without `-R`, each entry is a project-relative path on its own line: files show their raw line count, like `main.py (120)`, and folders end in `/` and show how many files they contain, like `src/ (14)`. With `-R`, the output is a flat list of every file below the directory, again with line counts; folders are not listed. `ls` is built on the same scanner as the project-info listing, so it follows the same rules as every other read: files excluded by `.gitignore` or `.reptclipignore` never appear, `.git` and `.reptclip` are hidden, symlinks are not followed, and listing an ignored path fails exactly like a missing one. Quote a path that contains spaces; only one path is accepted.

Read blocks are subject to all the guarantees in safe reads and searches.

Example read block:

```bash
block-type: read

outline src/core/engine.ts
read-lines src/main.py 10 25
grep -n "TODO" src
ls tests
ls -R docs
```

<a id="edit-blocks"></a>

## Write blocks: applying changes

When clipboard watching is started and a `block-type: write` block is copied, ReptClip sends its body through the Search/Replace pipeline and applies the changes to your files. The changes can edit, create, delete, move, and rename files in your project.

Every apply is validated, previewed, and checkpointed.

**Partial apply: one bad command doesn't cancel the rest.** If a command in the block can't be applied, ReptClip skips it, applies every other command, and tells you about the skipped ones. This is on by default; turn it off with `reptclip.collectFailedCommands`. A command is skipped when its own content is the problem: a SEARCH that finds no match, a delete, move or clear on a file that is missing or conflicts, or an edit to a file the same block already deleted. Safety refusals still cancel the whole block, and if every command fails, nothing is applied.

- **Clipboard:** after applying, the summary lists each skipped command with its file, the reason it failed and its original text, under a line like `2 commands failed and were skipped. Paste this back so they can be corrected:`. Paste it into your chatbot and it can regenerate just those commands.
- **Status line:** it only shows a count, e.g. `2 commands could not be applied — copy the clipboard and paste it back to fix them.`
- **Preview:** while you review the diff, the status-bar entry and its tooltip show how many commands failed. The preview shows only the commands that will be applied, and a skipped delete or move is not counted in the destructive-operation confirmation.

Example write block:

```
block-type: write

src/main.py
<<< SEARCH
def greet():
    print("Hello")
===
def greet(name):
    print(f"Hello, {name}")
>>> REPLACE

docs/NOTES.md
<<< SEARCH
===
# Notes

This file did not exist before this Write Block created it.
>>> REPLACE

old-notes.txt
delete

draft.md
to
docs/draft.md
```

# Writing output to a file

Specify a relative or absolute path in `reptclip.outputFile` (for example, `out.md`) to write generated output to a file. An empty value disables file output.

- **Path resolution:** Relative paths resolve against the workspace root.
- **Security restriction:** A path outside the workspace is honored only when configured in user settings; a workspace setting can only write inside the project.
- **File-only output:** `reptclip.copyToClipboard` is enabled by default. Turn it off if you want output written exclusively to the file instead of also copying it to the clipboard.

# Undo and redo

Next to the status message, **Undo** and **Redo** step backward and forward through up to **10** checkpoints per project. Each checkpoint corresponds to a Write Block that modifies, creates, or deletes at least one file.

- **Undo** restores files to their pre-apply state, recreating deleted files and removing newly created ones.
- **Redo** reverses the undo operation.
- The buttons disable when there is nothing to step to.
- This history is separate from per-file `Ctrl + Z` / `Cmd + Z`.

## Stack behavior

- Applying a new Write Block clears the Redo stack. No-op blocks do not clear it.
- Partial failures that occur after an edit still keep a recovery checkpoint.
- Hiding or reopening the panel preserves the current session's stacks.

## Conflict prompts and duplicate-apply guard

If files were modified outside ReptClip or conflict with open buffers, a confirmation dialog warns before overwriting. Cancelling leaves the checkpoint intact.

Undoing a checkpoint clears the duplicate-apply guard for that diff; Redo restores it.

## Persistence

| `reptclip.storeProjectState` | Behavior                                                                                                                                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Enabled (default)**        | History stays in memory until `.reptclip` exists—created via **ReptClip: Initialize Project** (which adds `.reptclip/` to `.gitignore`) or when a Write Block prepares the folder—then persists to `.reptclip/undo-redo.json` across restarts. |
| **Disabled**                 | History lasts only for the current VS Code session.                                                                                                                                                                                            |

# Persisting project state: the .reptclip folder

**Run "ReptClip: Initialize Project" from the command palette to turn this on.** It creates a `.reptclip` folder in your project root and adds it to `.gitignore`. The first Write Block you apply in a project also creates the folder automatically.

Once initialized, this folder stores exactly three files — your UI state and project state, project-wise:

- `ui-state.json`: the panel's checkboxes, context detail mode and file patterns
- `last-applied.json`: the hash of the last applied diff (the "already applied" guard)
- `undo-redo.json`: the undo/redo checkpoint stacks

So, everything is right where you left it when you come back.

A few things to know:

- The folder is hidden from the chatbot, just like `.git`: never read into context, never touched by a write block.
- If you don't initialize, your settings still work during the session, but nothing is saved, and you lose undo/redo history as soon as VS Code reloads.
- To disable this entirely, turn off `reptclip.storeProjectState`. Simply not initializing the project has the same effect — this setting is for when you already have a `.reptclip` folder in your project and want to make sure ReptClip never touches it.

# Opt-in: letting .reptclipignore reclaim git-ignored files

`reptclip.overrideGitignore` (per folder, off by default) makes a `.reptclipignore` negation (`!`) win over `.gitignore` at the same or a deeper directory, so a local config or a build artifact can be pulled into the context without editing `.gitignore`.

The usual git limits still apply:

- A negation cannot reach inside an excluded directory (`secrets/` plus `!secrets/public.txt` stays excluded; re-include the directory itself first, the way git's `/*`, `!/foo`, `/foo/*` recipe does).
- A deeper `.gitignore` still beats a shallower negation.
- The application file keeps the last word: enabling the override never lets a `.gitignore` negation un-hide something `.reptclipignore` excludes — the setting only works in the other direction, from the application file to git.
- A line that is only `!` is not a rule in either file, matching git (the `ignore` parser would otherwise treat it as "negate everything"). A line that starts with a space (` !`) is a pattern for a file whose name starts that way and is kept.

Two caveats:

- The setting is declared per folder, but the reads use the workspace configuration without a resource URI (the same way the extension's other settings are read), so in a multi-root window every folder uses the first folder's value.
- The override is read-only. It changes what "Context" and `block-type: read` blocks may read; an Write Block still cannot write a file the repository ignores.

<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip MCP server

ReptClip can run an [MCP](https://modelcontextprotocol.io) server so that an AI
tool reads and (if you allow it) edits your project directly, without copying
blocks through the clipboard. It is **off by default**.

## Quick start

1. Open your project in VS Code.
2. Click **MCP: off** in the VS Code status bar and choose **Turn MCP on**.
3. Click the status-bar item again, choose **Connect AI tool**, and pick your tool. This also starts the server if needed.

| Tool                                                          | What happens                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Chatbot website (like Claude.ai or chatgpt.com)               | Make the port public in VS Code and get a URL to add                            |
| Claude Desktop                                                | Its config file is updated for you (needs Node.js 18+). Quit and reopen the app |
| Another tool                                                   | The config is copied; paste it into that tool's MCP settings                    |

See [Web apps](#web-apps) before connecting a website.

Automatic setup changes only the `reptclip` entry, backs the file up as
`<name>.reptclip-backup`, and leaves a file it cannot parse untouched. The same
setup is available as **ReptClip: Connect AI Tool (MCP)**.

To set a tool up by hand, run **ReptClip: Copy MCP Client Config**.

Click the **MCP: on/off** status-bar item to connect a tool, copy its config,
start or stop the server, or replace the token.

| Client kind                                     | Choose                    | Needs                            |
| ----------------------------------------------- | ------------------------- | -------------------------------- |
| Desktop apps that start a local program         | **Stdio**                 | Node.js 18 or newer on your PATH |
| Editors and tools that accept a URL and headers | **HTTP**                  | nothing else                     |
| Web chat apps                                   | see [Web apps](#web-apps) | a tunnel you run                 |

Config file layouts differ between clients. The copied JSON uses the common
`mcpServers` shape; adjust the outer keys if your client documents another.

## Connection guides

Start with **MCP: off** in the status bar, then choose **Connect AI tool**.

### Claude Desktop app

1. Install the app from claude.ai/download, open it once and sign in.
2. **Connect AI tool** → **Claude Desktop app** → allow editing if you want it.
3. Quit Claude completely (tray icon → Quit) and open it again.
4. Ask: "List my project files with reptclip."

If VS Code says the app was not found, the app has not been opened yet, or this
window is remote (WSL, SSH). Use **Another tool (copy config)** instead.

### Chatbot website (like Claude.ai or chatgpt.com)

Nothing to install, but the project becomes reachable from the internet.

1. **Connect AI tool** → **Connect to a chatbot website (like Claude.ai or
   chatgpt.com)**.
2. In the **Ports** tab: **Forward a Port** → `39277` → right-click it → **Port
   Visibility → Public**. Paste the forwarded address when asked.
3. The MCP URL is copied. In your chatbot, add a custom MCP connector/server,
   paste the URL, and choose **no authentication**.
   If you already added the same URL, you do not need to add it again. Update
   the connector only if the public tunnel URL changes or you reset the MCP
   access token. It works while the MCP server and port forwarding are active.
4. When finished, stop forwarding and run **Reset MCP Access Token**.

The same URL setup works with other chatbot websites that support MCP over
Streamable HTTP and accept a URL without separate authentication. Some plans
do not offer custom connectors; see [Web apps](#web-apps).

### Cursor or any other tool

Choose **Another tool (copy config)** in **Connect AI tool**, or run
**ReptClip: Copy MCP Client Config**. For Cursor, choose **HTTP** and paste the
copied config into Cursor's MCP settings. Other tools can use **Stdio** or
**HTTP**, depending on what they support.

### Editing

Editing is off until you allow it in **Connect AI tool** or turn on
`reptclip.mcp.allowWrites`. Each change then opens as a diff in VS Code: click
**Apply** in the notification. The AI tool waits for you, so reconnect it after
turning editing on and keep an eye on VS Code.

You can also type into the proposed side of the diff before you click Apply. The
AI tool is told that you changed it, so it reads the file again before editing
further. Unlike clipboard-watched Write Blocks, a failed edit is not skipped
(`reptclip.collectFailedCommands` does not apply here): the whole change is
refused and the AI is told why, so it can try again.

## Tools

| Tool               | What it does                                                               |
| ------------------ | -------------------------------------------------------------------------- |
| `project_overview` | File tree with line counts, `REPTCLIP.md` instructions, skills             |
| `list_files`       | Files and folders, optionally recursive                                    |
| `read_file`        | A whole file or a line range                                               |
| `outline_file`     | Symbols with line numbers                                                  |
| `search`           | Regular expression or plain text search                                    |
| `apply_changes`    | Search/Replace edits, create, delete, move. Only listed when writes are on |

Results longer than 200,000 characters are cut, with a note saying so.

## Safety

- **Local only.** The server listens on `127.0.0.1`.
- **Token.** Every request needs a random 256-bit token, kept in VS Code's
  secret storage. **Reset access token** replaces it but does not update client
  settings; update the URL or config in each AI tool afterward.
- **Web pages are refused.** Requests with an unknown `Host` or `Origin` header
  are rejected, which blocks DNS rebinding.
- **Same file rules as the panel.** Files excluded by `.gitignore` or
  `.reptclipignore`, `.git`, `.reptclip` and paths outside the project are
  unreachable. The exception is `reptclip.overrideGitignore`: when it is on, a
  `.reptclipignore` negation can make a Git-ignored file readable over MCP, as
  in the panel. `.git`, `.reptclip` and paths outside the project stay blocked
  either way.
- **Secrets.** Text that looks like a credential is only sent after you allow it
  (`reptclip.warnOnSecrets`).
- **Read-only until you say otherwise** (`reptclip.mcp.allowWrites`).
  **Connect AI tool** asks whether to allow editing, and turns on
  `reptclip.mcp.requireApproval` when you say yes. A diff that nobody answers
  within 10 minutes is dropped.
- **You approve changes.** With `reptclip.mcp.requireApproval` (default), each
  change opens as a diff. Click **Apply** or **Reject** in the notification, or close
  the diff to reject. Deletes, moves and ignore-file edits ask once more.
- **Undo works.** MCP changes go on the panel's Undo history.
- **No surprise settings.** All `reptclip.mcp.*` settings are user settings; a
  cloned repository cannot turn the server or writing on.

Turning approval off lets a model change files unattended. File contents can
contain text written to trick a model, so keep approval on unless you trust both
the project and the tool. Even with approval off, `.vscode/`, `.github/`,
`.husky/`, `.devcontainer` and `*.code-workspace` cannot be changed, because
they can run commands. Other files, such as `package.json` scripts, can too:
review what changed.

## Web apps

A web app runs on someone else's servers and cannot reach `127.0.0.1`. You would
have to publish the port with a tunnel, which **exposes your project to the
internet**, protected by the token only.

**Connect AI tool** walks you through it: forward port `39277` in VS Code's
**Ports** view, set its visibility to **Public**, and paste the forwarded
address. It then adds the hostname to `reptclip.mcp.allowedHosts`, turns on
`reptclip.mcp.allowTokenInUrl` and copies the link to add in the web app.

Any other HTTPS tunnel works too. URLs tend to be logged, so when you are done
stop forwarding the port and run **ReptClip: Reset MCP Access Token**.

Some web apps accept only OAuth sign-in, which this server does not implement,
and several limit custom MCP servers by plan. Check your app's documentation.
This path has not been tested against any particular web app.

For browser-based tools running on your own machine, add their origin (for
example `http://localhost:6274`) to `reptclip.mcp.allowedOrigins`.

## Troubleshooting

| Symptom                       | Fix                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| "port is in use"              | Another window runs the server. Stop it, or change `reptclip.mcp.port` and copy the config again.                                                    |
| `401`                         | The token changed. Copy the config again.                                                                                                            |
| `403 Host not allowed`        | Add the hostname to `reptclip.mcp.allowedHosts`.                                                                                                     |
| `403 Origin not allowed`      | Add the origin to `reptclip.mcp.allowedOrigins`.                                                                                                     |
| "Cannot reach ReptClip"       | The server is not running in VS Code.                                                                                                                |
| The AI rewrites a whole file  | The notification says "REPLACE THE WHOLE FILE": choose **Reject**. A failed edit now tells the AI to re-read the file and retry with a smaller edit. |
| No `apply_changes` tool       | Turn on `reptclip.mcp.allowWrites`, then reconnect the client.                                                                                       |
| Write times out in the client | The client stopped waiting before you approved. Raise its tool timeout and retry.                                                                    |

One window serves one folder. In a multi-root workspace you are asked which one
(auto-start picks the first).

## Settings

All are user settings. `allowWrites` and `requireApproval` apply to the next
request. Changing `port`, `allowedHosts`, `allowedOrigins` or `allowTokenInUrl`
restarts a running server.

| Setting                        | Default | What it does                                            |
| ------------------------------ | ------- | ------------------------------------------------------- |
| `reptclip.mcp.autoStart`       | `false` | Start the server when VS Code opens a folder.           |
| `reptclip.mcp.port`            | `39277` | Local port of the server.                               |
| `reptclip.mcp.allowWrites`     | `false` | Let the AI tool change files.                           |
| `reptclip.mcp.requireApproval` | `true`  | Show every change as a diff that you approve.           |
| `reptclip.mcp.allowedHosts`    | `[]`    | Extra `Host` values to accept, such as a tunnel's name. |
| `reptclip.mcp.allowedOrigins`  | `[]`    | Browser origins allowed to call the server.             |
| `reptclip.mcp.allowTokenInUrl` | `false` | Also accept the token inside the URL (for web apps).    |

## For contributors

```
AI tool ──HTTP──────────────▶ core/mcp/httpServer.ts   security checks, transport
AI tool ──stdio─▶ mcp-stdio.ts ┘        │
                                core/mcp/protocol.ts   JSON-RPC, protocol versions
                                core/mcp/tools.ts      tool schemas and validation
                                        │
                                panel/mcp/backend.ts   dialogs, approval, Undo
                                        │
                        the same read and write pipelines used by clipboard watching
```

`panel/mcp/controller.ts` owns the commands and token,
`panel/mcp/connect.ts` the guided setup, and `core/mcp/clientConfig.ts` the
safe editing of other apps' config files. Everything
under `core/` is free of `vscode` imports.

The server speaks protocol `2026-07-28` (stateless) and the earlier
`initialize`-based versions back to `2024-11-05` over Streamable HTTP and stdio
(not the old HTTP+SSE transport). It is written without the official SDK because
that needs Node 20, while the oldest supported VS Code runs Node 18; the tests
check it against the official client.

Rules when adding a tool: never read or write a file directly, reuse the guarded
pipelines; validate every argument; give every dialog a timeout that means "no".

# What ReptClip may touch

## ReptClip only touches the files tracked by Git.

Anything your `.gitignore` files (at any depth) exclude is completely off-limits — for reading, searching, writing, creating, deleting, whatever. A `.reptclipignore` file (same syntax, works the same way) lets you exclude additional files on top of that, and a negation in it can only re-include files git does not ignore. So if anything does go wrong anyway, you can revert to the last commit.

## Only files not excluded by the supported ignore sources are ever considered.

Rules are layered the way git does: `$GIT_COMMON_DIR/info/exclude` (scoped to the repository root, including a linked worktree's common dir) first, then every `.gitignore` and `.reptclipignore` from the repository root down to each directory, with deeper files taking precedence and negation (`!pattern`) honoured per directory.

This applies even when the panel is opened on a subdirectory: the file walk itself starts from the real, symlink-resolved repository root (so a symlinked or junctioned parent still finds the repo above it), and rules are inherited from there. `core.ignorecase` is read from the repository's git config, or, if it isn't set, detected by probing the filesystem itself; symlinks are never followed during the walk, and a `.gitignore`/`.reptclipignore` that is itself a symlink is skipped, matching git's own behaviour.

## Two git sources are deliberately not read

`core.excludesFile` and `include.path`. A file ignored only through one of those is still considered, so don't rely on a global excludes file alone.

- **`.git` and `.reptclip` are always excluded, at any depth.** Regardless of `.gitignore` content, `.git` is always excluded — not just a top-level `.git` folder, but a nested one too (e.g. inside a submodule). ReptClip's own `.reptclip` state folder is treated the same way: it is never listed, searched, attached or read into the context, at any depth, and no ignore file can re-include it.
- **`.gitignore` (or `.reptclipignore`) is a noise filter, not a secret filter.** A `.env` or key file that isn't listed there is embedded verbatim and ends up in the chatbot and on the clipboard. Keep secrets ignored, add them in `.reptclipignore`.

Opening the panel on a folder that git itself ignores gives an empty file list, since git wouldn't track files there either — unless the override is on and a `.reptclipignore` negation re-includes it.

# Safe reads and searches

## Embedding guard

Every embedded file read passes through a single shared embedding guard with no bypasses. No individual feature or hand-written path list can skip it.

- **Path boundaries:** Absolute paths and paths resolving outside the project root are rejected.
- **Symlink resolution:** Symlinks inside the project are validated against their resolved target, not their lexical name. Targets outside the project, ignored files, or paths inside `.git` are rejected.

## Read and write block routing

`block-type: read` blocks use the same guarded pipeline as context generation—including `.gitignore` enforcement, size and binary guards, and the Markdown builder—so there is no separate implementation to bypass. `block-type: write` blocks are routed to the Search/Replace pipeline instead.

## File filtering and concurrency

Oversized, binary, and non-UTF-8 files are skipped automatically and replaced with a descriptive placeholder in the output. They still appear in the project info listing, but without a line count.

| Guard                | Behavior                                                         |
| -------------------- | ---------------------------------------------------------------- |
| **File size**        | Files over 1 MB are skipped.                                     |
| **Binary detection** | Detected via NUL-byte sniffing and skipped.                      |
| **Encoding**         | Non-UTF-8 legacy encodings are rejected instead of pasted as ``. |
| **Concurrency**      | Up to 32 files are read or line-counted concurrently.            |

## Code fence escaping

Embedded file content cannot break out of its own Markdown code fence. Each file's fence is generated one backtick longer than the longest backtick run inside that file, preventing its content from prematurely closing the embedded section.

## Search sandboxing and timeouts

Search patterns are validated and isolated to prevent freezing the editor:

- **ReDoS protection:** Patterns shaped for catastrophic backtracking (such as `(a+)+`) are refused before execution.
- **Isolated execution:** Every search batch runs in an isolated, time-boxed sandbox so unexpected runaway patterns are forcibly stopped.
- **Match validation:** Every match is re-checked through the embedding guard, re-validated as UTF-8, and dropped if its matched line contains a NUL byte.

### Batched timeouts

Instead of one uninterruptible call against the 15-second limit (`reptclip.searchTimeout`), searches are split into batches by combined file size (`reptclip.searchBatchSize`). Only the current batch counts against the remaining time budget.

If the deadline is reached, you are prompted to continue or stop:

- **Continue:** Doubles the remaining time and resumes from the current batch while keeping all earlier results.
- **Decline:** Ends the search with the standard timeout error.

# Secret detection

Before copying context or `block-type: read` results to the clipboard (or writing them to `reptclip.outputFile`), ReptClip scans the output for text that looks like a credential.

## What is scanned

The scanner checks for common credential patterns:

- Private-key blocks
- Cloud and API tokens (AWS, GitHub, Slack, Stripe, Google, and OpenAI-style formats)
- JWTs and bearer tokens
- Connection URLs containing a password
- Assignments such as `KEY=…` or `password: "…"` with realistic-looking values

Placeholder values—such as `your-key`, `${TOKEN}`, and `changeme`—are ignored.

## When a match is found

A confirmation dialog displays the **file name** and the **kind of secret** (never the value itself). Choosing **Cancel** leaves both the clipboard and the output file untouched.

You can control this prompt with `reptclip.warnOnSecrets`:

- **User settings:** Can turn the prompt off entirely.
- **Workspace settings:** Can turn the prompt on, but can never turn it off.

## How fence tracking works

The scanner does not rely on Markdown code fences to decide what to check. Every line is scanned except real section headings and the fence lines themselves, so an unbalanced fence inside custom AI instructions cannot hide subsequent file bodies.

- A `## comment` line inside a file body is treated as content and scanned normally.
- Fences are only used to determine which section name to report for a match. If fence state falls out of sync, the match is still reported under the previous section.

## Limitations

Secret detection is a heuristic, not a guarantee:

- Credentials in unusual formats may not be detected.
- Detection errs toward silence to reduce false positives: unquoted YAML values (such as `password: abcd1234efgh5678`) and bearer tokens without a digit are not flagged, and only values containing a digit are treated as secrets.

# Safe writes

## Validation and matching

### Single-pass clipboard watcher

The watcher reads the full clipboard contents—including the `block-type` header—after detecting a new value, processing each copied block once. Contents already present when you click **Start** are ignored.

### Partial failure handling

By default (`reptclip.collectFailedCommands`), commands that fail on their own content are skipped and reported back while the remaining commands apply:

- Content failures: a `SEARCH` block with no match, a delete, move, or clear on a missing or conflicting file, or an edit after a delete.
- Safety refusals: never skipped. Paths excluded by `.gitignore` or outside the project, or confirmations you decline, cancel the entire Write Block.
- All-failed blocks: nothing is applied, and an error message states the reason.

Set `reptclip.collectFailedCommands` to `false` to restore all-or-nothing behavior, where any failing command cancels the block.

### Fuzzy `SEARCH` matching

`SEARCH` blocks try an exact match first, then fall back to tolerant matching:

- Line-ending differences (CRLF/LF)
- Trailing whitespace
- Shifted indentation
- Tabs versus spaces

A unique match is still required at every level. The number of fuzzy `SEARCH` blocks that did not match byte-for-byte is displayed.

### Ambiguous `REPLACE` separators

If the `REPLACE` half contains a `=======` line, ReptClip asks for confirmation. That line usually indicates the parser treated a second separator as the boundary and folded the intended `SEARCH` tail into the replacement. Split the block, or confirm to apply anyway.

### Duplicate-apply guard

When a copied Write Block has the same parsed `SEARCH`/`REPLACE` content as the last applied block, ReptClip prompts before re-applying. The hash is stored per project in `.reptclip/last-applied.json` (only the most recent block is kept) so the check survives VS Code restarts; with `reptclip.storeProjectState` disabled, it lasts only until the window reloads. Accepting the confirmation bypasses the guard.

## Paths that are refused

Write Blocks share the same path guards as context reads, with no override for ignored targets:

| Rule                              | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gitignored files**              | Files excluded by `.gitignore` or `$GIT_DIR/info/exclude` are refused outright, including through symlinks or junctions. \vert{} \vert{} **Reserved metadata folders** \vert{} `.git` (at any depth, regardless of `.gitignore`) and `.reptclip` (including via symlinks or junctions) are always refused to protect hooks, aliases, `core.fsmonitor`, saved panel state, and the last-applied hash. \vert{} \vert{} **NTFS alternate data streams** \vert{} Aliases such as `.env::$DATA` are evaluated against `.gitignore` as the plain path (`.env`). |
| **Workspace boundaries & TOCTOU** | Paths are resolved with `fs.realpath`—including dangling links—before writing and re-checked immediately before the edit so a directory swapped for a link during a prompt cannot redirect the write.                                                                                                                                                                                                                                                                                                                                                     |
| **Hard links**                    | Editing an existing file that has another hard-link name is refused so a write cannot silently mutate aliases such as a link to `.git/config` or an ignored `.env`.                                                                                                                                                                                                                                                                                                                                                                                       |

# Safe history

Undo and Redo protect against accidental data loss and keep your checkpoint stacks consistent when an operation fails or is interrupted.

## Pre-overwrite conflict checks

Before applying an Undo or Redo, ReptClip checks whether any touched file would lose uncommitted changes:

- **External disk changes:** If a file changed on disk since the checkpoint was recorded (edited elsewhere or by another tool), a warning appears before it is overwritten. Declining leaves the checkpoint untouched so you can retry later.
- **Unsaved editor buffers:** Dirty, unsaved editor buffers are checked the same way they are during a Write Block apply.

## Failure recovery

If an Undo or Redo fails partway through, the checkpoint is restored to its stack before the error is shown. You can retry the operation without losing history.

## Redo stack clearing

Applying a new Write Block clears the redo stack, matching standard editor behavior: once a new change is applied, the previous redo path no longer applies.

# Consistency with your editor

ReptClip coordinates Write Blocks, Undo, and Redo with open VS Code buffers and concurrent edits to avoid stale matches or partial writes.

## Buffer precedence

When a file is open with unsaved changes, the dirty buffer takes precedence over the disk copy for both matching and checkpoint capture. Blocks matching text that only exists in the editor are found, and unrelated unsaved edits are preserved.

## Stale-write aborts

If a file changes on disk or in the editor while a Write Block is being prepared, the apply aborts and prompts you to update and copy the block again. Checks run multiple times, including immediately before the final write.

## Line-ending normalization

Inserted lines match the line-ending convention of the matched region or file (preventing LF lines from being left inside CRLF files after single-line `SEARCH` replacements).

## Atomic workspace edits

Creates, edits, and deletions from a Write Block are committed together in a single VS Code workspace edit rather than leaving subsets of files updated.

## Per-project operation queue

Apply, Undo, and Redo share a per-project lock keyed to the repository root so overlapping actions cannot interleave or drop edits. Queue state and history are scoped to the current VS Code window; a second window on the same folder maintains its own.

# Settings

Open VS Code's Settings (`Ctrl+,` / `Cmd+,`) and search for **"ReptClip"** to configure the extension.

The `default…` settings configure the default panel state used for any project that hasn't been opened in the panel yet (i.e. has no saved state in its `.reptclip` folder). Once a project has been used with the panel, its saved state takes over and these settings no longer apply to it. With `reptclip.storeProjectState` turned off nothing is saved, so they apply again every time VS Code reloads. The other settings (clipboard, output file, exclude field visibility, secrets warning, AI instructions, project instructions, search, and ignore handling) apply at all times.

| Setting                                 | Default   | Description                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reptclip.defaultAttach`                | `""`      | Default value for the Files to attach field.                                                                                                                                                                                                                                                                                                                                                 |
| `reptclip.defaultExclude`               | `""`      | Default value for the Files to exclude field.                                                                                                                                                                                                                                                                                                                                                |
| `reptclip.showExcludeField`             | `false`   | Show the Files to exclude text area in the panel.                                                                                                                                                                                                                                                                                                                                            |
| `reptclip.defaultProjectStructure`      | `true`    | Whether the Project struct section is checked by default.                                                                                                                                                                                                                                                                                                                                    |
| `reptclip.defaultDiffFormat`            | `true`    | Whether the AI instructions section is checked by default.                                                                                                                                                                                                                                                                                                                                   |
| `reptclip.defaultFiles`                 | `false`   | Whether the Files section is checked by default.                                                                                                                                                                                                                                                                                                                                             |
| `reptclip.defaultRunMode`               | `normal`  | Context detail mode (`strict`, `normal` or `lazy`) selected by default next to Initial Context. It changes the Workflow thresholds in AI instructions; Lazy also uses `reptclip.lazyModeFileListTokenLimit` for the file listing.                                                                                                                                                            |
| `reptclip.storeProjectState`            | `true`    | Remember the panel's checkboxes, context detail mode and file patterns, the hash of the last applied diff, and the undo/redo checkpoint stacks, per project in a `.reptclip` folder (created by running ReptClip: Initialize Project from the Command Palette, which also adds `.reptclip/` to `.gitignore`). When off, nothing is saved or read and state lasts only until VS Code reloads. |
| `reptclip.includeProjectInstructions`   | `true`    | Include project-root `REPTCLIP.md` content under Project specific instructions from user when AI instructions is enabled.                                                                                                                                                                                                                                                                    |
| `reptclip.includeSkills`                | `true`    | List the skills in `.agent/skills/<name>/SKILL.md` (name, description and path) under Skills when AI instructions is enabled. Ignored skills are never listed.                                                                                                                                                                                                                               |
| `reptclip.copyToClipboard`              | `true`    | Copy the generated context to the clipboard when Context runs.                                                                                                                                                                                                                                                                                                                               |
| `reptclip.outputFile`                   | `""`      | Path to also write the generated context to, e.g. `out.md`. Relative paths resolve against the workspace; a path outside it is allowed only when set in user settings, never by a workspace. Empty disables the file write.                                                                                                                                                                  |
| `reptclip.showLineCounts`               | `true`    | Show each file's raw line count in the Project struct section.                                                                                                                                                                                                                                                                                                                               |
| `reptclip.fileListTokenLimit`           | `1000`    | Estimated token count above which the Project struct file listing collapses to the entries directly in the project root, with folders shown as `<name>/ (<file count>)`.                                                                                                                                                                                                                     |
| `reptclip.lazyModeFileListTokenLimit`   | `5000`    | Same as `reptclip.fileListTokenLimit`, but used instead of it when the context detail mode is Lazy.                                                                                                                                                                                                                                                                                          |
| `reptclip.warnOnSecrets`                | `true`    | Ask before copying or writing text that looks like it contains a credential. A workspace value can turn this on, not off.                                                                                                                                                                                                                                                                    |
| `reptclip.aiInstructions`               | `""`      | Markdown that replaces the built-in AI instructions section; empty uses the default.                                                                                                                                                                                                                                                                                                         |
| `reptclip.additionalAiInstructions`     | `""`      | Markdown shown under AI instructions from the user when AI instructions is enabled; empty omits the subsection.                                                                                                                                                                                                                                                                              |
| `reptclip.searchBatchSize`              | `4194304` | Target combined file size in bytes for each `grep` search batch.                                                                                                                                                                                                                                                                                                                             |
| `reptclip.searchTimeout`                | `15000`   | Overall wall-clock timeout in milliseconds for one `grep` search.                                                                                                                                                                                                                                                                                                                            |
| `reptclip.overrideGitignore`            | `false`   | Let `.reptclipignore` negations (`!`) re-include git-ignored files. Reads only.                                                                                                                                                                                                                                                                                                              |
| `reptclip.confirmDestructiveOperations` | `false`   | Ask before ordinary deletes, moves, and renames. Controls the dialog only; the diff preview still runs.                                                                                                                                                                                                                                                                                      |
| `reptclip.collectFailedCommands`        | `true`    | Apply the working commands of a Write Block and copy the failed ones back to the clipboard with their reason, instead of cancelling the whole block. Safety refusals still cancel everything. Set to `false` for all-or-nothing.                                                                                                                                                             |
| `reptclip.previewBeforeApply`           | `always`  | Show a before/after diff before writing: `always` (default), `auto` (fuzzy, delete/move, >3 files), or `never`.                                                                                                                                                                                                                                                                              |
| `reptclip.mcp.autoStart`                | `false`   | Start the MCP server when VS Code opens a folder.                                                                                                                                                                                                                                                                                                                                            |
| `reptclip.mcp.port`                     | `39277`   | Local port of the MCP server.                                                                                                                                                                                                                                                                                                                                                                |
| `reptclip.mcp.allowWrites`              | `false`   | Let MCP clients change files.                                                                                                                                                                                                                                                                                                                                                                |
| `reptclip.mcp.requireApproval`          | `true`    | Show every MCP change as a diff you must approve.                                                                                                                                                                                                                                                                                                                                            |
| `reptclip.mcp.allowedHosts`             | `[]`      | Extra `Host` values to accept, such as a tunnel's hostname.                                                                                                                                                                                                                                                                                                                                  |
| `reptclip.mcp.allowedOrigins`           | `[]`      | Browser origins allowed to call the server.                                                                                                                                                                                                                                                                                                                                                  |
| `reptclip.mcp.allowTokenInUrl`          | `false`   | Also accept the token inside the URL.                                                                                                                                                                                                                                                                                                                                                        |

# Frequently Asked Questions (FAQs)

**Does ReptClip require Git installed or a `.git` folder?**

ReptClip has no runtime dependencies of its own: it doesn't need Git, grep, or anything else installed, and it works even without a .git folder (though without one there's nothing to scope the project to or revert to). All ignore-rule parsing, searching, and applying Write Blocks happen in-process.

**Why can't I see the ReptClip tab in the bottom panel?**

If there's not enough space to display all panel tabs, ReptClip may be hidden under the `...` menu. To keep it easily accessible, simply drag its tab to the beginning of the list. You can open the bottom panel using ``Ctrl + ` ``.
