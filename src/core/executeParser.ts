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
//
// Header matching is loose and case-insensitive: whitespace, tabs,
// asterisks, underscores, and backticks are stripped out entirely (so
// markdown emphasis or inline code wrapped around the header doesn't matter),
// leading hyphens and `>` symbols are stripped (so a list-item marker or
// blockquote prefix doesn't matter), and the normalized text is lowercased.
const FIRST_LINE = /^(.*?)(?:\r?\n|$)/;
const NORMALIZED_HEADER = /^block-type:(read|write)$/;
const NORMALIZED_ANOTHER_HEADER = /^block-type:(?:read|write)?$/;

function normalizeHeaderLine(line: string): string {
  return line
    .replace(/[\s*_`]/g, "")
    .replace(/^[->]+/, "")
    .toLowerCase();
}

/**
 * Accept an execute block when the whole clipboard is wrapped in a Markdown
 * code fence. The opening fence may contain an info string and must use at
 * least three backticks or tildes. The closing fence must use the same
 * character and at least as many characters.
 */
function unwrapCodeBlock(text: string): string {
  const first = FIRST_LINE.exec(text)!;
  const opening = /^ {0,3}(`{3,}|~{3,})([^`~]*)$/.exec(first[1]);
  if (!opening) {
    return text;
  }

  const openingFence = opening[1];
  const openingLength = openingFence.length;
  const openingCharacter = openingFence[0];
  const inner = text.slice(first[0].length);
  if (inner.length === 0) {
    return text;
  }

  let end = inner.length;
  if (inner.endsWith("\r\n")) {
    end -= 2;
  } else if (inner.endsWith("\n") || inner.endsWith("\r")) {
    end -= 1;
  }

  const lastLf = inner.lastIndexOf("\n", end - 1);
  const closingStart = lastLf + 1;
  const closingLine = inner.slice(closingStart, end);
  const closing = new RegExp(`^ {0,3}(${openingCharacter}{3,})[ \t]*$`).exec(
    closingLine,
  );
  if (!closing || closing[1].length < openingLength) {
    return text;
  }

  return inner.slice(0, closingStart);
}

/** The error for text that does not start with a `block-type:` line. */
export const MISSING_HEADER_MESSAGE =
  'Clipboard must start with "block-type: read" or "block-type: write".';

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
    if (
      state === "outside" &&
      NORMALIZED_ANOTHER_HEADER.test(normalizeHeaderLine(line))
    ) {
      return true;
    }
  }
  return false;
}

export function parseExecuteBlock(text: string): ParsedExecuteBlock {
  // One leading blank line is tolerated: copying a block out of a chat often
  // includes the empty line after the fence. A byte-order mark can sit before
  // the header or before those lines, so it is removed after them.
  const clean = text.replace(/^\s*\r?\n/, "").replace(/^\uFEFF+/, "");
  const unwrapped = unwrapCodeBlock(clean);
  const content = unwrapped.replace(/^\s*\r?\n/, "").replace(/^\uFEFF+/, "");
  const lineMatch = FIRST_LINE.exec(content)!;
  const headerMatch = NORMALIZED_HEADER.exec(normalizeHeaderLine(lineMatch[1]));
  if (!headerMatch) {
    throw new Error(MISSING_HEADER_MESSAGE);
  }
  const body = content.slice(lineMatch[0].length);
  // Running only the first block would silently ignore the rest, so refuse.
  if (hasSecondBlockHeader(body)) {
    throw new Error(
      "Clipboard contains more than one block. Paste one block-type block at a time.",
    );
  }
  return {
    blockType: headerMatch[1] as ExecuteBlockType,
    body,
  };
}
