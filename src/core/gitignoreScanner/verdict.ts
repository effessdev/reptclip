// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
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
      rules: [],
      ignorecase,
    };
  }
  // `ignore` treats a bare `!` as the negation of an empty pattern, which
  // matches every path and would un-ignore the whole tree. Git does not: a
  // line that is only `!` (or `!` plus trailing spaces) is not a rule at all.
  // Drop it for both sources, so one stray line in a shared ignore file cannot
  // open what the other source excludes. A leading space is part of the
  // pattern (` !` names a file), so it is not matched here.
  const lines = content.split(/\r?\n/).filter((line) => !/^!\s*$/.test(line));
  const positiveLines = lines.filter((line) => {
    const trimmed = line.trim();
    return (
      trimmed !== "" && !trimmed.startsWith("!") && !trimmed.startsWith("#")
    );
  });
  return {
    dir,
    ig: ignore(options).add(lines.join("\n")),
    rules: positiveLines.map((line) => ignore(options).add(line)),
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
  const baseRelDir = `${baseRel}/`;

  // The ignore is inherited only when a rule that matches the base directory
  // also matches this path. A pattern without a trailing slash (`build`)
  // excludes the directory just like `build/`, so the rule list holds every
  // positive pattern, not only the slash-terminated ones.
  const matchesBase = level.rules.some((rule) => rule.test(baseRelDir).ignored);
  if (!matchesBase) {
    return false;
  }

  // A file can be excluded by a separate wildcard match even when the same
  // positive rule also matches the re-included base directory (for example,
  // `*.secret` matching both `bundle.secret/` and `bundle.secret/key.secret`).
  // The directory re-include must not carry across and cancel that file match.
  if (!isDirectory) {
    const leaf = relativePath.split("/").pop() ?? "";
    const leafMatch = level.rules.some(
      (rule) => rule.test(candidate).ignored && rule.test(leaf).ignored,
    );
    if (leafMatch) {
      return false;
    }
  }

  // A rule that excludes this path but not the base is an independent
  // exclusion, not something the re-include should carry away.
  const independentMatch = level.rules.some(
    (rule) => rule.test(candidate).ignored && !rule.test(baseRelDir).ignored,
  );
  if (independentMatch) {
    return false;
  }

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

    const independentlyExcluded = level.rules.some(
      (rule) =>
        rule.test(subRelDir).ignored &&
        (!rule.test(baseRelDir).ignored || rule.test(suffixDir).ignored),
    );

    if (independentlyExcluded) {
      return false;
    }
  }

  return true;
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
  return verdictDetailOf(fullPath, isDirectory, levels, reincludeBase).verdict;
}

/**
 * Same as `verdictOf`, plus the directory of the level that decided it. The
 * override needs the deciding level to tell a same-or-deeper application rule
 * apart from a shallower one.
 */
export function verdictDetailOf(
  fullPath: string,
  isDirectory: boolean,
  levels: IgnoreLevel[],
  reincludeBase?: string,
): { verdict: "ignored" | "unignored" | "none"; dir?: string } {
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
      return { verdict: "ignored", dir: level.dir };
    }
    if (verdict.unignored) {
      return { verdict: "unignored", dir: level.dir };
    }
  }
  return { verdict: "none" };
}
