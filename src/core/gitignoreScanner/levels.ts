// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import {
  readExcludePatterns,
  readIgnoreFile,
  resolveRepository,
} from "./repository";
import { PROTECTION_FILE } from "./types";
import type { IgnoreSources, InheritedLevels, ReincludeBases } from "./types";
import { makeLevel, verdictOf } from "./verdict";

function isOutsidePath(relative: string): boolean {
  return (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  );
}

/**
 * Levels that come from above the workspace: `info/exclude`, then every
 * `.gitignore` from the repository root down to (but not including) the
 * workspace folder. The workspace's own `.gitignore` is added by the walker or
 * by the guard's per-directory cache, exactly once.
 *
 * `excluded` is set when a rule above the workspace excludes the workspace
 * folder itself: git applies nothing from inside an excluded directory, so both
 * entry points must see no files at all.
 */
export async function inheritedLevels(
  rootDir: string,
  ignorecase: boolean,
): Promise<InheritedLevels> {
  const repository = await resolveRepository(rootDir);
  const levels: IgnoreSources = { git: [], clip: [] };
  const bases: ReincludeBases = {};
  const exclude = await readExcludePatterns(rootDir);
  if (exclude !== null) {
    levels.git.push(makeLevel(repository.root, exclude, ignorecase));
  }

  const relative = path.relative(repository.root, path.resolve(rootDir));
  if (isOutsidePath(relative)) {
    return { levels, bases };
  }
  const segments = relative === "" ? [] : relative.split(path.sep);
  let dir = repository.root;
  for (const segment of segments) {
    const git = await readIgnoreFile(path.join(dir, ".gitignore"));
    if (git !== null) {
      levels.git.push(makeLevel(dir, git, ignorecase));
    }
    const clip = await readIgnoreFile(path.join(dir, PROTECTION_FILE));
    if (clip !== null) {
      levels.clip.push(makeLevel(dir, clip, ignorecase));
    }
    const child = path.join(dir, segment);
    // Neither source may re-include anything under a directory it excludes, so
    // judge each step on the way down, with that source's own levels and base.
    const gitVerdict = verdictOf(child, true, levels.git, bases.git);
    const clipVerdict = verdictOf(child, true, levels.clip, bases.clip);
    if (gitVerdict === "ignored" || clipVerdict === "ignored") {
      return { levels, bases, excluded: child };
    }
    if (gitVerdict === "unignored") {
      bases.git = child;
    }
    if (clipVerdict === "unignored") {
      bases.clip = child;
    }
    dir = child;
  }
  // The bases must come back with the levels: a workspace that a deeper ignore
  // file re-includes has its files judged relative to itself, and a caller that
  // starts from `undefined` drops every one of them.
  return { levels, bases };
}
