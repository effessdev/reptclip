// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { createHash } from "crypto";
import type { OutlineSymbol } from "./types";

/**
 * "outline <path>": the file's map instead of its body — one line per symbol
 * with its kind, qualified name and declaration line. The map exists so a
 * reader can pick the ranges it needs instead of asking for a 400-line file,
 * so it is capped: past this many symbols the section stops and says how many
 * were left out, rather than growing without bound on generated code.
 */
export const MAX_OUTLINE_SYMBOLS = 500;

/**
 * Symbol names come from the file, and a file can contain an identifier of any
 * length. A map line is a pointer to a line number, so the first few hundred
 * characters identify it just as well as ten thousand, and the section stays
 * bounded even for a deliberately absurd source file.
 */
export const MAX_OUTLINE_NAME = 200;

/**
 * How long one provider call may take. A language server that is starting,
 * stuck or gone must not hold the block; past this the file's text is used.
 * The panel's provider has its own cap (the same 1500 today) which expires
 * first and answers `undefined`; core's elapsed-time check only classifies that
 * answer, so lowering this below the panel's cap would race it instead.
 */
export const DEFAULT_OUTLINE_TIMEOUT_MS = 1500;

/**
 * How many consecutive timeouts are tolerated in one block before the provider
 * is treated as unavailable. Two is enough to tell a single slow file from a
 * server that is not answering, and it bounds a block of N outlines to two
 * timeouts plus the cost of reading the rest as text, instead of N timeouts.
 */
export const MAX_OUTLINE_TIMEOUTS = 2;

/**
 * Returned by `withOutlineTimeout` when the deadline passes. A module-level
 * `const` symbol gets a unique type, so comparing against it narrows the union
 * and the caller cannot read a provider result by accident.
 */
export const OUTLINE_TIMEOUT = Symbol("outline-timeout");

/**
 * Resolves with the promise's value, or `OUTLINE_TIMEOUT` once `ms` elapses.
 * The timer is always cleared: a pending one would keep the event loop alive
 * for its full duration after a fast answer.
 */
export async function withOutlineTimeout<T>(
  work: Promise<T>,
  ms: number,
): Promise<T | typeof OUTLINE_TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T | typeof OUTLINE_TIMEOUT>([
      work,
      new Promise<typeof OUTLINE_TIMEOUT>((resolve) => {
        timer = setTimeout(() => resolve(OUTLINE_TIMEOUT), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Prepended (as a blockquote) when no symbol map could be produced. The full
 * file follows, which is correct but not a map; without the note a reader
 * would think it received line numbers it can trust.
 */
export const OUTLINE_FALLBACK_NOTE =
  "No symbol outline is available for this file; the full file follows.";

/**
 * Prepend to a `read-lines` section whose file changed since its outline.
 * Not a refusal: the requested lines are still returned, they just may not be
 * the lines the map promised.
 */
export const STALE_OUTLINE_NOTE =
  "NOTE: this file changed since its outline, so its line numbers may have shifted. Request a new outline before relying on them.";

/**
 * Prepend to a `read-lines` section whose range starts past the last line.
 * Validation rejects that for files with no map; when a map exists the request
 * is let through so a shrunken file can still carry the stale note, and this is
 * what tells a genuine typo apart from "the file simply ends here".
 */
export function outOfRangeNote(totalLines: number): string {
  return `NOTE: this range starts past the end of the file, which has ${totalLines} line(s). Request a range inside the file.`;
}

/**
 * Fingerprint of the text an outline described. Line endings are normalised
 * first: VS Code hands out LF text for a CRLF file, and `read-lines` reads the
 * CRLF bytes off disk, so an un-normalised hash would call every Windows file
 * stale. `readFileSafe` already stripped a BOM.
 */
export function outlineHash(content: string): string {
  const normalised = content.replace(/\r\n?/g, "\n");
  return createHash("sha256").update(normalised, "utf8").digest("hex").slice(0, 16);
}

/**
 * One map line: `kind name :line`, with everything that would break it
 * flattened. The values come from a language server, which is not our code:
 * a missing name, a non-string kind or a `null` entry is one skipped field,
 * not a reason to fail a whole read block.
 */
function outlineLine(symbol: OutlineSymbol): string {
  const rawName = typeof symbol?.name === "string" ? symbol.name : "";
  const rawKind = typeof symbol?.kind === "string" ? symbol.kind : "";
  const raw = rawName.replace(/\s+/g, " ").trim();
  const name =
    raw.length > MAX_OUTLINE_NAME
      ? `${Array.from(raw).slice(0, MAX_OUTLINE_NAME).join("")}...`
      : raw;
  const kind = rawKind
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 40) || "symbol";
  const line =
    Number.isFinite(symbol?.line) && (symbol?.line ?? 0) > 0
      ? Math.floor(symbol.line)
      : 1;
  return `${kind} ${name || "(anonymous)"} :${line}`;
}

/**
 * Renders symbols in document order (the order a reader scrolls the file in),
 * capped at `MAX_OUTLINE_SYMBOLS`. Returns an empty string when there is
 * nothing to show, which the caller treats as "no map". Entries that are not
 * objects are dropped rather than rendered as blanks.
 */
export function formatOutline(symbols: OutlineSymbol[]): string {
  const valid = symbols.filter(
    (symbol): symbol is OutlineSymbol =>
      typeof symbol === "object" && symbol !== null,
  );
  if (valid.length === 0) {
    return "";
  }
  const ordered = [...valid].sort((a, b) => a.line - b.line);
  const shown = ordered.slice(0, MAX_OUTLINE_SYMBOLS);
  const lines = shown.map(outlineLine);
  const omitted = ordered.length - shown.length;
  if (omitted > 0) {
    lines.push(`... (${omitted} more symbols)`);
  }
  return lines.join("\n");
}
