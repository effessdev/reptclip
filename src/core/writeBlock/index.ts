// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { commitPlans } from "./commit";
import { ApplyFailure } from "./errors";
import { assertWritableTarget, readCurrentContent } from "./files";
import { parseWriteBlocks } from "./parser";
import { isProtectionFile, resolveFile } from "./paths";
import { buildFilePlans, createCheckpoint } from "./plans";

import type {
  ApplyOptions,
  ApplyResult,
  ApplySummary,
  DestructiveOperation,
  FilePlan,
  FileSnapshot,
  PreviewOutcome,
  PreviewRequest,
  ResolvedPath,
  SnapshotOptions,
  WriteBlock,
} from "./types";
import {
  resolveAndValidatePaths,
  validateGitignoreEdits,
  validateSuspiciousReplacements,
} from "./validation";

// ============================================================================
// Public re-exports
// ============================================================================

export type {
  ApplyOptions,
  ApplyResult,
  ApplySummary,
  Checkpoint,
  DestructiveOperation,
  FailedCommand,
  FilePlan,
  FileSnapshot,
  PreviewOutcome,
  PreviewRequest,
  SnapshotOptions,
} from "./types";

export { ApplyFailure, type ApplyFailurePhase } from "./errors";
export { findBufferOverride, isFileDocument, isSameFile } from "./files";
export { fingerprintWriteBlocks, parseWriteBlocks } from "./parser";

// ============================================================================
// Public API: applying write blocks
// ============================================================================

/**
 * Deletes and moves remove the old path, so they need their own confirmation
 * even though clicking Execute is already a deliberate act. Protection files
 * are excluded from that confirmation: `confirmGitignoreEdits` asks about
 * those, and asking twice for one file is noise.
 *
 * The preview needs the opposite: it reviews the operation itself, so a delete
 * or move of `.gitignore` must reach it, or `auto` would skip the diff the
 * documentation promises. `includeProtectionFiles` serves that caller only.
 */
function collectDestructiveOperations(
  blocks: WriteBlock[],
  targets: ResolvedPath[],
  destinations: (ResolvedPath | undefined)[],
  protectedBlocks: Set<number>,
  failedBlocks: Set<number>,
  includeProtectionFiles: boolean = false,
): Array<{
  operation: DestructiveOperation;
  absPath: string;
  destinationAbsPath?: string;
}> {
  const operations: Array<{
    operation: DestructiveOperation;
    absPath: string;
    destinationAbsPath?: string;
  }> = [];
  const isProtection = (path: string): boolean =>
    !includeProtectionFiles && isProtectionFile(path);
  for (let index = 0; index < blocks.length; index += 1) {
    if (failedBlocks.has(index)) {
      // A delete/move that failed during planning never happened.
      continue;
    }
    if (protectedBlocks.has(index) && !includeProtectionFiles) {
      continue;
    }
    const block = blocks[index];
    const absPath = targets[index].absPath;
    if (block.kind === "delete" && !isProtection(block.file)) {
      operations.push({
        operation: { kind: "delete", path: block.file },
        absPath,
      });
    }
    if (
      block.kind === "move" &&
      !isProtection(block.file) &&
      !isProtection(block.destination ?? "")
    ) {
      operations.push({
        operation: {
          kind: "move",
          path: block.file,
          destination: block.destination ?? "",
        },
        absPath,
        destinationAbsPath: destinations[index]?.absPath,
      });
    }
  }
  return operations;
}

/** One line per operation, used by the dialog and by error messages. */
export function formatDestructiveOperation(
  operation: DestructiveOperation,
): string {
  return operation.kind === "delete"
    ? `delete ${operation.path}`
    : `move ${operation.path} -> ${operation.destination}`;
}

function describeDestructive(operations: DestructiveOperation[]): string {
  return operations.map(formatDestructiveOperation).join(", ");
}

/** A plan that would actually change the file; no-op blocks are ignored. */
function planChanges(plan: FilePlan): boolean {
  if (plan.deleted) {
    return plan.existed;
  }
  if (!plan.existed) {
    return true;
  }
  return plan.content !== plan.original;
}

/**
 * Applies write blocks (Search/Replace and standalone file operations).
 *
 * Supported operations:
 *
 *   path/to/file.ext
 *   <<<<<<< SEARCH
 *   verbatim existing code
 *   =======
 *   replacement code
 *   >>>>>>> REPLACE
 *
 * An empty SEARCH creates a new file. An empty REPLACE removes the matched
 * text and leaves the file present, including when it becomes empty.
 */
export async function applyWriteBlocks(
  rootDir: string,
  text: string,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  // 1. Parse and validate the incoming write block.
  const blocks = parseWriteBlocks(text);

  if (blocks.length === 0) {
    throw new Error(
      "Input does not contain any supported write block operations.",
    );
  }

  await validateSuspiciousReplacements(blocks, options);

  // 2. Resolve all paths and enforce path restrictions.
  const { targets, destinations } = await resolveAndValidatePaths(
    rootDir,
    blocks,
  );

  // 3. Confirm potentially dangerous .gitignore changes.
  const protectedBlocks = await validateGitignoreEdits(
    blocks,
    targets,
    destinations,
    options,
  );

  // 4. Simulate all operations without modifying files. Doing this before the
  //    destructive confirmation means specific problems (a case-only rename,
  //    an edit to a deleted file) are reported as themselves, not hidden
  //    behind a generic dialog.
  const {
    plans,
    fuzzy,
    failed: failedWithIndex,
  } = await buildFilePlans(rootDir, blocks, targets, destinations, options);
  const failedBlocks = new Set(failedWithIndex.map((entry) => entry.index));
  const failed = failedWithIndex.map(({ index, ...rest }) => rest);

  // 5. Delete and move remove the old path; ask before doing that. Without a
  //    host hook the apply refuses rather than deleting silently.
  const destructive = collectDestructiveOperations(
    blocks,
    targets,
    destinations,
    protectedBlocks,
    failedBlocks,
  );

  // The preview shows the operation, so it must see a protected delete or move
  // too; the dialog above keeps the filtered list and stays the only ask for a
  // protection file.
  const previewDestructive = collectDestructiveOperations(
    blocks,
    targets,
    destinations,
    protectedBlocks,
    failedBlocks,
    true,
  );

  // A host may want to review the prepared result before anything is written.
  // The preview is additive: it never replaces the destructive dialog, which
  // still asks for every delete or move. Trading one gate for another needs
  // the maintainer's agreement (issue #48), so both run.
  const changes = Array.from(plans.values()).filter(planChanges);

  // Every command in the block failed, so nothing changed: report it the
  // same way a single bad command always has (a thrown, whole-block
  // failure), rather than as a prepared-but-empty preview, which would read
  // as a cancellation.
  if (options.collectFailures && changes.length === 0 && failed.length > 0) {
    throw new Error(failed.map((entry) => entry.message).join("; "));
  }

  const previewRequest: PreviewRequest = {
    changes,
    fuzzy,
    destructive: previewDestructive.map((entry) => entry.operation),
    failed,
  };
  const wantsPreview =
    options.preview !== undefined &&
    (options.shouldPreview?.(previewRequest) ?? false);

  let previewOutcome: PreviewOutcome | undefined;
  let editedInPreview: string[] = [];
  if (wantsPreview) {
    // Taken before the preview runs, so an edit the user makes to the
    // proposed text (which mutates `plan.content` directly — see
    // `showPreview`) can be told apart from the block's own REPLACE text.
    const beforePreview = new Map(
      changes.map((plan) => [plan.relPath, plan.content]),
    );
    previewOutcome = await options.preview!(previewRequest);
    // Anything the host did not explicitly report as applied or partially
    // shown is treated as a cancel: the gate must fail closed.
    if (previewOutcome !== "apply" && previewOutcome !== "incomplete") {
      throw new Error("Cancelled: nothing was applied.");
    }
    editedInPreview = changes
      .filter((plan) => plan.content !== beforePreview.get(plan.relPath))
      .map((plan) => plan.relPath);
  }

  if (destructive.length > 0) {
    const summary = describeDestructive(
      destructive.map((entry) => entry.operation),
    );
    if (!options.confirmDestructive) {
      throw new Error(
        `Destructive file operations require confirmation: ${summary}. Nothing was applied.`,
      );
    }
    const confirmed = await options.confirmDestructive(
      destructive.map((entry) => entry.operation),
    );
    if (!confirmed) {
      throw new Error(`Cancelled: ${summary}. Nothing was applied.`);
    }
  }

  if (destructive.length > 0) {
    // The dialog is time for something else to change the files, and the plans
    // were built before it. Refuse if a source changed or a move destination
    // appeared under us.
    const changed = new Set<string>();
    for (const { absPath, destinationAbsPath, operation } of destructive) {
      const plan = plans.get(absPath);
      const current = await readCurrentContent(
        absPath,
        options.bufferOverrides,
      );
      if (!plan || current !== plan.original) {
        changed.add(formatDestructiveOperation(operation));
      }
      if (destinationAbsPath !== undefined) {
        const destinationCurrent = await readCurrentContent(
          destinationAbsPath,
          options.bufferOverrides,
        );
        if (destinationCurrent !== undefined) {
          changed.add(formatDestructiveOperation(operation));
        }
      }
    }
    if (changed.size > 0) {
      throw new Error(
        `Files changed while the confirmation was open: ${[...changed].join(", ")}. Nothing was applied.`,
      );
    }
  }

  // 6. Capture undo/redo information before committing.
  const snapshot = createCheckpoint(Array.from(plans.values()));

  // 7. Commit the plans.
  await options.assertBuffersCurrent?.(Array.from(plans.keys()));

  let committed: { modified: number; created: number; deleted: number };
  try {
    committed = await commitPlans(
      rootDir,
      plans.values(),
      options.assertBuffersCurrent,
      options.bufferOverrides,
    );
  } catch (err) {
    // The edit may have landed even though it was reported as failed (a refused
    // bulk edit, or a failed save). Carry the snapshot so the caller can offer
    // Undo for a change the user can see; mark the files whose new text stayed
    // in the buffer, so Undo judges them by its content, not by the disk.
    if (
      err instanceof ApplyFailure &&
      err.phase === "after-edit" &&
      err.attributable !== false
    ) {
      const unsaved = new Map(
        (err.unsaved ?? []).map((file) => [file.relPath, file.disk]),
      );
      err.checkpoint = {
        files: snapshot.map((file) =>
          unsaved.has(file.relPath)
            ? {
                ...file,
                unsaved: true,
                diskAtFailure: unsaved.get(file.relPath),
              }
            : file,
        ),
      };
      throw err;
    }
    throw err;
  }
  const { modified, created, deleted } = committed;

  return {
    modified,
    created,
    deleted,
    fuzzy,
    checkpoint: { files: snapshot },
    failed,
    editedInPreview: editedInPreview.length > 0 ? editedInPreview : undefined,
  };
}

// ============================================================================
// Public API: undo / redo
// ============================================================================

/**
 * Restores a checkpoint's file contents in the given direction.
 *
 * Undo restores the pre-apply contents. Redo restores the post-apply contents.
 * Files whose expected state has changed are treated as conflicts and require
 * explicit confirmation before anything is written.
 */
export async function applySnapshot(
  rootDir: string,
  files: FileSnapshot[],
  direction: "undo" | "redo",
  options: SnapshotOptions = {},
): Promise<ApplySummary> {
  const plans: FilePlan[] = [];
  const conflicts: string[] = [];

  // 1. Prepare the plans and detect changes since the checkpoint.
  for (const file of files) {
    const target = direction === "undo" ? file.before : file.after;
    const expected = direction === "undo" ? file.after : file.before;

    const { absPath } = await resolveFile(rootDir, file.relPath);

    const currentContent = await readCurrentContent(
      absPath,
      options.bufferOverrides,
      false,
    );

    const currentExists = currentContent !== undefined;

    if (currentExists && currentContent !== expected) {
      conflicts.push(file.relPath);
    }

    // The target state does not contain this file, so delete it if present.
    if (target === undefined) {
      if (currentExists) {
        plans.push({
          absPath,
          relPath: file.relPath,
          existed: true,
          original: currentContent,
          content: "",
          deleted: true,
          // The pre-check above reads the disk; re-read it synchronously right
          // before the edit, because a delete removes whatever is there now.
          checkDisk: true,
          diskOriginal:
            direction === "undo"
              ? file.unsaved === true
                ? file.diskAtFailure
                : file.after
              : file.before,
        });
      }

      continue;
    }

    // Undo/redo writes through whatever the path is now; a file that became a
    // hard link since the checkpoint was recorded must not be rewritten
    // through the other name (that is how `.env` used to be clobbered).
    await assertWritableTarget(absPath, file.relPath);

    plans.push({
      absPath,
      relPath: file.relPath,
      existed: currentExists,
      original: currentContent,
      content: target,
      deleted: false,
    });
  }

  // 2. Ask for confirmation before overwriting conflicting changes.
  if (conflicts.length > 0) {
    const action = direction === "undo" ? "Undo" : "Redo";

    if (!options.confirmConflict) {
      throw new Error(
        `Files changed since this write block was recorded: ${conflicts.join(", ")}. ` +
          `${action} cancelled; revert those files by hand first.`,
      );
    }

    const confirmed = await options.confirmConflict(conflicts);

    if (!confirmed) {
      throw new Error(
        `${action} cancelled: ${conflicts.join(", ")} changed since the write block was applied.`,
      );
    }
  }

  // 3. Commit the restored state.
  await options.assertBuffersCurrent?.(plans.map((plan) => plan.absPath));

  const { modified, created, deleted } = await commitPlans(
    rootDir,
    plans,
    options.assertBuffersCurrent,
    options.bufferOverrides,
    false,
  );

  return { modified, created, deleted, fuzzy: 0 };
}
