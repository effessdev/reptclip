# Safe history

- **Undo and Redo check for changes you'd lose first.** If a touched file has changed on disk since the checkpoint was recorded (edited elsewhere, or by another tool), you're warned before it gets overwritten, and declining leaves the checkpoint untouched so you can retry later. Dirty, unsaved editor buffers are also taken into account, the same way a Write Block apply does.
- **A failed Undo or Redo doesn't cost you the checkpoint.** If something goes wrong partway through, the checkpoint is put back onto its stack before the error surfaces, so you can simply try again without losing history.
- **Applying a new Write Block clears the redo stack.** This works the same way it would in any other editor: once you make a new change, the old "redo" path no longer applies.
