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

Click the play button once to enable clipboard watching (clicking "Initial Context" automatically starts it; the icon switches to pause while watching), then copy the entire block, including its header. ReptClip validates the block up front (so a bad path or unsupported option is reported before anything runs), then routes its body through the cat/outline/grep/read-lines/ls pipeline. The result is put back on the clipboard and/or written to the "Output file", ready to paste back to the chatbot.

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
