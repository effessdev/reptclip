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
