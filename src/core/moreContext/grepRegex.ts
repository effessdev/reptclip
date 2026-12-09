// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Options controlling regex compilation, line matching, and result formatting
 * for one grep search.
 */
export interface GrepSearchOptions {
  pattern: string;
  paths: string[];
  ignoreCase: boolean;
  lineNumber: boolean;
  count: boolean;
  filesWithMatches: boolean;
  filesWithoutMatch: boolean;
  wordRegexp: boolean;
  fixedStrings: boolean;
  maxCount?: number;
  invertMatch: boolean;
}

/** Input accepted by {@link parseGrepSearchOptions}. */
export type RawGrepSearchOptions = Partial<GrepSearchOptions> & {
  pattern: string;
};

/**
 * Validates and normalizes grep search options, applying defaults for omitted
 * flags so regex compilation, line matching, and formatting receive a complete
 * options object.
 */
export function parseGrepSearchOptions(
  raw: RawGrepSearchOptions,
): GrepSearchOptions {
  if (typeof raw.pattern !== "string" || raw.pattern.length === 0) {
    throw new Error("pattern must be a non-empty string");
  }
  if (raw.maxCount !== undefined) {
    if (!Number.isInteger(raw.maxCount) || raw.maxCount < 1) {
      throw new Error("maxCount must be a positive integer");
    }
  }
  const paths = Array.isArray(raw.paths)
    ? raw.paths.filter((p): p is string => typeof p === "string")
    : [];

  return {
    pattern: raw.pattern,
    paths,
    ignoreCase: Boolean(raw.ignoreCase),
    lineNumber: raw.lineNumber ?? true,
    count: Boolean(raw.count),
    filesWithMatches: Boolean(raw.filesWithMatches),
    filesWithoutMatch: Boolean(raw.filesWithoutMatch),
    wordRegexp: Boolean(raw.wordRegexp),
    fixedStrings: Boolean(raw.fixedStrings),
    maxCount: raw.maxCount,
    invertMatch: Boolean(raw.invertMatch),
  };
}

/**
 * Escapes all ECMAScript `RegExp` metacharacters so `text` matches literally.
 */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiles a grep pattern and its flags into a `RegExp`.
 *
 * Always sets the `m` flag so `^` and `$` anchors match per-line boundaries
 * rather than only the start and end of an entire string. Leaves `g` unset so
 * repeated `.test(line)` calls do not mutate `lastIndex`.
 */
export function buildGrepRegex(
  options: Pick<
    GrepSearchOptions,
    "pattern" | "ignoreCase" | "wordRegexp" | "fixedStrings"
  >,
): RegExp {
  let source = options.fixedStrings
    ? escapeRegExp(options.pattern)
    : options.pattern;

  if (options.wordRegexp) {
    source = `(?<!\\w)(?:${source})(?!\\w)`;
  }

  const flags = options.ignoreCase ? "im" : "m";
  return new RegExp(source, flags);
}
