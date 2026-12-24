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
