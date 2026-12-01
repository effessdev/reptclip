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
//
// Chat clients decorate copied text: a list bullet, a quote marker, bold,
// inline code, a whole fenced code block, a different case, or a space before
// the colon. Those are rendering artifacts, not content, so the decoration is
// removed before the header is read. The key and the type stay single tokens:
// nothing after the type is accepted, so a prose line cannot become a header.
const HEADER = /^block-type[ \t]*:[ \t]*(read|write)$/i;
const HEADER_WITHOUT_TYPE = /^block-type[ \t]*:$/i;
const HEADER_LIKE = /^block-type[ \t]*:(?:[ \t]*(?:read|write))?$/i;
const FENCE = /^(`{3,}|~{3,})(?:[^`~]*)$/;
const READ_COMMAND = /^(?:cat|grep|read-lines)(?:[ \t]|$)/;

// Outermost pairs first: `**bold**` must be unwrapped before `*italic*`, which
// would otherwise leave one leading asterisk behind.
const WRAPPERS = [
  ["**", "**"],
  ["__", "__"],
  ["`", "`"],
  ["*", "*"],
  ["_", "_"],
] as const;

function stripDecoration(line: string): string {
  let text = line.trim();
  let changed = true;
  while (changed) {
    changed = false;
    // A list bullet, a numbered item or a quote marker (possibly nested) in
    // front of a copied block is not part of the header.
    const withoutMarker = text
      .replace(/^(?:(?:[-*+>]|\d+[.)])[ \t]+|>[ \t]?)/, "")
      .trim();
    if (withoutMarker !== text) {
      text = withoutMarker;
      changed = true;
    }
    for (const [open, close] of WRAPPERS) {
      if (
        text.length >= open.length + close.length &&
        text.startsWith(open) &&
        text.endsWith(close)
      ) {
        text = text.slice(open.length, text.length - close.length).trim();
        changed = true;
      }
    }
  }
  return text;
}

function firstLine(text: string): { line: string; rest: string } {
  const index = text.indexOf("\n");
  if (index === -1) {
    return { line: text.replace(/\r$/, ""), rest: "" };
  }
  return {
    line: text.slice(0, index).replace(/\r$/, ""),
    rest: text.slice(index + 1),
  };
}

// A leading blank line is tolerated: copying a block out of a chat often
// includes the empty line after the fence. A byte-order mark can sit before
// the header or before those lines, so it is removed after them too.
function normalizeStart(text: string): string {
  return text
    .replace(/^\uFEFF+/, "")
    .replace(/^(?:[ \t]*\r?\n)+/, "")
    .replace(/^\uFEFF+/, "");
}

/**
 * Removes one fenced code block that wraps the whole clipboard. The fence must
 * close on the last non-blank line; anything after it is refused, because it
 * would otherwise silently become part of the body. Line endings inside the
 * fence are preserved verbatim.
 */
function unwrapFence(text: string): string {
  const opener = FENCE.exec(firstLine(text).line.trim());
  if (opener === null) {
    return text;
  }
  const marker = opener[1];
  const closing = new RegExp(`^${marker[0]}{${marker.length},}$`);
  const trimmed = text.replace(/\s+$/, "");
  const closerStart = trimmed.lastIndexOf("\n") + 1;
  const closerLine = trimmed.slice(closerStart).trim();
  const bodyStart = text.indexOf("\n");
  if (
    closerStart === 0 ||
    bodyStart === -1 ||
    bodyStart + 1 > closerStart ||
    !closing.test(closerLine)
  ) {
    throw new Error(
      "Clipboard starts with a code fence but does not end with one. Copy the whole fenced block, or copy only the lines between the fences.",
    );
  }
  return normalizeStart(text.slice(bodyStart + 1, closerStart));
}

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
      /block-type/i.test(line) &&
      HEADER_LIKE.test(stripDecoration(line))
    ) {
      return true;
    }
  }
  return false;
}

/** True when the body contains a complete SEARCH/REPLACE span. */
function hasDiffSpan(body: string): boolean {
  let search = false;
  let replace = false;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("<<<<<<< SEARCH")) {
      search = true;
    } else if (line.startsWith(">>>>>>> REPLACE")) {
      replace = true;
    }
    if (search && replace) {
      return true;
    }
  }
  return false;
}

/**
 * True when the body is nothing but read commands. A write body also starts
 * with a path, and a path may be named `cat` or `cat notes.md`; the operation
 * keyword that follows (`to`, `delete`) is what tells the two apart, so a
 * single matching line is not enough.
 */
function bodyIsReadCommands(body: string): boolean {
  let commands = 0;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") {
      continue;
    }
    if (!READ_COMMAND.test(line)) {
      return false;
    }
    commands++;
  }
  return commands > 0;
}

export function parseExecuteBlock(text: string): ParsedExecuteBlock {
  let clean = normalizeStart(text);
  if (FENCE.test(firstLine(clean).line.trim())) {
    clean = unwrapFence(clean);
  }

  const { line, rest } = firstLine(clean);
  const header = stripDecoration(line);
  const match = HEADER.exec(header);
  if (match === null) {
    if (HEADER_WITHOUT_TYPE.test(header)) {
      throw new Error(
        'The block type is missing. Put it on the same line: "block-type: read" or "block-type: write".',
      );
    }
    if (header === "") {
      throw new Error(
        'Clipboard is empty. Paste a block that starts with "block-type: read" or "block-type: write".',
      );
    }
    throw new Error(
      'Clipboard must start with "block-type: read" or "block-type: write". Remove any text above the header.',
    );
  }
  const blockType = match[1].toLowerCase() as ExecuteBlockType;
  // Running only the first block would silently ignore the rest, so refuse.
  if (hasSecondBlockHeader(rest)) {
    throw new Error(
      "Clipboard contains more than one block. Paste one block-type block at a time.",
    );
  }
  // A mixed paste is refused by the pipelines too, but a header that says the
  // wrong thing deserves the header's name, not a command or diff error.
  if (blockType === "read" && hasDiffSpan(rest)) {
    throw new Error(
      'This is a write block: the header says read, but the body contains <<<<<<< SEARCH and >>>>>>> REPLACE markers. Change the header to "block-type: write".',
    );
  }
  if (blockType === "write" && !hasDiffSpan(rest) && bodyIsReadCommands(rest)) {
    throw new Error(
      'This is a read block: the header says write, but the body contains only read commands. Change the header to "block-type: read".',
    );
  }
  return {
    blockType,
    body: rest,
  };
}
