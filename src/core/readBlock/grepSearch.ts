// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs";
import { buildGrepRegex, type GrepSearchOptions } from "./grepRegex";

/** A single matching line within a searched file. */
export interface GrepLineMatch {
  lineNumber: number;
  line: string;
}

/** Search result for a single file. */
export interface GrepFileResult {
  filePath: string;
  matches: GrepLineMatch[];
  matchCount: number;
}

/**
 * Splits file content into lines for line-by-line matching, stripping `\r?\n`
 * and ignoring a single trailing newline at EOF so it does not produce a
 * phantom blank line. Returns `[]` for an empty string.
 */
export function splitGrepLines(content: string): string[] {
  if (content.length === 0) {
    return [];
  }
  const lines = content.split(/\r?\n/);
  if (lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Matches `content` line by line against `regex`.
 *
 * Supports `invertMatch`, `maxCount`, `filesWithMatches`, and
 * `filesWithoutMatch`, stopping early once the per-file limit is reached.
 */
export function matchLines(
  content: string,
  regex: RegExp,
  options: Pick<
    GrepSearchOptions,
    "invertMatch" | "maxCount" | "filesWithMatches" | "filesWithoutMatch"
  >,
): { matches: GrepLineMatch[]; matchCount: number } {
  const lines = splitGrepLines(content);
  const matches: GrepLineMatch[] = [];
  let matchCount = 0;

  const limit =
    options.filesWithMatches || options.filesWithoutMatch
      ? 1
      : options.maxCount;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (regex.lastIndex !== 0) {
      regex.lastIndex = 0;
    }
    const matched = regex.test(line) !== options.invertMatch;
    if (!matched) {
      continue;
    }
    matchCount += 1;
    if (!options.filesWithMatches && !options.filesWithoutMatch) {
      matches.push({ lineNumber: i + 1, line });
    }
    if (limit !== undefined && matchCount >= limit) {
      break;
    }
  }

  return { matches, matchCount };
}

/**
 * Synchronously searches each file in `options.paths` and returns one
 * {@link GrepFileResult} per matching file (or per non-matching file when
 * `filesWithoutMatch` is enabled). Unreadable files are skipped.
 */
export function searchGrepFiles(options: GrepSearchOptions): GrepFileResult[] {
  const regex = buildGrepRegex(options);
  const results: GrepFileResult[] = [];

  for (const filePath of options.paths) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    const { matches, matchCount } = matchLines(content, regex, options);
    if (options.filesWithoutMatch) {
      if (matchCount === 0) {
        results.push({ filePath, matches: [], matchCount: 0 });
      }
    } else if (matchCount > 0) {
      results.push({ filePath, matches, matchCount });
    }
  }

  return results;
}

/**
 * Formats one file's search result in ripgrep style (`path:line:text`,
 * `path:text` when `lineNumber` is false, `path:count` when `count` is true,
 * or `path` for `filesWithMatches` / `filesWithoutMatch`).
 */
export function formatGrepResult(
  result: GrepFileResult,
  options: Pick<
    GrepSearchOptions,
    "lineNumber" | "count" | "filesWithMatches" | "filesWithoutMatch"
  >,
): string {
  if (options.filesWithoutMatch) {
    return result.matchCount === 0 ? result.filePath : "";
  }
  if (result.matchCount === 0) {
    return "";
  }
  if (options.filesWithMatches) {
    return result.filePath;
  }
  if (options.count) {
    return `${result.filePath}:${result.matchCount}`;
  }
  return result.matches
    .map((match) =>
      options.lineNumber
        ? `${result.filePath}:${match.lineNumber}:${match.line}`
        : `${result.filePath}:${match.line}`,
    )
    .join("\n");
}
