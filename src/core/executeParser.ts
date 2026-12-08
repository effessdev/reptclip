// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export type ExecuteBlockType = "read" | "write";

export interface ParsedExecuteBlock {
  blockType: ExecuteBlockType;
  body: string;
}

// The clipboard is exactly one block, and its type is detected from its
// content; there is no header. A block is a read block when it contains read
// commands (`cat`, `outline`, `grep`, `read-lines`) and a write block when it
// contains write operations (a SEARCH/REPLACE span, or a bare `to`, `clear`,
// or `delete` line). A block that contains both kinds is refused, because the
// two kinds run through different pipelines and a paste can never be both.
const FIRST_LINE = /^(.*?)(?:\r?\n|$)/;
const SEARCH_MARKER = "<<<<<<< SEARCH";
const SEPARATOR = "=======";
const REPLACE_MARKER = ">>>>>>> REPLACE";
const READ_COMMANDS = new Set(["cat", "outline", "grep", "read-lines"]);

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

/** Blank lines and stray code-fence lines carry no meaning in a block body. */
function isIgnorable(trimmed: string): boolean {
  return trimmed === "" || trimmed.startsWith("```");
}

/**
 * Whether a line opens a write operation: a SEARCH marker, or a bare `to`,
 * `delete`, or `clear`. The bare words must match the whole line exactly,
 * the same way the diff parser matches them.
 */
function startsWriteOperation(raw: string): boolean {
  return (
    raw.trim().startsWith(SEARCH_MARKER) ||
    raw === "to" ||
    raw === "delete" ||
    raw === "clear"
  );
}

function isReadCommand(trimmed: string): boolean {
  return READ_COMMANDS.has(trimmed.split(/\s+/, 1)[0]);
}

/**
 * A path line in a write block can begin with a read-command word (a file
 * named "cat notes.md", say). It is a path, not a read command, when the next
 * meaningful line starts a write operation.
 */
function isPathForWriteOperation(lines: string[], index: number): boolean {
  for (let i = index + 1; i < lines.length; i++) {
    if (isIgnorable(lines[i].trim())) {
      continue;
    }
    return startsWriteOperation(lines[i]);
  }
  return false;
}

function shorten(line: string): string {
  return line.length > 60 ? `${line.slice(0, 57)}...` : line;
}

/**
 * Decides whether a body is a read or a write block. Inside a SEARCH/REPLACE
 * span every line is file content and is never inspected, so a replacement
 * that happens to contain `cat a.ts` does not count as a read command. The
 * span state machine mirrors the diff applier: a SEARCH span opens only
 * outside another span, `=======` moves it to REPLACE, and only a REPLACE
 * marker closes it. The line after a bare `to` is a destination path and is
 * skipped for the same reason.
 *
 * A body with no signal of either kind is refused, and so is a body with
 * both, because running only one half would silently ignore the other.
 */
function detectBlockType(body: string): ExecuteBlockType {
  const lines = body.split(/\r?\n/);
  let state: "outside" | "search" | "replace" = "outside";
  let awaitingDestination = false;
  let firstRead: string | undefined;
  let firstWrite: string | undefined;
  // Strict structure check for write blocks: every line outside a span must be
  // a path followed by an operation, or a move destination. `pending` is the
  // last path line still waiting for its operation.
  let pending: { line: number; text: string } | undefined;
  let seenSpan = false;
  const problems: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if (state === "search") {
      if (line === SEPARATOR) {
        state = "replace";
      }
      continue;
    }
    if (state === "replace") {
      if (line.startsWith(REPLACE_MARKER)) {
        state = "outside";
      }
      continue;
    }

    if (isIgnorable(line)) {
      continue;
    }
    if (awaitingDestination) {
      awaitingDestination = false;
      continue;
    }

    const lineNumber = i + 1;
    if (line.startsWith(SEARCH_MARKER)) {
      if (firstWrite === undefined) {
        firstWrite = line;
      }
      // A SEARCH with no path of its own reuses the previous span's path, as
      // the diff parser does; the very first one has nothing to reuse.
      if (pending === undefined && !seenSpan) {
        problems.push(
          `line ${lineNumber}: SEARCH marker has no file path above it`,
        );
      }
      pending = undefined;
      seenSpan = true;
      state = "search";
      continue;
    }
    if (raw === "to" || raw === "delete" || raw === "clear") {
      if (firstWrite === undefined) {
        firstWrite = line;
      }
      if (pending === undefined) {
        problems.push(`line ${lineNumber}: "${raw}" has no file path above it`);
      }
      pending = undefined;
      awaitingDestination = raw === "to";
      continue;
    }
    if (line === SEPARATOR || line.startsWith(REPLACE_MARKER)) {
      if (firstWrite === undefined) {
        firstWrite = line;
      }
      problems.push(
        `line ${lineNumber}: "${shorten(line)}" appears outside a SEARCH/REPLACE span`,
      );
      continue;
    }
    if (isReadCommand(line) && !isPathForWriteOperation(lines, i)) {
      if (firstRead === undefined) {
        firstRead = line;
      }
      continue;
    }
    // Anything else is a candidate path. A second one before the first got an
    // operation means the first was not a path at all.
    if (pending !== undefined) {
      problems.push(
        `line ${pending.line}: "${shorten(pending.text)}" is not a path followed by a write command`,
      );
    }
    pending = { line: lineNumber, text: line };
  }
  if (pending !== undefined) {
    problems.push(
      `line ${pending.line}: "${shorten(pending.text)}" is not followed by a write command`,
    );
  }

  if (firstRead !== undefined && firstWrite !== undefined) {
    throw new Error(
      `Clipboard mixes read and write operations (read: "${shorten(firstRead)}"; write: "${shorten(firstWrite)}"). A block must be all read commands or all write operations; paste one block at a time.`,
    );
  }
  if (firstWrite !== undefined) {
    if (problems.length > 0) {
      const shown = problems.slice(0, 5).join("; ");
      const more =
        problems.length > 5 ? ` (and ${problems.length - 5} more)` : "";
      throw new Error(
        `Invalid write commands: ${shown}${more}. Nothing was changed. Line numbers count from the first command.`,
      );
    }
    return "write";
  }
  if (firstRead !== undefined) {
    return "read";
  }
  throw new Error(
    "Could not tell whether the clipboard is a read block or a write block. A read block uses cat, outline, grep, or read-lines; a write block uses a path followed by SEARCH/REPLACE markers, or a path followed by to, clear, or delete.",
  );
}

export function parseExecuteBlock(text: string): ParsedExecuteBlock {
  // One leading blank line is tolerated: copying a block out of a chat often
  // includes the empty line after the fence. A byte-order mark can sit before
  // the first line or before those blank lines, so it is removed after them.
  const clean = text.replace(/^\s*\r?\n/, "").replace(/^\uFEFF+/, "");
  const unwrapped = unwrapCodeBlock(clean);
  const body = unwrapped.replace(/^\s*\r?\n/, "").replace(/^\uFEFF+/, "");
  return { blockType: detectBlockType(body), body };
}
