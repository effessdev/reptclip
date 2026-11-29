// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import ignore from "ignore";
import type { IgnoreLevel } from "./types";

export function toPosixPath(p: string): string {
  return p.split(path.sep).join("/");
}

/** Builds a level, splitting directory patterns so a re-include can be scoped. */
export function makeLevel(
  dir: string,
  content: string | null,
  ignorecase: boolean,
): IgnoreLevel {
  const options = { ignorecase };
  const empty = ignore(options);
  if (content === null) {
    return {
      dir,
      ig: empty,
      dirOnly: empty,
      dirOnlyLines: [],
      nonDir: empty,
      ignorecase,
    };
  }
  const lines = content.split(/\r?\n/);
  const dirOnlyLines = lines.filter((line) => {
    const trimmed = line.trim();
    return (
      trimmed.endsWith("/") &&
      !trimmed.startsWith("!") &&
      !trimmed.startsWith("#")
    );
  });
  const nonDirLines = lines.filter((line) => !dirOnlyLines.includes(line));
  return {
    dir,
    ig: ignore(options).add(content),
    dirOnly: ignore(options).add(dirOnlyLines.join("\n")),
    dirOnlyLines,
    nonDir: ignore(options).add(nonDirLines.join("\n")),
    ignorecase,
  };
}

function isInsideDir(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

/**
 * Checks whether an ignore match is caused only by an ancestor directory
 * that a deeper .gitignore has re-included.
 *
 * Independent exclusions below that directory still apply. In particular,
 * `build/` + `!build/` + `build/private/` must continue to exclude `private/`.
 */
function isInheritedDirectoryExclusion(
  level: IgnoreLevel,
  fullPath: string,
  isDirectory: boolean,
  reincludeBase: string | undefined,
): boolean {
  if (
    !reincludeBase ||
    reincludeBase === level.dir ||
    !isInsideDir(level.dir, reincludeBase)
  ) {
    return false;
  }

  const baseRel = toPosixPath(path.relative(level.dir, reincludeBase));
  if (!baseRel) {
    return false;
  }

  const relativePath = toPosixPath(path.relative(level.dir, fullPath));
  const candidate = isDirectory ? `${relativePath}/` : relativePath;
  const viaBaseDirectory = level.dirOnly.test(`${baseRel}/`).ignored;
  const viaOtherPattern = level.nonDir.ignores(candidate);

  // Test each directory rule separately to distinguish an inherited base
  // exclusion from a rule that independently excludes a directory below it.
  const baseRelDir = `${baseRel}/`;
  const directoryRules = level.dirOnlyLines.map((line) => ({
    ig: ignore({ ignorecase: level.ignorecase }).add(line),
  }));
  const matchesBase = directoryRules.some(
    (rule) => rule.ig.test(baseRelDir).ignored,
  );

  const relativeSegments = path
    .relative(reincludeBase, fullPath)
    .split(path.sep)
    .filter(Boolean);
  const directoriesBelow = isDirectory
    ? relativeSegments
    : relativeSegments.slice(0, -1);

  let subdirectory = reincludeBase;
  for (const segment of directoriesBelow) {
    subdirectory = path.join(subdirectory, segment);

    const subRelDir = `${toPosixPath(path.relative(level.dir, subdirectory))}/`;
    const suffixDir = `${toPosixPath(
      path.relative(reincludeBase, subdirectory),
    )}/`;

    const independentlyExcluded = directoryRules.some(
      (rule) =>
        rule.ig.test(subRelDir).ignored &&
        (!rule.ig.test(baseRelDir).ignored || rule.ig.test(suffixDir).ignored),
    );

    if (independentlyExcluded) {
      return false;
    }
  }

  return matchesBase && viaBaseDirectory && !viaOtherPattern;
}

/**
 * Effective verdict for one path. Deeper `.gitignore` files take precedence,
 * exactly like git, and a re-included ancestor (`reincludeBase`) makes
 * shallower levels see paths relative to that ancestor instead of their own
 * directory — so a root `build/` pattern does not hide files under a
 * `!build/` re-include.
 */
export function verdictOf(
  fullPath: string,
  isDirectory: boolean,
  levels: IgnoreLevel[],
  reincludeBase?: string,
): "ignored" | "unignored" | "none" {
  for (let index = levels.length - 1; index >= 0; index -= 1) {
    const level = levels[index];
    // Patterns stay anchored to the .gitignore that defined them; only the
    // *cause* of an ignore is scoped to a re-included directory below.
    const rel = toPosixPath(path.relative(level.dir, fullPath));
    if (!rel || rel === ".." || rel.startsWith("../")) {
      continue;
    }
    // The `ignore` package wants directory patterns tested with matching
    // semantics; passing isDirectory lets patterns like `build/` match.
    const verdict = level.ig.test(isDirectory ? `${rel}/` : rel);
    if (verdict.ignored) {
      if (
        isInheritedDirectoryExclusion(
          level,
          fullPath,
          isDirectory,
          reincludeBase,
        )
      ) {
        continue;
      }
      return "ignored";
    }
    if (verdict.unignored) {
      return "unignored";
    }
  }
  return "none";
}
