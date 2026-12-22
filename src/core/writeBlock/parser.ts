// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as crypto from "crypto";
import type { WriteBlock } from "./types";

const SEARCH_MARKER = "<<<<<<< SEARCH";
export const SEPARATOR = "=======";
const REPLACE_MARKER = ">>>>>>> REPLACE";

/**
 * Parses Search/Replace blocks and standalone move/delete/clear operations.
 *
 * Outside a block, every non-empty line is treated as a candidate file path.
 * The line immediately preceding a SEARCH marker identifies the target.
 * Consecutive blocks for the same file reuse the last resolved path.
 *
 * Standalone moves use the source path, then `to`, then the destination path.
 * Standalone deletes use the source path, then `delete`.
 */
export function parseWriteBlocks(text: string): WriteBlock[] {
  const blocks: WriteBlock[] = [];
  const lines = text.split(/\r?\n/);

  let state: "outside" | "search" | "replace" | "moveDestination" = "outside";
  let currentFile: string | undefined;
  let candidatePath: string | undefined;
  let moveSource: string | undefined;
  let searchLines: string[] = [];
  let replaceLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (state === "moveDestination") {
      if (line === "" || trimmed.startsWith("```")) {
        continue;
      }
      if (moveSource) {
        blocks.push({
          file: moveSource,
          destination: line,
          search: "",
          replace: "",
          kind: "move",
        });
      }
      moveSource = undefined;
      candidatePath = undefined;
      state = "outside";
      continue;
    }

    if (state === "outside") {
      if (trimmed.startsWith(SEARCH_MARKER)) {
        state = "search";
        searchLines = [];
        continue;
      }

      if (trimmed.startsWith("```") || line === "") {
        continue;
      }

      if (line === "delete" && candidatePath) {
        blocks.push({
          file: candidatePath,
          search: "",
          replace: "",
          kind: "delete",
        });
        candidatePath = undefined;
        continue;
      }

      if (line === "clear" && candidatePath) {
        blocks.push({
          file: candidatePath,
          search: "",
          replace: "",
          kind: "clear",
        });
        candidatePath = undefined;
        continue;
      }

      if (line === "to" && candidatePath) {
        moveSource = candidatePath;
        candidatePath = undefined;
        state = "moveDestination";
        continue;
      }

      candidatePath = line;
      continue;
    }

    if (state === "search") {
      if (trimmed === SEPARATOR) {
        state = "replace";
        replaceLines = [];
        continue;
      }

      searchLines.push(line);
      continue;
    }

    // state === "replace"
    if (trimmed.startsWith(REPLACE_MARKER)) {
      const file = candidatePath ?? currentFile;

      if (!file) {
        throw new Error(
          "Found a SEARCH/REPLACE block with no file path before it.",
        );
      }

      blocks.push({
        file,
        search: searchLines.join("\n"),
        replace: replaceLines.join("\n"),
      });

      currentFile = file;
      candidatePath = undefined;
      state = "outside";
      continue;
    }

    replaceLines.push(line);
  }

  if (state === "moveDestination") {
    throw new Error("Truncated write block: move destination is missing.");
  }

  if (state !== "outside") {
    throw new Error(
      "Truncated write block: a SEARCH/REPLACE block is not closed.",
    );
  }

  return blocks;
}

/**
 * Reconstructs a single parsed block's original command text, so a block
 * that failed during planning can be reported back verbatim for a retry.
 */
export function formatWriteBlock(block: WriteBlock): string {
  if (block.kind === "delete") {
    return `${block.file}\ndelete`;
  }

  if (block.kind === "clear") {
    return `${block.file}\nclear`;
  }

  if (block.kind === "move") {
    return `${block.file}\nto\n${block.destination ?? ""}`;
  }

  return [
    block.file,
    SEARCH_MARKER,
    block.search,
    SEPARATOR,
    block.replace,
    REPLACE_MARKER,
  ].join("\n");
}

/**
 * Stable content hash derived from parsed write blocks rather than raw
 * block text. This makes line-ending and surrounding-fence differences
 * irrelevant.
 */
export function fingerprintWriteBlocks(text: string): string {
  const blocks = parseWriteBlocks(text);

  if (blocks.length === 0) {
    throw new Error(
      "Input does not contain any supported write block operations.",
    );
  }

  const canonical = blocks
    .map(
      (block) =>
        `${block.kind ?? "replace"}\u0000${block.file}\u0000${block.destination ?? ""}\u0000${block.search}\u0000${block.replace}`,
    )
    .join("\u0001");

  return crypto.createHash("sha256").update(canonical).digest("hex");
}
