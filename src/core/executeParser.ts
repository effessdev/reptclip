// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export type ExecuteBlockType = "read" | "write";

export interface ParsedExecuteBlock {
  blockType: ExecuteBlockType;
  body: string;
}

// The clipboard is exactly one block: a `block-type: read` or
// `block-type: write` header on its own first line, followed by the body
// that header's pipeline should run on. A paste can never mix both kinds.
// The header must be one line: the type may be separated by spaces or tabs,
// but not by a line break, so a split "block-type:" line cannot be mistaken
// for one block and leave a second, differently-typed block unread.
const HEADER_LINE = /^block-type:[ \t]*(read|write)[ \t]*(?:\r?\n|$)/;
const ANOTHER_HEADER = /^block-type:(?:[ \t]*(?:read|write))?[ \t]*$/;

/**
 * A second block header outside a SEARCH/REPLACE span means two blocks were
 * pasted together. The state machine mirrors the diff applier: a SEARCH span
 * opens only outside another span, `=======` moves it to REPLACE, and only a
 * REPLACE marker closes it. Markers in the wrong section are file content.
 * A second header inside a span is left alone for the same reason.
 *
 * An unbalanced body can still hide a header inside its span; that is fine,
 * because the pipelines parse and fail before any file is written.
 */
function hasSecondBlockHeader(body: string): boolean {
  let state: "outside" | "search" | "replace" = "outside";
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (state === "outside" && line.startsWith("<<<<<<< SEARCH")) {
      state = "search";
      continue;
    }
    if (state === "search" && line === "=======") {
      state = "replace";
      continue;
    }
    if (state === "replace" && line.startsWith(">>>>>>> REPLACE")) {
      state = "outside";
      continue;
    }
    if (state === "outside" && ANOTHER_HEADER.test(line)) {
      return true;
    }
  }
  return false;
}

export function parseExecuteBlock(text: string): ParsedExecuteBlock {
  // One leading blank line is tolerated: copying a block out of a chat often
  // includes the empty line after the fence. A byte-order mark can sit before
  // the header or before those lines, so it is removed after them.
  const clean = text
    .replace(/^\s*\r?\n/, "")
    .replace(/^\uFEFF+/, "");
  const match = HEADER_LINE.exec(clean);
  if (!match) {
    if (/^\s*```/.test(clean)) {
      throw new Error(
        "Clipboard starts with a code fence. Copy the block content without the surrounding ``` lines.",
      );
    }
    throw new Error(
      'Clipboard must start with "block-type: read" or "block-type: write".',
    );
  }
  const body = clean.slice(match[0].length);
  // Running only the first block would silently ignore the rest, so refuse.
  if (hasSecondBlockHeader(body)) {
    throw new Error(
      "Clipboard contains more than one block. Paste one block-type block at a time.",
    );
  }
  return {
    blockType: match[1] as ExecuteBlockType,
    body,
  };
}
