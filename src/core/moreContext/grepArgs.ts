// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { hasNestedQuantifier } from "./nestedQuantifier";
import type { GrepRequest } from "./types";

// -----------------------------------------------------------------------------
// Grep flag definitions
// -----------------------------------------------------------------------------

const SHORT_BOOLEAN: Record<string, string | undefined> = {
  i: "ignore-case",
  n: "line-number",
  N: "no-line-number",
  c: "count",
  l: "files-with-matches",
  w: "word-regexp",
  F: "fixed-strings",
  v: "invert-match",
  U: "multiline",
  r: "recursive",
  R: "recursive",
  E: "extended-regexp",
};

const SHORT_VALUE: Record<string, string | undefined> = {
  g: "glob",
  m: "max-count",
  e: "regexp",
};

const SHORT_UNSUPPORTED: Record<string, string | undefined> = {
  C: "context lines are not supported by grepts yet",
  A: "context lines are not supported by grepts yet",
  B: "context lines are not supported by grepts yet",
  q: "quiet mode produces no output",
};

const LONG_BOOLEAN = new Set([
  "ignore-case",
  "line-number",
  "no-line-number",
  "count",
  "files-with-matches",
  "files-without-match",
  "word-regexp",
  "fixed-strings",
  "hidden",
  "invert-match",
  "multiline",
  "recursive",
  "extended-regexp",
  "color",
  "no-color",
]);

const LONG_VALUE = new Set(["glob", "max-count", "max-depth", "regexp"]);

const LONG_UNSUPPORTED: Record<string, string | undefined> = {
  "no-ignore": "ignored files are never searched",
  context: "context lines are not supported by grepts yet",
  "before-context": "context lines are not supported by grepts yet",
  "after-context": "context lines are not supported by grepts yet",
  quiet: "quiet mode produces no output",
};

// -----------------------------------------------------------------------------
// Argument parsing
// -----------------------------------------------------------------------------

export function parsePositiveInt(value: string, label: string): number {
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new Error(`${label} expects a positive integer`);
  }
  return Number(value);
}

/**
 * Maps grep-style flags onto a GrepRequest. The search itself is grepts';
 * this is only the command-line glue. `-r`/`-R`/`-E`/`--color`/`--no-color`
 * are accepted as no-ops (grepts is always recursive, output is never
 * colored); context flags and --no-ignore are refused explicitly.
 */
export function parseGrepArgs(args: string[]): GrepRequest {
  const request: GrepRequest = {
    pattern: "",
    paths: [],
    ignoreCase: false,
    lineNumber: true,
    count: false,
    filesWithMatches: false,
    filesWithoutMatch: false,
    wordRegexp: false,
    fixedStrings: false,
    hidden: false,
    invertMatch: false,
    multiline: false,
  };
  const positionals: string[] = [];
  let patternFromFlag = false;
  let endOfFlags = false;

  const applyBoolean = (name: string, label: string): void => {
    switch (name) {
      case "ignore-case":
        request.ignoreCase = true;
        return;
      case "line-number":
        request.lineNumber = true;
        return;
      case "no-line-number":
        request.lineNumber = false;
        return;
      case "count":
        request.count = true;
        return;
      case "files-with-matches":
        request.filesWithMatches = true;
        return;
      case "files-without-match":
        request.filesWithoutMatch = true;
        return;
      case "word-regexp":
        request.wordRegexp = true;
        return;
      case "fixed-strings":
        request.fixedStrings = true;
        return;
      case "hidden":
        request.hidden = true;
        return;
      case "invert-match":
        request.invertMatch = true;
        return;
      case "multiline":
        request.multiline = true;
        return;
      case "recursive":
      case "extended-regexp":
      case "color":
      case "no-color":
        return;
      default:
        throw new Error(`unsupported flag "${label}"`);
    }
  };

  const applyValue = (
    name: string,
    label: string,
    value: string | undefined,
  ): void => {
    if (value === undefined || value === "") {
      throw new Error(`${label} requires a value`);
    }
    switch (name) {
      case "glob":
        request.glob = value;
        return;
      case "max-count":
        request.maxCount = parsePositiveInt(value, label);
        return;
      case "max-depth":
        request.maxDepth = parsePositiveInt(value, label);
        return;
      case "regexp":
        if (patternFromFlag) {
          throw new Error("only one -e/--regexp pattern is supported");
        }
        request.pattern = value;
        patternFromFlag = true;
        return;
      default:
        throw new Error(`unsupported flag "${label}"`);
    }
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (endOfFlags || !arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      endOfFlags = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inline = eq === -1 ? undefined : arg.slice(eq + 1);
      if (LONG_BOOLEAN.has(name)) {
        if (inline !== undefined) {
          throw new Error(`--${name} does not take a value`);
        }
        applyBoolean(name, `--${name}`);
      } else if (LONG_VALUE.has(name)) {
        applyValue(name, `--${name}`, inline ?? args[++i]);
      } else {
        const reason = LONG_UNSUPPORTED[name];
        throw new Error(
          reason
            ? `unsupported flag "--${name}": ${reason}`
            : `unsupported flag "--${name}"`,
        );
      }
      continue;
    }
    for (let j = 1; j < arg.length; j++) {
      const ch = arg[j];
      const booleanName = SHORT_BOOLEAN[ch];
      if (booleanName !== undefined) {
        applyBoolean(booleanName, `-${ch}`);
        continue;
      }
      const valueName = SHORT_VALUE[ch];
      if (valueName !== undefined) {
        const inline = j + 1 < arg.length ? arg.slice(j + 1) : undefined;
        applyValue(valueName, `-${ch}`, inline ?? args[++i]);
        break;
      }
      const reason = SHORT_UNSUPPORTED[ch];
      throw new Error(
        reason
          ? `unsupported flag "-${ch}": ${reason}`
          : `unsupported flag "-${ch}"`,
      );
    }
  }

  if (patternFromFlag) {
    request.paths = positionals;
  } else {
    if (positionals.length === 0) {
      throw new Error("grep requires a pattern");
    }
    request.pattern = positionals[0];
    request.paths = positionals.slice(1);
  }
  if (!request.pattern) {
    throw new Error("grep requires a non-empty pattern");
  }
  if (!request.fixedStrings && hasNestedQuantifier(request.pattern)) {
    throw new Error(
      `pattern ${JSON.stringify(request.pattern)} has nested quantifiers, which ` +
        "can freeze the editor; simplify it or pass -F for a literal search",
    );
  }
  return request;
}
