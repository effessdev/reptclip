// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import { isSameFile, readCurrentContent } from "./files";
import { findMatch } from "./matcher";
import { formatWriteBlock } from "./parser";
import type {
  ApplyOptions,
  FailedCommand,
  FilePlan,
  FileSnapshot,
  ResolvedPath,
  WriteBlock,
} from "./types";

/**
 * Creates the initial plan for a file.
 *
 * A plan tracks both the original state and the content resulting from
 * applying all operations encountered so far.
 */
function createFilePlan(
  rootDir: string,
  absPath: string,
  original: string | undefined,
): FilePlan {
  return {
    absPath,
    relPath: path
      .relative(path.resolve(rootDir), absPath)
      .split(path.sep)
      .join("/"),
    existed: original !== undefined,
    original,
    content: original ?? "",
    deleted: false,
  };
}

/**
 * Loads a file's current content and creates its initial plan.
 */
async function getOrCreatePlan(
  plans: Map<string, FilePlan>,
  rootDir: string,
  absPath: string,
  overrides: Map<string, string> | undefined,
): Promise<FilePlan> {
  let plan = plans.get(absPath);

  if (!plan) {
    const original = await readCurrentContent(absPath, overrides);
    plan = createFilePlan(rootDir, absPath, original);
    plans.set(absPath, plan);
  }

  return plan;
}

/**
 * Applies a standalone delete operation to a file plan.
 */
function applyDeleteBlock(block: WriteBlock, plan: FilePlan): void {
  if (!plan.existed) {
    throw new Error(`Cannot delete ${block.file}: the file does not exist.`);
  }

  plan.deleted = true;
}

/**
 * Applies a standalone clear operation to a file plan: empties its content
 * in place instead of deleting and recreating the file, so an editor's
 * Undo/Redo stack stays intact across the operation.
 */
function applyClearBlock(block: WriteBlock, plan: FilePlan): void {
  if (!plan.existed) {
    throw new Error(`Cannot clear ${block.file}: the file does not exist.`);
  }

  plan.content = "";
}

/**
 * Applies a standalone move operation to the source and destination plans.
 */
async function applyMoveBlock(
  block: WriteBlock,
  plan: FilePlan,
  destination: ResolvedPath,
  plans: Map<string, FilePlan>,
  rootDir: string,
  overrides: Map<string, string> | undefined,
): Promise<void> {
  if (!plan.existed) {
    throw new Error(`Cannot move ${block.file}: the file does not exist.`);
  }

  if (destination.absPath === plan.absPath) {
    throw new Error(
      `Cannot move ${block.file}: source and destination are the same path.`,
    );
  }

  // On a case-insensitive volume `foo.ts` and `Foo.ts` are one file, so a
  // case-only rename cannot be expressed as create+delete. Say that plainly
  // instead of claiming the paths are identical.
  if (
    destination.absPath.toLowerCase() === plan.absPath.toLowerCase() &&
    (await isSameFile(plan.absPath, destination.absPath))
  ) {
    throw new Error(
      `Cannot move ${block.file} to ${block.destination}: the names differ only ` +
        "by letter case, and this filesystem treats them as the same file. " +
        "Rename it in your editor instead.",
    );
  }

  const destinationPlan = await getOrCreatePlan(
    plans,
    rootDir,
    destination.absPath,
    overrides,
  );

  if (destinationPlan.existed) {
    throw new Error(
      `Cannot move ${block.file} to ${block.destination}: destination already exists.`,
    );
  }

  destinationPlan.existed = false;
  destinationPlan.original = undefined;
  destinationPlan.content = plan.content;
  destinationPlan.deleted = false;

  plan.deleted = true;
}

/**
 * Applies a SEARCH/REPLACE block to an existing file plan.
 */
function applyReplaceBlock(block: WriteBlock, plan: FilePlan): boolean {
  if (block.search === "") {
    // Empty SEARCH: create a new file or append to a file being created.
    if (plan.existed && plan.content.trim() !== "") {
      throw new Error(
        `${block.file} already exists. An empty SEARCH block is only for new files.`,
      );
    }

    plan.content += block.replace;
    return false;
  }

  if (!plan.existed && plan.content === "") {
    throw new Error(
      `No match found for the SEARCH block in ${block.file}: the file does not exist. ` +
        "A file path must be on its own line immediately before <<<<<<< SEARCH.",
    );
  }

  const match = findMatch(
    plan.content,
    block.search,
    block.replace,
    block.file,
  );

  plan.content =
    plan.content.slice(0, match.index) +
    match.replace +
    plan.content.slice(match.index + match.text.length);

  return match.fuzzy;
}

/**
 * Simulates all operations in their original order.
 *
 * No disk changes are made here. All operations must successfully validate
 * before the resulting plans are committed.
 */
export async function buildFilePlans(
  rootDir: string,
  blocks: WriteBlock[],
  targets: ResolvedPath[],
  destinations: (ResolvedPath | undefined)[],
  options: ApplyOptions,
): Promise<{
  plans: Map<string, FilePlan>;
  fuzzy: number;
  /** Content-level failures, each tagged with its block index. Empty unless `options.collectFailures`. */
  failed: Array<FailedCommand & { index: number }>;
}> {
  const plans = new Map<string, FilePlan>();
  let fuzzy = 0;
  const failed: Array<FailedCommand & { index: number }> = [];

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    const block = blocks[blockIndex];
    const { absPath } = targets[blockIndex];

    try {
      const plan = await getOrCreatePlan(
        plans,
        rootDir,
        absPath,
        options.bufferOverrides,
      );

      if (plan.deleted) {
        // A file deleted (or moved away) earlier in the block may be created
        // again by a later empty-SEARCH block; that replaces its content. Any
        // other operation on a deleted file is still an error.
        if (block.kind === undefined && block.search === "") {
          plan.deleted = false;
          plan.content = "";
        } else {
          throw new Error(`Diff edits ${block.file} after it was deleted.`);
        }
      }

      if (block.kind === "delete") {
        applyDeleteBlock(block, plan);
        continue;
      }

      if (block.kind === "clear") {
        applyClearBlock(block, plan);
        continue;
      }

      if (block.kind === "move") {
        await applyMoveBlock(
          block,
          plan,
          destinations[blockIndex]!,
          plans,
          rootDir,
          options.bufferOverrides,
        );
        continue;
      }

      if (applyReplaceBlock(block, plan)) {
        fuzzy++;
      }
    } catch (err) {
      // Content-level errors are only collected when the caller opted in;
      // otherwise this preserves the previous all-or-nothing behavior.
      if (!options.collectFailures) {
        throw err;
      }

      failed.push({
        index: blockIndex,
        file: block.file,
        message: err instanceof Error ? err.message : String(err),
        raw: formatWriteBlock(block),
      });
    }
  }

  return { plans, fuzzy, failed };
}

/**
 * Captures the before/after state of every planned file for undo/redo.
 */
export function createCheckpoint(plans: Iterable<FilePlan>): FileSnapshot[] {
  return Array.from(plans).map((plan) => ({
    relPath: plan.relPath,
    before: plan.existed ? plan.original : undefined,
    after: plan.deleted ? undefined : plan.content,
  }));
}
