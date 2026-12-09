// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { tokenize } from "../tokens/tokenizer";
import { parseGrepArgs, parsePositiveInt } from "./grepArgs";
import type { MoreContextCommand } from "./types";

/**
 * Splits clipboard text into commands, one per line: blank lines skipped,
 * exact duplicate lines collapsed, order preserved. Every malformed line is
 * reported with its line number before anything runs.
 */
export function parseMoreContextCommands(text: string): MoreContextCommand[] {
  const commands: MoreContextCommand[] = [];
  const seen = new Set<string>();
  const errors: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || seen.has(line)) {
      continue;
    }
    seen.add(line);
    try {
      commands.push(parseCommand(line));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      errors.push(`line ${i + 1} (${line}): ${reason}`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid commands: ${errors.join("; ")}`);
  }
  return commands;
}

function parseCommand(line: string): MoreContextCommand {
  const tokens = tokenize(line);
  if (tokens.length === 0) {
    throw new Error("empty command");
  }
  const [command, ...args] = tokens;
  if (command === "cat" || command === "outline") {
    if (args.length !== 1) {
      throw new Error(
        `${command} takes exactly one file path (quote paths containing spaces)`,
      );
    }
    return { kind: command, relPath: args[0], line };
  }
  if (command === "grep") {
    return { kind: "grep", request: parseGrepArgs(args), line };
  }
  if (command === "read-lines") {
    return { kind: "readLines", ...parseReadLinesArgs(args), line };
  }
  throw new Error(
    `unknown command "${command}"; expected cat, outline, grep, or read-lines`,
  );
}

/**
 * Parses `read-lines <file_path> <start_line> [end_line]`. Both line
 * numbers are 1-indexed; `end_line`, when given, must be >= `start_line`.
 * Whether `start_line` itself is in range depends on the file, so that
 * check happens later, during validation.
 */
function parseReadLinesArgs(args: string[]): {
  relPath: string;
  startLine: number;
  endLine?: number;
} {
  if (args.length !== 2 && args.length !== 3) {
    throw new Error("read-lines requires <file_path> <start_line> [end_line]");
  }
  const [relPath, startLineRaw, endLineRaw] = args;
  const startLine = parsePositiveInt(startLineRaw, "start_line");
  if (endLineRaw === undefined) {
    return { relPath, startLine, endLine: undefined };
  }
  const endLine = parsePositiveInt(endLineRaw, "end_line");
  if (endLine < startLine) {
    throw new Error("end_line must be >= start_line");
  }
  return { relPath, startLine, endLine };
}
