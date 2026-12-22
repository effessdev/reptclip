# Status and output

This document traces every user-facing path through ReptClip's **status block**
and its **output sinks**.

- **Status block** — the single `#status` line in the webview (`src/panel/getHtml.ts`,
  rendered by `setStatus` in `webview-ui/main.js`). `isError` adds the
  `status--error` class. It is the only user-facing feedback surface in the panel.
- **Output** — where the generated text goes: the clipboard
  (`vscode.env.clipboard`, via `src/panel/clipboard.ts`) and/or the configured
  output file (`reptclip.outputFile`, via `src/core/context/outputWriter.ts`).
  Only three flows produce output: **Initial Context** (`handleRun`), a
  **read** Execute block (`runReadBlock`), and a **write** Execute block
  (`runWriteBlock`). Undo/Redo, preview decisions and refusals never write output.

`<msg>` below is a runtime message interpolated verbatim from the error.

## Transient and UI states

- **Panel first opens (no action yet)**
  - Status: `Click "Initial Context" to copy it to your clipboard. Paste it into any chatbot, type your prompt, and hit Send.`
  - Output: None
- **Initial Context clicked, while generating**
  - Status: `Working…` (transient; replaced by the result)
  - Output: None (pending)
- **Enter in attach/exclude box, while generating**
  - Status: `Copying files…` (transient)
  - Output: None (pending)
- **A copied block is being processed**
  - Status: `Working…` (transient)
  - Output: None (pending)
- **Undo clicked**
  - Status: `Undoing…` (transient)
  - Output: None
- **Redo clicked**
  - Status: `Redoing…` (transient)
  - Output: None
- **More Context grep running**
  - Status: `Searching… N%` (transient, per progress tick)
  - Output: None
- **Generation progress reported by host**
  - Status: the `runProgress` text verbatim (transient)
  - Output: None
- **A preview is opened and waits for a decision**
  - Status: `Click "Apply" to accept the changes. Close the preview to discard. Set "reptclip.previewBeforeApply" to "never" in settings to stop showing this.`
  - Output: None
- **Preview decision ends and the status still shows the line above**
  - Status: `""` (cleared; the result message that follows owns the text)
  - Output: None
- **Any action while a preview is pending**
  - Status: `A preview is open: click Apply or Cancel first.` (error)
  - Output: None
- **Run / runFiles / undo / redo while a write block is applying**
  - Status: `An apply is in progress: wait for it to finish.` (error)
  - Output: None
- **Apply clicked with no pending preview**
  - Status: `There is no preview to apply.` (error)
  - Output: None
- **Saving UI state fails on `stateChanged`**
  - Status: `<msg>` (error)
  - Output: None

## Initial Context (`handleRun`)

- **No folder open**
  - Status: `Error: Open a folder first.` (error)
  - Output: None
- **Saving UI state fails**
  - Status: `Error: <msg>` (error)
  - Output: None
- **Secret gate cancelled**
  - Status: `Error: Cancelled: the text looks like it contains a secret. Nothing was copied or written.` (error)
  - Output: None (clipboard and file untouched)
- **Success, copy on and output file set**
  - Status: `Context copied to clipboard and written to file. N file(s) attached. M file(s) in Project struct. ~T token(s).`
  - Output: Clipboard: full generated markdown. File: markdown at `reptclip.outputFile`.
- **Success, copy on, no output file**
  - Status: `Context copied to clipboard. N file(s) attached. M file(s) in Project struct. ~T token(s).`
  - Output: Clipboard: full generated markdown.
- **Success, copy off, output file set**
  - Status: `Context written to file. N file(s) attached. M file(s) in Project struct. ~T token(s).`
  - Output: File: markdown at `reptclip.outputFile`.
- **Success, copy off and no output file**
  - Status: `Context generated but not written anywhere (please enable Copy to clipboard or specify Ouput file path). N file(s) attached. M file(s) in Project struct. ~T token(s).`
  - Output: None
- **Files-only run (`runFiles`, Enter in a pattern box) success**
  - Status: Same destination phrasing as above, with `N file(s) attached.` and no Project struct suffix, plus the token suffix
  - Output: Clipboard and/or file as for a normal run, but only the matched files' context
- **Output file write fails after a successful copy**
  - Status: `Error: The output file was not written: <msg>` (error)
  - Output: Clipboard: already holds the generated markdown (the error does not overwrite it)
- **Any other failure**
  - Status: `Error: <msg>` (error)
  - Output: None

## Execute (`handleExecute`)

- **No folder open**
  - Status: `Open a folder first.` (error)
  - Output: None
- **Saving UI state fails**
  - Status: `<msg>` (error)
  - Output: None
- **Clipboard cannot be read**
  - Status: `Could not read the clipboard: <msg>` (error)
  - Output: None
- **Clipboard is not a block (or a retry that no longer matches)**
  - Status: `Error copied to clipboard. <msg>` (error)
  - Output: Clipboard: the parse error `<msg>`

## Read block (`runReadBlock`)

- **Secret gate cancelled**
  - Status: `Cancelled: the text looks like it contains a secret. Nothing was copied or written.` (error)
  - Output: None
- **Success, copy on and output file set**
  - Status: `Context copied to clipboard and written to file. N file(s) attached, S search(es) run, R result(s) found. ~T token(s).`
  - Output: Clipboard: block markdown. File: markdown at `reptclip.outputFile`.
- **Success, copy on, no output file**
  - Status: `Context copied to clipboard. N file(s) attached, S search(es) run, R result(s) found. ~T token(s).`
  - Output: Clipboard: block markdown.
- **Success, copy off, output file set**
  - Status: `Context written to file. N file(s) attached, S search(es) run, R result(s) found. ~T token(s).`
  - Output: File: markdown at `reptclip.outputFile`.
- **Success, copy off and no output file**
  - Status: `Context generated but not written anywhere (please enable Copy to clipboard or specify Ouput file path). N file(s) attached, S search(es) run, R result(s) found. ~T token(s).`
  - Output: None
- **Output file write fails, copy succeeded**
  - Status: the normal success status followed by ` The output file was not written: <msg>` (not error-styled)
  - Output: Clipboard: block markdown
- **Output file write fails, nothing copied**
  - Status: `The output file was not written: <msg>` (error)
  - Output: None
- **Command error (e.g. empty body, bad `cat`/`grep` args)**
  - Status: `Error copied to clipboard. <msg>` (error)
  - Output: Clipboard: the error `<msg>`

## Write block (`runWriteBlock`)

- **Empty body or parse-level failure**
  - Status: `Error copied to clipboard. Not applied. No files were changed. <msg>` (error)
  - Output: Clipboard: `Not applied. No files were changed. <msg>`
- **Rejected as already applied (user declined re-apply)**
  - Status: `This diff was already applied. Copied to clipboard.`
  - Output: Clipboard: `This diff was already applied.`
- **Applied successfully**
  - Status: `Applied: X modified, Y created, Z deleted[, F fuzzy].[ Edited in the preview before applying: a, b.] Copied to clipboard.`
  - Output: Clipboard: `Applied: …` summary, plus the full per-command failure list when any command was skipped
- **Applied with skipped commands**
  - Status: the `Applied: …` summary followed by ` N command(s) could not be applied — copy the clipboard and paste it back to fix it/them.` then ` Copied to clipboard.`
  - Output: Clipboard: summary plus each failed command's file, reason and original raw text
- **Applied, but the summary could not be copied**
  - Status: `Applied: … The summary could not be copied: <msg>`
  - Output: Files changed; clipboard unchanged
- **Applied, but the result could not be recorded (undo may be unavailable)**
  - Status: `Applied: … The result could not be recorded (undo may be unavailable): <msg>`
  - Output: Files changed; clipboard unchanged
- **Cancelled by closing the preview**
  - Status: `Cancelled: nothing was applied. Copied to clipboard.` (not error-styled)
  - Output: Clipboard: `Cancelled: the user closed the preview without applying. Nothing was changed.`
- **Cancelled by closing the preview, but the discard notice could not be copied**
  - Status: `Cancelled: nothing was applied. The result could not be copied: <msg>` (not error-styled)
  - Output: Clipboard unchanged
- **Cancelled by the user (destructive, ignore-file or suspicious-separator confirmation)**
  - Status: the cancellation message (error)
  - Output: Clipboard unchanged (a user decision never overwrites what was copied)
- **Failure after the edit already ran (`ApplyFailure` phase `after-edit`)**
  - Status: `<msg>` (error)
  - Output: Clipboard unchanged; the status never claims "no files were changed"
- **Any other apply failure**
  - Status: `Error copied to clipboard. Not applied. No files were changed. <msg>` (error)
  - Output: Clipboard: `Not applied. No files were changed. <msg>`

## Undo (`handleUndo`)

- **No folder open**
  - Status: `Open a folder first.` (error)
  - Output: None
- **Success**
  - Status: `Undone: X modified, Y created, Z deleted.`
  - Output: None
- **Nothing to undo**
  - Status: `Nothing to undo.` (not error-styled)
  - Output: None
- **Cancelled because files changed on disk**
  - Status: `Undo cancelled: files changed on disk.` (error)
  - Output: None
- **Failure**
  - Status: `<msg>` (error)
  - Output: None

## Redo (`handleRedo`)

- **No folder open**
  - Status: `Open a folder first.` (error)
  - Output: None
- **Success**
  - Status: `Redone: X modified, Y created, Z deleted.`
  - Output: None
- **Nothing to redo**
  - Status: `Nothing to redo.` (not error-styled)
  - Output: None
- **Cancelled because files changed on disk**
  - Status: `Redo cancelled: files changed on disk.` (error)
  - Output: None
- **Failure**
  - Status: `<msg>` (error)
  - Output: None

## Notes

- **Token count formatting** (`formatTokenCount`, duplicated in the host and the
  webview) renders `950` as `950`, `1200` as `1.2K`, `2000` as `2K`, and
  `1234567` as `1.2M`.
- **Destination phrasing** is shared by Initial Context and read blocks
  (`generate.ts`): `Context copied to clipboard and written to file`,
  `Context copied to clipboard`, `Context written to file`, or the
  "not written anywhere" message. The Initial Context success status is built in
  the webview from the `runResult` fields; the read-block status is built in the
  host in `runReadBlock`.
- **Secret gate** runs before any sink (clipboard or file) and applies to Initial
  Context and read blocks alike. A cancelled secret prompt writes nothing, and
  the `Cancelled: …` status is error-styled.
- **Output file policy** (`outputWritePolicy` / `writeOutputFile`): a path from
  user settings may leave the workspace; a path from workspace settings may not.
  A refused write is reported in the status and never replaces text already on
  the clipboard.
- **Retry record** (`lastExecution.ts`): after a read or write Execute block, the
  host remembers the block and the text that click copied. Clicking Execute
  again while the clipboard still holds that output re-runs the remembered block
  instead of parsing the status text as a block.
- **Error styling**: `isError` is true for every `executeResult` with
  `!success`, for `runResult` failures (prefixed `Error:` by the webview), and
  for `undoResult`/`redoResult` failures except the `Nothing to undo.` /
  `Nothing to redo.` cases.
