// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { withLock } from "../../core/applyQueue";
import { readClipboard } from "../../core/clipboard";
import { applyDiffs, fingerprintDiff } from "../../core/diffApplier";
import {
  loadLastAppliedFingerprint,
  saveLastAppliedFingerprint,
} from "../../core/projectStorage";
import { captureBuffers } from "./buffers";
import type { CheckpointHistory, Post } from "./history";

export async function handleApplyDiffs(
  rootDir: string | undefined,
  post: Post,
  context: vscode.ExtensionContext,
  history: CheckpointHistory,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "applyResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  // The whole transaction — the "already applied" check, the buffer
  // snapshot, the edit, the fingerprint and the checkpoint — runs
  // inside the lock. Otherwise two clicks both pass the fingerprint
  // check and snapshot the same pre-apply buffers, and the second
  // write silently drops the first edit.
  // Start the clipboard read now, before queueing: a click must apply
  // what was on the clipboard when it was made, not what a later
  // dialog left behind. Queueing happens in the same tick, so a click
  // that arrived first still runs first.
  const clipboardTextPromise = readClipboard();
  clipboardTextPromise.catch(() => undefined);
  try {
    const outcome = await withLock(rootDir, async () => {
      const clipboardText = await clipboardTextPromise;
      if (!clipboardText.trim()) {
        throw new Error(
          "Clipboard is empty. Please copy a Search/Replace diff first.",
        );
      }
      const fingerprint = fingerprintDiff(clipboardText);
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
      const result = await applyDiffs(rootDir, clipboardText, {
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
        confirmGitignoreEdits: async (paths) => {
          const choice = await vscode.window.showWarningMessage(
            `This diff modifies an ignore file (${paths.join(", ")}). Changing it can un-ignore sensitive files, such as .env, so they would start being read and written by ReptClip. Apply anyway?`,
            { modal: true },
            "Apply anyway",
          );
          return choice === "Apply anyway";
        },
      });
      await saveLastAppliedFingerprint(context, rootDir, fingerprint);
      history.pushUndo(rootDir, result.checkpoint);
      history.clearRedo(rootDir);
      return { kind: "applied" as const, result };
    });

    if (outcome.kind === "already-applied") {
      post({
        type: "applyResult",
        ok: true,
        modified: 0,
        created: 0,
        deleted: 0,
        fuzzy: 0,
        alreadyApplied: true,
      });
      return;
    }
    post({
      type: "applyResult",
      ok: true,
      modified: outcome.result.modified,
      created: outcome.result.created,
      deleted: outcome.result.deleted,
      fuzzy: outcome.result.fuzzy,
    });
    history.sendState(rootDir, post);
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "applyResult", ok: false, error: message_ });
  }
}
