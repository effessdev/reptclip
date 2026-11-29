// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { commitPlans } from "./commit";
import { assertWritableTarget, readCurrentContent } from "./files";
import { parseDiffBlocks } from "./parser";
import { resolveFile } from "./paths";
import { buildFilePlans, createCheckpoint } from "./plans";
import type {
  ApplyOptions,
  ApplyResult,
  ApplySummary,
  FilePlan,
  FileSnapshot,
  SnapshotOptions,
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
  FileSnapshot,
  SnapshotOptions,
} from "./types";

export { findBufferOverride } from "./files";
export { fingerprintDiff, parseDiffBlocks } from "./parser";

// ============================================================================
// Public API: applying diffs
// ============================================================================

/**
 * Applies Search/Replace diff blocks copied from an LLM chat.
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
export async function applyDiffs(
  rootDir: string,
  text: string,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  // 1. Parse and validate the incoming diff.
  const blocks = parseDiffBlocks(text);

  if (blocks.length === 0) {
    throw new Error(
      "Clipboard does not contain any supported diff operations.",
    );
  }

  await validateSuspiciousReplacements(blocks, options);

  // 2. Resolve all paths and enforce path restrictions.
  const { targets, destinations } = await resolveAndValidatePaths(
    rootDir,
    blocks,
  );

  // 3. Confirm potentially dangerous .gitignore changes.
  await validateGitignoreEdits(blocks, targets, destinations, options);

  // 4. Simulate all operations without modifying files.
  const { plans, fuzzy } = await buildFilePlans(
    rootDir,
    blocks,
    targets,
    destinations,
    options,
  );

  // 5. Capture undo/redo information before committing.
  const snapshot = createCheckpoint(plans.values());

  // 6. Commit the plans.
  options.assertBuffersCurrent?.();

  const { modified, created, deleted } = await commitPlans(
    rootDir,
    plans.values(),
    options.assertBuffersCurrent,
  );

  return {
    modified,
    created,
    deleted,
    fuzzy,
    checkpoint: { files: snapshot },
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
        `Files changed since this diff was recorded: ${conflicts.join(", ")}. ` +
          `${action} cancelled; revert those files by hand first.`,
      );
    }

    const confirmed = await options.confirmConflict(conflicts);

    if (!confirmed) {
      throw new Error(
        `${action} cancelled: ${conflicts.join(", ")} changed since the diff was applied.`,
      );
    }
  }

  // 3. Commit the restored state.
  options.assertBuffersCurrent?.();

  const { modified, created, deleted } = await commitPlans(
    rootDir,
    plans,
    options.assertBuffersCurrent,
  );

  return { modified, created, deleted, fuzzy: 0 };
}
