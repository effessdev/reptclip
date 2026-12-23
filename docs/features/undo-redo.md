# Undo and redo

Next to the status message, **Undo** and **Redo** step backward and forward through up to **10** checkpoints per project (each Write Block that modifies, creates, or deletes at least one file). Undo restores files to their pre-apply state—recreating deleted files or removing created ones—and Redo reverses that. Buttons disable when there is nothing to step to, and this history is separate from per-file `Ctrl + Z` / `Cmd + Z`.

- **Stack behavior:** Applying a new Write Block clears Redo (no-op blocks don't), and partial failures after an edit still keep a recovery checkpoint. Hiding or reopening the panel keeps the session's stacks.
- **Conflict prompts:** If files changed outside ReptClip or conflict with buffers, a confirmation warns before overwriting; cancelling keeps the checkpoint. Undoing also clears the "already applied" guard for that diff, and Redo restores it.
- **Persistence (`.reptclip/undo-redo.json`):** With `reptclip.storeProjectState` enabled (default), history is kept in memory until `.reptclip` exists—created via **ReptClip: Initialize Project** (which adds `.reptclip/` to `.gitignore`) or when a Write Block prepares the folder—then saved and restored across restarts. With the setting off, history lasts only for the current session.
