// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { withLock } from "../../core/util/applyQueue";
import { copyToClipboard } from "../clipboard";
import {
  ApplyFailure,
  applyDiffs,
  fingerprintDiff,
  formatDestructiveOperation,
} from "../../core/diffApplier";
import {
  decidePreview,
  type PreviewMode,
} from "../../core/diffApplier/previewPolicy";
import { showPreview } from "./preview";
import {
  loadLastAppliedFingerprint,
  needsStateFolder,
  prepareStateFolder,
  saveLastAppliedFingerprint,
} from "../projectState";
import { captureBuffers } from "./buffers";
import type { CheckpointHistory } from "./history";

/**
 * Runs a "write" Execute block: Search/Replace diffs that were the body of
 * a `block-type: write` clipboard paste. On success, copies the usual
 * applied-summary text to the clipboard and says so. On failure, copies
 * "Not applied. No files were changed. {error}" to the clipboard — except for
 * a cancellation, which is the user's decision and must not overwrite what was
 * copied, so it only updates the status line.
 *
 * The whole transaction — the "already applied" check, the buffer
 * snapshot, the edit, the fingerprint and the checkpoint — runs inside the
 * lock, exactly as before.
 */
export async function runWriteBlock(
  rootDir: string,
  body: string,

  history: CheckpointHistory,
  /** See `runReadBlock`: record the text the moment it reaches the clipboard. */
  onCopied?: (text: string) => void,
): Promise<{ success: boolean; statusText: string; copiedText?: string }> {
  // Set as soon as the edit lands, before the bookkeeping that can still
  // throw. Once it is set, "No files were changed" would be a lie.
  let applied: Awaited<ReturnType<typeof applyDiffs>> | undefined;
  try {
    const outcome = await withLock(rootDir, async () => {
      if (!body.trim()) {
        throw new Error(
          "The block has no changes. Add file operations below the header (Search/Replace, create, move, delete).",
        );
      }
      const fingerprint = fingerprintDiff(body);
      // The "already applied" guard is persisted per project (only
      // the most recent diff), so it still holds after a restart.
      // When it trips we don't silently skip: the user can confirm to
      // re-apply the remembered diff anyway.
      if ((await loadLastAppliedFingerprint(rootDir)) === fingerprint) {
        const choice = await vscode.window.showWarningMessage(
          "This is the same diff as the last one applied to this project. Applying it again may duplicate changes. Re-apply anyway?",
          { modal: true },
          "Re-apply",
        );
        if (choice !== "Re-apply") {
          return { kind: "already-applied" as const };
        }
      }

      // Asked before the buffers are captured, so nothing slips in between.
      const ensureStateFolder = await needsStateFolder(rootDir);
      const captured = captureBuffers();
      let result: Awaited<ReturnType<typeof applyDiffs>>;
      try {
        result = await applyDiffs(rootDir, body, {
          bufferOverrides: captured.buffers,
          assertBuffersCurrent: captured.assertCurrent,
          ensureStateFolder,
          confirmSuspiciousReplace: async (files) => {
            const choice = await vscode.window.showWarningMessage(
              `The REPLACE block for ${files.join(", ")} contains a "=======" line. That usually means a SEARCH separator was swallowed and more code will change than intended. Apply anyway?`,
              { modal: true },
              "Apply anyway",
            );
            return choice === "Apply anyway";
          },
          confirmGitignoreEdits: async (paths, moves) => {
            const moveNote =
              moves && moves.length > 0
                ? ` It also moves ${moves.map((move) => `${move.from} -> ${move.to}`).join(", ")}.`
                : "";
            const choice = await vscode.window.showWarningMessage(
              `This diff modifies an ignore file (${paths.join(", ")}).${moveNote} Changing it can un-ignore sensitive files, such as .env, so they would start being read and written by ReptClip. Apply anyway?`,
              { modal: true },
              "Apply anyway",
            );
            return choice === "Apply anyway";
          },
          confirmDestructive: async (operations) => {
            const config = vscode.workspace.getConfiguration(
              "reptclip",
              vscode.Uri.file(rootDir),
            );
            if (!config.get<boolean>("confirmDestructiveOperations", true)) {
              return true;
            }

            const preview = operations
              .slice(0, 8)
              .map(formatDestructiveOperation)
              .join("\n");
            const more =
              operations.length > 8
                ? `\nand ${operations.length - 8} more`
                : "";
            const choice = await vscode.window.showWarningMessage(
              `This block deletes or moves ${operations.length} file(s):\n\n${preview}${more}\n\nNothing has been changed yet. Apply anyway?\n\nYou can silence this confirmation in VS Code Settings: "ReptClip: Confirm Destructive Operations" (reptclip.confirmDestructiveOperations).`,
              { modal: true },
              "Apply changes",
            );
            return choice === "Apply changes";
          },
          shouldPreview: (request) => {
            const mode = vscode.workspace
              .getConfiguration("reptclip", vscode.Uri.file(rootDir))
              .get<PreviewMode>("previewBeforeApply", "always");
            return decidePreview(mode, {
              changedFiles: request.changes.length,
              fuzzy: request.fuzzy,
              destructive: request.destructive.length,
            });
          },
          preview: (request) => showPreview(rootDir, request),
        });
      } catch (err) {
        // The edit may have landed even though the call failed; keep the
        // recovery entry so the user can undo a change they can see.
        if (
          err instanceof ApplyFailure &&
          err.phase === "after-edit" &&
          err.checkpoint !== undefined
        ) {
          history.pushUndo(rootDir, err.checkpoint, fingerprint);
          history.clearRedo(rootDir);
        }
        throw err;
      }
      applied = result;
      // A write block is what creates `.reptclip`: the folder appears only once
      // the apply landed, so a refused block leaves nothing behind. A failure
      // here must not read as a failed apply.
      let stateWarning: string | undefined;
      if (result.stateFolderReady) {
        try {
          await prepareStateFolder(rootDir);
        } catch (err) {
          stateWarning = `The .reptclip folder could not be created, so project settings are not being saved: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
      // A no-op block changed nothing: no recovery entry, no fingerprint, and
      // no redo invalidation for an apply that wrote nothing.
      if (result.modified + result.created + result.deleted > 0) {
        await saveLastAppliedFingerprint(rootDir, fingerprint);
        history.pushUndo(rootDir, result.checkpoint, fingerprint);
        history.clearRedo(rootDir);
      }
      return { kind: "applied" as const, result, stateWarning };
    });

    const base =
      outcome.kind === "already-applied"
        ? "This diff was already applied."
        : `Applied: ${outcome.result.modified} modified, ${outcome.result.created} created, ${outcome.result.deleted} deleted${outcome.result.fuzzy ? `, ${outcome.result.fuzzy} fuzzy` : ""}.${outcome.stateWarning ? ` ${outcome.stateWarning}` : ""}`;

    try {
      await copyToClipboard(base);
      onCopied?.(base);
    } catch (err) {
      // The edit is already on disk; only the copy failed, so do not claim
      // that nothing was applied.
      const message_ = err instanceof Error ? err.message : String(err);
      return {
        success: true,
        statusText: `${base} The summary could not be copied: ${message_}`,
      };
    }
    return {
      success: true,
      statusText: `${base} Copied to clipboard.`,
      copiedText: base,
    };
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    if (/^Cancelled: /.test(message_)) {
      // A decision the user made, not a failure: keep it out of the clipboard,
      // so a timeout cannot overwrite what the user copied.
      return { success: false, statusText: message_ };
    }
    if (applied) {
      // The files were written; the failure is in the bookkeeping that
      // follows, so the undo entry may be missing.
      const summary = `Applied: ${applied.modified} modified, ${applied.created} created, ${applied.deleted} deleted${applied.fuzzy ? `, ${applied.fuzzy} fuzzy` : ""}.`;
      return {
        success: true,
        statusText: `${summary} The result could not be recorded (undo may be unavailable): ${message_}`,
      };
    }
    if (err instanceof ApplyFailure && err.phase === "after-edit") {
      // The edit already ran (or was refused after it): never claim "no files
      // were changed", and do not paste a claim the tree is untouched.
      return { success: false, statusText: message_ };
    }
    const copiedText = `Not applied. No files were changed. ${message_}`;
    await copyToClipboard(copiedText);
    onCopied?.(copiedText);
    return {
      success: false,
      statusText: `Error copied to clipboard. ${copiedText}`,
      copiedText,
    };
  }
}
