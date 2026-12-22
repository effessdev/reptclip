// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { withLock } from "../../core/util/applyQueue";
import { copyToClipboard } from "../clipboard";
import {
  ApplyFailure,
  applyWriteBlocks,
  type ApplyOptions,
  type ApplyResult,
  fingerprintWriteBlocks,
  formatDestructiveOperation,
  type FailedCommand,
} from "../../core/writeBlock";
import {
  decidePreview,
  type PreviewMode,
} from "../../core/writeBlock/previewPolicy";
import { showPreview } from "./preview";
import {
  loadLastAppliedFingerprint,
  saveLastAppliedFingerprint,
} from "../projectState";
import { captureBuffers } from "./buffers";
import type { CheckpointHistory } from "./history";

/**
 * Formats the commands skipped during this apply, each with its failure
 * reason and its original text, so the whole thing can be pasted back into
 * the chat and the chatbot can regenerate just those commands. For the
 * clipboard only — the status line uses `summarizeFailedCommands` instead,
 * since the user reviews the detail by pasting the clipboard back, not by
 * reading the status line.
 */
function formatFailedCommands(failed: readonly FailedCommand[]): string {
  if (failed.length === 0) {
    return "";
  }

  const count = failed.length;
  const header = `\n\n${count} command${count === 1 ? "" : "s"} failed and ${count === 1 ? "was" : "were"} skipped. Paste this back so they can be corrected:\n`;
  const entries = failed
    .map(
      (entry, index) =>
        `\n${index + 1}. ${entry.file} — ${entry.message}\n${entry.raw}`,
    )
    .join("\n");

  return `${header}${entries}`;
}

/** A short, status-line-sized note on skipped commands; no per-command detail. */
function summarizeFailedCommands(failed: readonly FailedCommand[]): string {
  if (failed.length === 0) {
    return "";
  }

  const count = failed.length;
  return ` ${count} command${count === 1 ? "" : "s"} could not be applied — copy the clipboard and paste it back to fix ${count === 1 ? "it" : "them"}.`;
}

/**
 * The interactive side of an apply: what to ask, and when to show a diff. The
 * panel and the MCP server answer these differently.
 */
export type WritePrompts = Omit<
  ApplyOptions,
  "bufferOverrides" | "assertBuffersCurrent"
> & {
  /** Asked when the diff equals the last one applied to this project. */
  confirmReapply(): Promise<boolean>;
  /** Extra check run right before files are written; throw to abort. */
  beforeCommit?(): void;
};

/** The dialogs and preview used by clipboard-watched write blocks. */
export function createWritePrompts(rootDir: string): WritePrompts {
  return {
    // Skipped commands are reported back (see `formatFailedCommands`) rather
    // than cancelling the block, unless the user chose all-or-nothing.
    collectFailures: vscode.workspace
      .getConfiguration("reptclip", vscode.Uri.file(rootDir))
      .get<boolean>("collectFailedCommands", true),
    confirmReapply: async () => {
      const choice = await vscode.window.showWarningMessage(
        "This is the same diff as the last one applied to this project. Applying it again may duplicate changes. Re-apply anyway?",
        { modal: true },
        "Re-apply",
      );
      return choice === "Re-apply";
    },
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
        `This diff modifies an ignore file (${paths.join(", ")}).${moveNote} Changing it can un-ignore sensitive files, such as .env, so they would start being read and written by ReptClip. Verify the diff before applying.`,
        { modal: true },
        "Verify and apply",
      );
      return choice === "Verify and apply";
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
  };
}

/**
 * The whole write transaction: the "already applied" check, the buffer
 * snapshot, the edit, the fingerprint and the undo checkpoint, all inside the
 * per-project lock. Shared by clipboard-watched write blocks and the MCP server.
 */
export async function commitWriteBlock(
  rootDir: string,
  body: string,
  history: CheckpointHistory,
  prompts: WritePrompts,
  /** Called as soon as the files are written, before bookkeeping can throw. */
  onApplied?: (result: ApplyResult) => void,
): Promise<
  { kind: "already-applied" } | { kind: "applied"; result: ApplyResult }
> {
  return withLock(rootDir, async () => {
    if (!body.trim()) {
      throw new Error(
        "The block has no changes. Add file operations below the header (Search/Replace, create, move, delete).",
      );
    }
    const fingerprint = fingerprintWriteBlocks(body);
    // The "already applied" guard is persisted per project (only the most
    // recent diff), so it still holds after a restart. When it trips we don't
    // silently skip: the host decides whether to apply the diff again.
    if (
      (await loadLastAppliedFingerprint(rootDir)) === fingerprint &&
      !(await prompts.confirmReapply())
    ) {
      return { kind: "already-applied" as const };
    }

    const captured = captureBuffers();
    let result: ApplyResult;
    try {
      result = await applyWriteBlocks(rootDir, body, {
        ...prompts,
        bufferOverrides: captured.buffers,
        assertBuffersCurrent: async (paths) => {
          prompts.beforeCommit?.();
          await captured.assertCurrent(paths);
          // The buffer check is the last await before the files are written,
          // and a caller may have left while it ran. A write that has not
          // started can still be stopped; one VS Code already has cannot.
          prompts.beforeCommit?.();
        },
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
    onApplied?.(result);
    // A no-op block changed nothing: no recovery entry, no fingerprint, and
    // no redo invalidation for an apply that wrote nothing.
    if (result.modified + result.created + result.deleted > 0) {
      // The files are already written, so the recovery entry goes in first:
      // if saving the fingerprint fails, Undo still works for this session.
      history.pushUndo(rootDir, result.checkpoint, fingerprint);
      history.clearRedo(rootDir);
      await saveLastAppliedFingerprint(rootDir, fingerprint);
    }
    return { kind: "applied" as const, result };
  });
}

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
  let applied: ApplyResult | undefined;
  try {
    const outcome = await commitWriteBlock(
      rootDir,
      body,
      history,
      createWritePrompts(rootDir),
      (result) => {
        applied = result;
      },
    );

    const editedNote =
      outcome.kind === "applied" && outcome.result.editedInPreview?.length
        ? ` Edited in the preview before applying: ${outcome.result.editedInPreview.join(", ")}.`
        : "";
    const failed = outcome.kind === "applied" ? outcome.result.failed : [];
    const summaryCore =
      outcome.kind === "already-applied"
        ? "This diff was already applied."
        : `Applied: ${outcome.result.modified} modified, ${outcome.result.created} created, ${outcome.result.deleted} deleted${outcome.result.fuzzy ? `, ${outcome.result.fuzzy} fuzzy` : ""}.${editedNote}`;
    // The clipboard carries the full per-command detail, so the chatbot can
    // regenerate just the failed commands; the status line only needs a count.
    const base = `${summaryCore}${formatFailedCommands(failed)}`;
    const statusBase = `${summaryCore}${summarizeFailedCommands(failed)}`;

    try {
      await copyToClipboard(base);
      onCopied?.(base);
    } catch (err) {
      // The edit is already on disk; only the copy failed, so do not claim
      // that nothing was applied.
      const message_ = err instanceof Error ? err.message : String(err);
      return {
        success: true,
        statusText: `${statusBase} The summary could not be copied: ${message_}`,
      };
    }
    return {
      success: true,
      statusText: `${statusBase} Copied to clipboard.`,
      copiedText: base,
    };
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    if (message_ === "Cancelled: nothing was applied.") {
      // Closing the preview is the user's decision, not a failure: copy an
      // answer to the clipboard so the chatbot learns the block was
      // discarded, instead of waiting on a result that will never come.
      const copiedText =
        "Cancelled: the user closed the preview without applying. Nothing was changed.";
      try {
        await copyToClipboard(copiedText);
        onCopied?.(copiedText);
      } catch (copyErr) {
        const copyMessage_ =
          copyErr instanceof Error ? copyErr.message : String(copyErr);
        return {
          success: true,
          statusText: `${message_} The result could not be copied: ${copyMessage_}`,
        };
      }
      return {
        success: true,
        statusText: `${message_} Copied to clipboard.`,
        copiedText,
      };
    }
    if (/^Cancelled: /.test(message_)) {
      // A decision the user made, not a failure: keep it out of the clipboard,
      // so a timeout cannot overwrite what the user copied.
      return { success: false, statusText: message_ };
    }
    if (applied) {
      // The files were written; the failure is in the bookkeeping that
      // follows, so the undo entry may be missing.
      const editedNote = applied.editedInPreview?.length
        ? ` Edited in the preview before applying: ${applied.editedInPreview.join(", ")}.`
        : "";
      const failedNote = summarizeFailedCommands(applied.failed);
      const summary = `Applied: ${applied.modified} modified, ${applied.created} created, ${applied.deleted} deleted${applied.fuzzy ? `, ${applied.fuzzy} fuzzy` : ""}.${editedNote}${failedNote}`;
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
