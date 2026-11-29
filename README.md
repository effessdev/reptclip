<!--
SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
SPDX-License-Identifier: GPL-3.0-only
-->

# ReptClip

[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code-Marketplace-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=effessdev.reptclip-for-vscode)
[![Open VSX](https://img.shields.io/badge/Open%20VSX-Registry-purple)](https://open-vsx.org/extension/effessdev/reptclip-for-vscode)

Paste your project as clean Markdown context into any free Chatbot, and apply the generated diffs in one click!

Watch the video demo below to see it in action 🔥 (please go fullscreen 🥹)

https://github.com/user-attachments/assets/7511352d-5db7-4e2f-8182-970405924406

## How it works (briefly)

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code. This is where everything happens:

<img width="1921" alt="image" src="https://github.com/user-attachments/assets/0e12f52f-8409-4ce9-86ef-c9b70ef72e24" />

Zoomed in:

<img width="1791" alt="image" src="https://github.com/user-attachments/assets/880aea73-81ad-4cca-98e7-7687f6c307de" />

You can move it anywhere you want (like the sidebar), and the ReptClip UI will adapt!

### Step 1: Copy context to clipboard

By default, the context consists of the following sections in this order, all in Markdown:

1. **Project structure**: A list of the relative paths to all un-ignored files (along a raw line count)
2. **AI instructions**: For the chatbot.
3. **Files**: The files you attached.
4. **Prompt**: An empty `# Prompt\n\n` section to put your prompt.

Use "Files to attach" text box to attach files to the context. You can use relative paths or glob patterns (e.g., `**/*.py` to add all Python files). You will get **live suggestion dropdowns** and **syntax highlighting** as you type. Press "Enter" or click the "Context" button to copy the context **straight to your clipboard**.

You can toggle any section using these checkboxes:

<img width="494" alt="image" src="https://github.com/user-attachments/assets/68c46ca1-32b1-4d18-b642-e6521896a292" />

### Step 2: Paste the context into your chatbot, type the prompt, and hit Send

The chatbot will generate all the diffs in a single code block, according to the instructions in the "AI instructions" section in the context. This covers line removals, additions, edits, updates, file moves or renames, file creation, and file deletion.

### Step 3: Apply the generated diffs

Copy that code block and click **Apply Diffs** to apply the changes. Undo and Redo available!

### Optional step (before step 3): Add more context

If the chatbot wants to read more files (partially or fully) or search the project, it will generate the corresponding commands in a single code block. You can copy that block and click the "More Context" button to copy the output to the clipboard, and paste it back to the chatbot.

You don't have to guess whether you have to click "Apply Diffs" or "More Context". The chatbot will tell you what to do.

### Other key features

- **Estimated token count:** Displayed in the status.
- **Hide labels:** To save screen space once you memorize the layout.
- **Live suggestions and syntax highlighting:** For Files to attach and Files to exclude text boxes.
- **UI state remembered per project:** You don't have to re-enter them every time, and they won't be mixed up with other projects.
- **Zero dependencies:** ReptClip doesn't require Git to be initialized (a .git folder), nor does it need Git, grep, or anything else installed on your system.
- **Project-specific ignores:** Add a `.reptclipignore` file (same syntax as `.gitignore`) to exclude extra files from context and edits, on top of whatever git already ignores.
- **And more!** Continue reading...

### Why you can trust it

**ReptClip only touches files tracked by Git.** Anything your `.gitignore` files (at any depth) exclude is completely off-limits, for reading, searching, writing, creating, deleting, whatever. A `.reptclipignore` file (same syntax, works the same way) lets you exclude additional files _on top of that only_. `.git` folders are always off-limits too. So if anything goes wrong anyway, you can revert to the last commit.

If the AI attempts to touch a `.gitignore` or `.reptclipignore` file, ReptClip asks for confirmation first, since that can un-ignore something that was previously protected.

And that's just the beginning. Continue reading to discover everything ReptClip has to offer!

## How the context looks like

Example generated context when all sections are enabled and only `AGENTS.md` is attached:

````markdown
# Project structure

The number in parentheses after a file is its raw line count (including blank lines); binary or unreadable files are listed without one.

```
.gitignore (12)
AGENTS.md (9)
media/icon.png
src/main.py (387)
```

# AI instructions

[Content of ai-instructions.md]

# Files

## AGENTS.md

```
Do not make mistakes.
```

# Prompt
````

To view the full contents of the "AI instructions" section, see [ai-instructions.md](./src/core/ai-instructions.md).

**Enter inside any input runs "Context"**, so you never have to reach for the button; while the suggestion dropdown is open, Enter/Tab _accepts_ the highlighted file instead, and `Shift + Enter` always inserts a newline.

You can uncheck "Copy to clipboard" to turn it off.

## Tips

### Order is preserved when you attach files

The order in which you entered the relative paths or glob patterns is preserved. In case of redundant items, **the item that comes last gets order preference**, so if you set files to attach as `**/*.py main.py`, `main.py` comes after all other `.py` files. `**/*.py src/**/*.py` puts `.py` files in `src` last. This is particularly useful for putting the most important files closer to the prompt.

Example:

- **Files to attach:** `AGENTS.md **/*.py src/main.py`
- **Files to exclude:** `src/secret.py src/**/*.py`

This will attach `AGENTS.md` and all Python files, but exclude `src/secret.py` and all Python files in `tests`, and put `src/main.py` last:

### Syntax highlighting colors

A relative path or a glob pattern in "Files to attach" will turn **green** if they match at least one file, and turn **yellow** if they math no files. For "Files to exclude", green means it matches **at least one attached file**.

## UI

- **Checkboxes (to control what goes in the context; all are ON by default):**
  - **Project structure:** The relative paths to the project files, along with a line count.
  - **AI instructions:** Turn this on so the chatbot will know that you are using ReptClip and respond accordingly.
  - **Files:** Includes attatched files (continue reading to learn how to attach files!)

- **Text boxes:**
  - **Files to attach:** Specify which files you want to include in the context. Enter relative file paths or glob patterns to match multiple files. Syntax highlighting and suggestions are supported!
  - **Files to exclude:** Specify which files to exclude from the attached files.
  - **Output file:** Empty by default. If you provide a relative or absolute path, the context will also be written to that file.

- **Buttons:**
  - **Context:** Clicking this button copies the context to your clipboard.
  - **More context:** We'll discuss this later 🙂‚
  - **Apply Diffs:** Reads the diffs from your clipboard and applies them.
  - **Button with a counterclockwise arrow icon:** Undoes the last diff (supports up to the last 10 diffs).
  - **Button with a clockwise arrow icon:** Redoes the last undone diff.

- **Other settings (checkboxes):**
  - **Copy to clipboard:** Whether to copy the context to the clipboard.
  - **Show labels:** Uncheck this to hide labels in the UI to save space.

The space between the Apply Diffs button and the undo button displays status messages and errors after "Context" or "More Context" finishes — always the number of files attached and an estimated token count, plus the project structure's file count for "Context" or the search and result counts for "More Context."

### UI Features

- **Side-by-side text areas:** The "Files to attach" and "Files to exclude" text areas are displayed side by side to make efficient use of screen space. When the available width is insufficient, they automatically switch to a vertical layout. You can drag the divider between them to adjust their relative widths. Both text areas automatically expand as you type and maintain the same height, eliminating the need for manual resizing.

- **Always-visible controls:** The "Context", "More Context", and "Apply Diffs" buttons, along with the status area and undo/redo buttons, remain visible at all times. When the available space is limited, the rest of the content becomes scrollable instead. This keeps the most important controls accessible without requiring you to scroll.

- **Overflow-free status area:** Status messages and errors wrap automatically instead of overflowing their container. If the content exceeds the available space, the status area becomes scrollable. This is rarely necessary, as there is usually enough room to display the messages.

- **Show labels checkbox:** You can uncheck "Show labels" in "Other settings" to hide labels to save space. Useful when you have memorized the UI layout and needs more vertical space.

- **Adaptive:** It works wherever you place it.

ReptClip in the bottom panel:

<img width="1360" alt="image" src="https://github.com/user-attachments/assets/67ec75a1-a828-4532-b4eb-7bfc36948b4d" />

In the sidebar:

<img width="1364" alt="image" src="https://github.com/user-attachments/assets/2fbe6701-1c5d-41cc-9b9f-ca69a82e24b4" />

You can even put it below the Explorer so your files, terminal, and ReptClip are visible at the same time! Like this:

<img width="1366" alt="image" src="https://github.com/user-attachments/assets/3ecb0904-3c42-4fba-938e-7ad1dfd08aa3" />

## Settings

Open VS Code's Settings (`Ctrl+,` / `Cmd+,`) and search for **"ReptClip"** to configure the default panel state used for any project that hasn't been opened in the panel yet (i.e. has no saved per-project state). Once a project has been used with the panel, its saved state takes over and these settings no longer apply to it.

| Setting                            | Default | Description                                                           |
| ---------------------------------- | ------- | --------------------------------------------------------------------- |
| `reptclip.defaultAttach`           | `""`    | Default value for the **Files to attach** field.                      |
| `reptclip.defaultExclude`          | `""`    | Default value for the **Files to exclude** field.                     |
| `reptclip.defaultClipboard`        | `true`  | Whether **Copy to clipboard** is checked by default.                  |
| `reptclip.defaultProjectStructure` | `true`  | Whether the **Project structure** section is checked by default.      |
| `reptclip.defaultDiffFormat`       | `true`  | Whether the **AI instructions** section is checked by default.        |
| `reptclip.defaultFiles`            | `true`  | Whether the **Files** section is checked by default.                  |
| `reptclip.defaultPromptTail`       | `true`  | Whether the **Prompt** section is checked by default.                 |
| `reptclip.defaultOutputFile`       | `""`    | Default value for the **Output file** field.                          |
| `reptclip.showLineCounts`          | `true`  | Show each file's raw line count in the **Project structure** section. |

## Frequently Asked Questions (FAQs)

**Q: Why can't I see the ReptClip tab in the bottom panel?**

**A:** If there's not enough space to display all panel tabs, ReptClip may be hidden under the `...` menu. To keep it easily accessible, simply drag its tab to the beginning of the list. You can open the bottom panel using ``Ctrl + ` ``.

## A little behind-the-scenes

The video demo you see above were captured, edited, and exported using [GiffyPy](https://github.com/effessdev/GiffyPy), an all-in-one screen recording and video editing tool that I built myself, specifically for GitHub READMEs. Feel free to check it out!
