# Undo and redo

Next to the status message, **Undo** and **Redo** buttons step backward and forward through your last 10 applied Write Blocks (each applied Write Block counts as one checkpoint). Undo restores every file touched by that Write Block to its exact pre-apply state, including recreating a file the Write Block deleted, or deleting one it created, and Redo reverses that. Both buttons are greyed out when there's nothing to step to. This history is separate from your regular per-file `Ctrl + Z` undo.

The history is persisted per project and protected against data loss.
