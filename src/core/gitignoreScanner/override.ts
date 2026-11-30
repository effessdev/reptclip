// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import type { IgnoreSources } from "./types";
import { verdictDetailOf } from "./verdict";

/**
 * True when `candidate` is `base` itself or a directory below it. Used to keep
 * the override to "the same or a deeper directory": a negation in a shallower
 * `.reptclipignore` must not beat a deeper `.gitignore`, which is git's own
 * layering rule.
 */
function isSameOrDeeper(candidate: string, base: string): boolean {
  if (candidate === base) {
    return true;
  }
  const rel = path.relative(base, candidate);
  // `..cache` is a sibling whose *name* starts with two dots, not the parent
  // directory; only a real `..` segment means "above".
  return (
    rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
  );
}

/**
 * Verdict for both sources when `reptclip.overrideGitignore` is on.
 *
 * Two rules, in this order:
 *
 * 1. `.reptclipignore` is the application's own filter: when it excludes a
 *    path, it stays excluded. Its job is to hide files git does not, and
 *    enabling the override must not let a `.gitignore` negation undo that.
 * 2. A `.reptclipignore` negation may reclaim a git-ignored path, but only
 *    from the same or a deeper directory than the rule that ignored it —
 *    exactly how a deeper `.gitignore` beats a shallower one.
 *
 * `base` is the shared re-inclusion base (the innermost directory either
 * source re-included), so a `!build/` directory negation carries its subtree.
 */
export function combinedVerdict(
  fullPath: string,
  isDirectory: boolean,
  sources: IgnoreSources,
  base?: string,
): { verdict: "ignored" | "unignored" | "none"; source?: "git" | "clip" } {
  const clip = verdictDetailOf(fullPath, isDirectory, sources.clip, base);
  if (clip.verdict === "ignored") {
    return { verdict: "ignored", source: "clip" };
  }

  const git = verdictDetailOf(fullPath, isDirectory, sources.git, base);
  if (git.verdict === "ignored") {
    if (
      clip.verdict === "unignored" &&
      clip.dir !== undefined &&
      git.dir !== undefined &&
      isSameOrDeeper(clip.dir, git.dir)
    ) {
      return { verdict: "unignored" };
    }
    return { verdict: "ignored", source: "git" };
  }

  if (clip.verdict === "unignored") {
    return { verdict: "unignored" };
  }
  return { verdict: git.verdict };
}
