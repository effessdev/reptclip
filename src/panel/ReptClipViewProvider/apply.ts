// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { withLock } from "../../core/util/applyQueue";
import { copyToClipboard } from "../clipboard";
import {
  applyDiffs,
  fingerprintDiff,
  formatDestructiveOperation,
} from "../../core/diffApplier";
import {
  loadLastAppliedFingerprint,
  saveLastAppliedFingerprint,
} from "../projectStorage";
import { captureBuffers } from "./buffers";
import type { CheckpointHistory } from "./history";

/**
 * Runs a "write" Execute block: Search/Replace diffs that were the body of
 * a `block-type: write` clipboard paste. On success, copies the usual
 * applied-summary text to the clipboard and says so. On failure, copies
 * "Not applied. No files were changed. {error}" to the clipboard and
 * returns a fixed, generic status instead of the raw error.
 *
 * The whole transaction — the "already applied" check, the buffer
 * snapshot, the edit, the fingerprint and the checkpoint — runs inside the
 * lock, exactly as before.
 */
export async function runWriteBlock(
  rootDir: string,
  body: string,
  context: vscode.ExtensionContext,
  history: CheckpointHistory,
): Promise<{ success: boolean; statusText: string; copiedText?: string }> {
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
      if (loadLastAppliedFingerprint(context, rootDir) === fingerprint) {
        const choice = await vscode.window.showWarningMessage(
          "This is the same diff as the last one applied to this project. Applying it again may duplicate changes. Re-apply anyway?",
          { modal: true },
          "Re-apply",
        );
        if (choice !== "Re-apply") {
          return { kind: "already-applied" as const };
        }
      }

      const captured = captureBuffers();
      const result = await applyDiffs(rootDir, body, {
        bufferOverrides: captured.buffers,
        assertBuffersCurrent: captured.assertCurrent,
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
            operations.length > 8 ? `\nand ${operations.length - 8} more` : "";
          const choice = await vscode.window.showWarningMessage(
            `This block deletes or moves ${operations.length} file(s):\n\n${preview}${more}\n\nNothing has been changed yet. Apply anyway?\n\nYou can silence this confirmation in VS Code Settings: "ReptClip: Confirm Destructive Operations" (reptclip.confirmDestructiveOperations).`,
            { modal: true },
            "Apply changes",
          );
          return choice === "Apply changes";
        },
      });
      await saveLastAppliedFingerprint(context, rootDir, fingerprint);
      history.pushUndo(rootDir, result.checkpoint);
      history.clearRedo(rootDir);
      return { kind: "applied" as const, result };
    });

    const base =
      outcome.kind === "already-applied"
        ? "This diff was already applied."
        : `Applied: ${outcome.result.modified} modified, ${outcome.result.created} created, ${outcome.result.deleted} deleted${outcome.result.fuzzy ? `, ${outcome.result.fuzzy} fuzzy` : ""}.`;

    await copyToClipboard(base);
    return {
      success: true,
      statusText: `${base} Copied to clipboard.`,
      copiedText: base,
    };
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    const copiedText = `Not applied. No files were changed. ${message_}`;
    await copyToClipboard(copiedText);
    return {
      success: false,
      statusText: `Error copied to clipboard. ${copiedText}`,
      copiedText,
    };
  }
}
