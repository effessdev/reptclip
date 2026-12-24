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
