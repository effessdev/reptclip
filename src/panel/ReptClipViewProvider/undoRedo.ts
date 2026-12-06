// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import * as path from "path";
import { withLock } from "../../core/util/applyQueue";
import { applySnapshot } from "../../core/diffApplier";
import type { Checkpoint } from "../../core/diffApplier";
import {
  captureBuffers,
  confirmDiscard,
  hasFileChangedOnDisk,
} from "./buffers";
import {
  clearLastAppliedFingerprint,
  saveLastAppliedFingerprint,
} from "../projectStorage";
import type { CheckpointHistory, Post } from "./history";

/**
 * A successful snapshot write puts every target on disk. The `unsaved` mark
 * describes a failed save that Undo/Redo has just made obsolete; keeping it
 * would make the next Undo compare the disk with the wrong side and report a
 * change the tool itself wrote.
 */
function settled(checkpoint: Checkpoint): Checkpoint {
  for (const file of checkpoint.files) {
    if (file.unsaved === true) {
      delete file.unsaved;
      delete file.diskAtFailure;
    }
  }
  return checkpoint;
}

export async function handleUndo(
  rootDir: string | undefined,
  post: Post,
  history: CheckpointHistory,
  context: vscode.ExtensionContext,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "undoResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  // Pop, disk check, snapshot, apply and the redo push all happen
  // inside the lock, so a queued apply cannot change the files
  // between the check and the restore.
  try {
    const outcome = await withLock(rootDir, async () => {
      const stack = history.undoStacks.get(rootDir);
      const checkpoint = stack?.pop();
      if (!stack || !checkpoint) {
        return { kind: "empty" as const };
      }
      try {
        // Check for disk changes before proceeding
        const diskChangedFiles: string[] = [];
        for (const file of checkpoint.files) {
          const absPath = path.resolve(rootDir, file.relPath);
          // A file whose save failed never reached the disk: its "after" lives
          // in the buffer, and the disk holds the state recorded when the save
          // refused. The user may have saved that text since, which is settled;
          // anything else is a foreign write. `before` cannot answer this: with
          // a dirty buffer it is the buffer text, and a failed creation has no
          // `before` at all.
          if (file.unsaved === true) {
            if (!(await hasFileChangedOnDisk(absPath, file.after))) {
              continue;
            }
            if (await hasFileChangedOnDisk(absPath, file.diskAtFailure)) {
              diskChangedFiles.push(file.relPath);
            }
            continue;
          }
          // For undo, we expect to find the "after" state on disk
          const hasChanged = await hasFileChangedOnDisk(absPath, file.after);
          if (hasChanged) {
            diskChangedFiles.push(file.relPath);
          }
        }

        if (diskChangedFiles.length > 0) {
          const choice = await vscode.window.showWarningMessage(
            `${diskChangedFiles.join(", ")} changed on disk since this diff was applied. Undo will overwrite those changes and they cannot be recovered. Continue?`,
            { modal: true },
            "Continue",
          );
          if (choice !== "Continue") {
            stack.push(checkpoint); // put it back
            return {
              kind: "cancelled" as const,
              error: "Undo cancelled: files changed on disk.",
            };
          }
        }

        const captured = captureBuffers();
        const summary = await applySnapshot(rootDir, checkpoint.files, "undo", {
          bufferOverrides: captured.buffers,
          assertBuffersCurrent: captured.assertCurrent,
          confirmConflict: (paths) => confirmDiscard(paths, "undo"),
        });
        history.pushRedo(rootDir, settled(checkpoint));
        // The diff is no longer applied: a re-apply must not warn about it.
        // A failure here is bookkeeping only — the files are already restored
        // and the checkpoint is on the redo stack — so it must not roll the
        // transfer back or report the undo as failed.
        try {
          await clearLastAppliedFingerprint(context, rootDir);
        } catch (err) {
          console.warn(
            "ReptClip: could not clear the applied fingerprint after undo.",
            err,
          );
        }
        return { kind: "ok" as const, summary };
      } catch (err) {
        stack.push(checkpoint); // the undo didn't take, keep it available
        throw err;
      }
    });

    if (outcome.kind === "ok") {
      post({
        type: "undoResult",
        ok: true,
        modified: outcome.summary.modified,
        created: outcome.summary.created,
        deleted: outcome.summary.deleted,
      });
      history.sendState(rootDir, post);
    } else {
      post({
        type: "undoResult",
        ok: false,
        error: outcome.error ?? "Nothing to undo.",
      });
    }
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "undoResult", ok: false, error: message_ });
  }
}

export async function handleRedo(
  rootDir: string | undefined,
  post: Post,
  history: CheckpointHistory,
  context: vscode.ExtensionContext,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "redoResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  // Same transaction boundary as undo: nothing leaves the stack or
  // touches the disk before the lock is held.
  try {
    const outcome = await withLock(rootDir, async () => {
      const stack = history.redoStacks.get(rootDir);
      const checkpoint = stack?.pop();
      if (!stack || !checkpoint) {
        return { kind: "empty" as const };
      }
      try {
        // Check for disk changes before proceeding
        const diskChangedFiles: string[] = [];
        for (const file of checkpoint.files) {
          const absPath = path.resolve(rootDir, file.relPath);
          // For redo, we expect to find the "before" state on disk
          const hasChanged = await hasFileChangedOnDisk(absPath, file.before);
          if (hasChanged) {
            diskChangedFiles.push(file.relPath);
          }
        }

        if (diskChangedFiles.length > 0) {
          const choice = await vscode.window.showWarningMessage(
            `${diskChangedFiles.join(", ")} changed on disk since this diff was applied. Redo will overwrite those changes and they cannot be recovered. Continue?`,
            { modal: true },
            "Continue",
          );
          if (choice !== "Continue") {
            stack.push(checkpoint); // put it back
            return {
              kind: "cancelled" as const,
              error: "Redo cancelled: files changed on disk.",
            };
          }
        }

        const captured = captureBuffers();
        const summary = await applySnapshot(rootDir, checkpoint.files, "redo", {
          bufferOverrides: captured.buffers,
          assertBuffersCurrent: captured.assertCurrent,
          confirmConflict: (paths) => confirmDiscard(paths, "redo"),
        });
        history.pushUndo(rootDir, settled(checkpoint));
        // The diff is applied again: restore the guard it had before undo.
        // Once the snapshot is applied and the checkpoint is on the undo
        // stack, a bookkeeping failure must not send it back to redo as well.
        const fingerprint = history.fingerprintOf(checkpoint);
        if (fingerprint !== undefined) {
          try {
            await saveLastAppliedFingerprint(context, rootDir, fingerprint);
          } catch (err) {
            console.warn(
              "ReptClip: could not restore the applied fingerprint after redo.",
              err,
            );
          }
        }
        return { kind: "ok" as const, summary };
      } catch (err) {
        stack.push(checkpoint); // the redo didn't take, keep it available
        throw err;
      }
    });

    if (outcome.kind === "ok") {
      post({
        type: "redoResult",
        ok: true,
        modified: outcome.summary.modified,
        created: outcome.summary.created,
        deleted: outcome.summary.deleted,
      });
      history.sendState(rootDir, post);
    } else {
      post({
        type: "redoResult",
        ok: false,
        error: outcome.error ?? "Nothing to redo.",
      });
    }
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "redoResult", ok: false, error: message_ });
  }
}
