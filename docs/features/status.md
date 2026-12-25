# The status line

## What the status line shows

The status line reports what ReptClip is doing and what it produced:

- **Before an action:** it starts with instructions for copying the initial context, or is blank after a completed preview or another action that has already cleared it.
- **While an action is running:** "Working…" or "Copying files…" indicates generation or file copying, "Undoing…" or "Redoing…" indicates history changes, and searches show live text or a percentage such as `Searching… 42%`.
- **After Initial Context or a read block:** it names the destination (clipboard, output file, both, or neither), the number of attached files, the number of searches run and results found, the number of files in Project struct, and a rough token estimate. For example: `Context copied to clipboard. 3 file(s) attached, 12 search(es) run, 5 result(s) found. 12 file(s) in Project struct. ~1.2K token(s).`
- **After copying with Enter in the Files fields:** it says that only the matched files were copied, followed by the file count and rough token estimate. It does not include Project struct or AI instructions.
- **After an Write Block:** it reports the outcome, such as modified, created, deleted, and fuzzy-match counts, whether the summary was copied to the clipboard, or that the diff was already applied. "Not applied" and "Cancelled" outcomes explain when no files were changed.
- **While a Write Block preview is open:** it asks you to click **Apply** and explains that closing the preview discards the changes.
- **After Undo or Redo:** it reports `Undone:` or `Redone:` with the number of modified, created, and deleted files. The line stays informative if there is nothing to undo or redo.
- **For failures and refusals:** the line is marked as an error and explains the reason, including clipboard/output-file failures, invalid blocks, secret-copy cancellation, conflicts, an apply already in progress, or a preview that could not be opened.

## Scope and notifications

The status is an activity and result summary; it is not a notification replacement. For example, a copy or write failure is included in the status message, and an open preview is handled from the panel or VS Code status-bar entry rather than by a notification.
