// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { createEmbeddingGuard } from "../gitignoreScanner";
import { assertWritableTarget } from "./files";
import {
  aliasesProtectionFile,
  isProtectionFile,
  resolveFile,
  stripAdsSuffix,
} from "./paths";
import { SEPARATOR } from "./parser";
import type { ApplyOptions, DiffBlock, ResolvedPath } from "./types";

/**
 * Detects REPLACE blocks containing a separator line.
 *
 * Such a line can indicate that the parser swallowed an intended SEARCH
 * separator, so the host must explicitly confirm the operation.
 */
export async function validateSuspiciousReplacements(
  blocks: DiffBlock[],
  options: ApplyOptions,
): Promise<void> {
  const suspiciousReplace = [
    ...new Set(
      blocks
        .filter(
          (block) =>
            block.kind === undefined &&
            block.replace
              .split(/\r?\n/)
              .some((line) => line.trim() === SEPARATOR),
        )
        .map((block) => block.file),
    ),
  ];

  if (suspiciousReplace.length === 0) {
    return;
  }

  if (!options.confirmSuspiciousReplace) {
    throw new Error(
      `Refusing to apply: the REPLACE block for ${suspiciousReplace.join(", ")} ` +
        'contains a "=======" line, which usually means a SEARCH separator was ' +
        "swallowed. Split the edit into separate blocks or confirm explicitly.",
    );
  }

  const confirmed = await options.confirmSuspiciousReplace(suspiciousReplace);

  if (!confirmed) {
    throw new Error(
      `Apply cancelled: the "=======" line in ${suspiciousReplace.join(", ")} was not confirmed.`,
    );
  }
}

/**
 * Resolves all source and destination paths and checks whether they are
 * eligible for modification according to the embedding/gitignore guard.
 */
export async function resolveAndValidatePaths(
  rootDir: string,
  blocks: DiffBlock[],
): Promise<{
  targets: ResolvedPath[];
  destinations: (ResolvedPath | undefined)[];
}> {
  const targets: ResolvedPath[] = [];
  const destinations: (ResolvedPath | undefined)[] = [];

  const refusedPaths = new Map<string, string>();
  const isEmbeddable = createEmbeddingGuard(rootDir);

  for (const block of blocks) {
    const target = await resolveFile(rootDir, block.file);
    targets.push(target);

    // Deleting or moving one name of a hard link leaves the other names
    // intact; only operations that rewrite content go through the
    // writable-target check (the destination of a move is created, and an
    // existing destination is rejected by the plan itself).
    if (block.kind === undefined) {
      await assertWritableTarget(target.absPath, block.file);
    }

    const verdict = await isEmbeddable(stripAdsSuffix(block.file));

    if (!verdict.ok) {
      refusedPaths.set(block.file, verdict.reason ?? "not a trackable path");
    }

    if (block.kind === "move") {
      if (!block.destination || block.destination.trim() === "") {
        throw new Error(`Move from ${block.file} has no destination path.`);
      }

      const destination = await resolveFile(rootDir, block.destination);
      destinations.push(destination);

      const destVerdict = await isEmbeddable(
        stripAdsSuffix(block.destination!),
      );

      if (!destVerdict.ok) {
        refusedPaths.set(
          block.destination!,
          destVerdict.reason ?? "not a trackable path",
        );
      }
    } else {
      destinations.push(undefined);
    }
  }

  if (refusedPaths.size > 0) {
    const details = [...refusedPaths.entries()]
      .map(([file, reason]) => `${file} (${reason})`)
      .join(", ");

    throw new Error(
      `Refusing to write paths .gitignore excludes from context: ${details}. ` +
        "Diffs can only touch tracked files — untrack them in .gitignore first if you want ReptClip to manage them.",
    );
  }

  return { targets, destinations };
}

/**
 * Requires explicit confirmation before any operation that touches a
 * `.gitignore` file.
 */
export async function validateGitignoreEdits(
  blocks: DiffBlock[],
  targets: ResolvedPath[],
  destinations: (ResolvedPath | undefined)[],
  options: ApplyOptions,
): Promise<void> {
  // Judge the path the write really lands on, not just the spelling: a link
  // named `ignore-mirror` can point at `.gitignore`, and editing it then
  // un-ignores files with no dialog at all.
  const gitignoreTouches = new Set<string>();

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    const target = targets[index];

    if (
      isProtectionFile(block.file) ||
      isProtectionFile(target.realRelPath) ||
      (await aliasesProtectionFile(target.absPath))
    ) {
      gitignoreTouches.add(block.file);
    }

    const destination = destinations[index];

    if (
      block.kind === "move" &&
      block.destination &&
      destination &&
      (isProtectionFile(block.destination) ||
        isProtectionFile(destination.realRelPath) ||
        (await aliasesProtectionFile(destination.absPath)))
    ) {
      gitignoreTouches.add(block.destination);
    }
  }

  if (gitignoreTouches.size === 0) {
    return;
  }

  const files = [...gitignoreTouches];

  if (!options.confirmGitignoreEdits) {
    throw new Error(
      `Refusing to modify ${files.join(", ")} without confirmation ` +
        "(.gitignore/.reptclipignore). Changing an ignore file can un-ignore " +
        "sensitive files such as .env. Confirm explicitly to proceed.",
    );
  }

  const confirmed = await options.confirmGitignoreEdits(files);

  if (!confirmed) {
    throw new Error(
      `Apply cancelled: changes to ${files.join(", ")} were not confirmed.`,
    );
  }
}
