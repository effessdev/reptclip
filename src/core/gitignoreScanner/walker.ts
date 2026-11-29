// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import { inheritedLevels } from "./levels";
import { detectIgnoreCase, readIgnoreFile } from "./repository";
import { ALWAYS_IGNORED_DIR_NAMES, PROTECTION_FILE } from "./types";
import type { IgnoreSources, ReincludeBases } from "./types";
import { makeLevel, toPosixPath, verdictOf } from "./verdict";

/**
 * Recursively walks `rootDir` and returns every file's path relative to
 * `rootDir` (posix-style separators) that is NOT excluded by any
 * .gitignore found along the way.
 *
 * This mirrors git's own layering behaviour without shelling out to git:
 * every directory's .gitignore is scoped to that directory and below, and
 * rules accumulate as you descend. The `ignore` package (npm) is used for
 * the actual pattern matching at each level, since gitignore pattern
 * semantics are easy to get subtly wrong by hand.
 */
export async function collectNonIgnoredFiles(
  rootDir: string,
): Promise<string[]> {
  const results: string[] = [];
  // Walk the real directory: a workspace opened through a junction must still
  // find the repository above it, and its ignore levels are anchored to real
  // paths.
  const root = await fs.realpath(rootDir).catch(() => path.resolve(rootDir));
  const ignorecase = await detectIgnoreCase(root);
  const { levels, bases, excluded } = await inheritedLevels(root, ignorecase);
  if (excluded) {
    // An ancestor rule excludes the workspace folder itself, so nothing inside
    // it is a file git (or the project) would track.
    return [];
  }
  await walk(root, root, levels, bases, results, ignorecase);
  return results.sort();
}

async function walk(
  rootDir: string,
  currentDir: string,
  levels: IgnoreSources,
  bases: ReincludeBases,
  results: string[],
  ignorecase: boolean,
): Promise<void> {
  let sources = levels;

  const gitContent = await readIgnoreFile(path.join(currentDir, ".gitignore"));
  const clipContent = await readIgnoreFile(
    path.join(currentDir, PROTECTION_FILE),
  );
  if (gitContent !== null || clipContent !== null) {
    sources = {
      git:
        gitContent === null
          ? levels.git
          : [...levels.git, makeLevel(currentDir, gitContent, ignorecase)],
      clip:
        clipContent === null
          ? levels.clip
          : [...levels.clip, makeLevel(currentDir, clipContent, ignorecase)],
    };
  }

  let entries: import("fs").Dirent[];
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    // Directory vanished or is unreadable (permissions, symlink loop, etc).
    return;
  }

  for (const entry of entries) {
    if (entry.isDirectory() && ALWAYS_IGNORED_DIR_NAMES.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(currentDir, entry.name);
    const isDirectory = entry.isDirectory();
    const gitVerdict = verdictOf(fullPath, isDirectory, sources.git, bases.git);
    const clipVerdict = verdictOf(
      fullPath,
      isDirectory,
      sources.clip,
      bases.clip,
    );

    if (gitVerdict === "ignored" || clipVerdict === "ignored") {
      continue;
    }

    if (entry.isSymbolicLink()) {
      // Avoid following symlinks to prevent infinite loops / escaping the root.
      continue;
    }

    if (isDirectory) {
      // A directory re-included by a deeper ignore file re-includes its whole
      // subtree, per source; shallower levels are then evaluated against it.
      const childBases: ReincludeBases = {
        git: gitVerdict === "unignored" ? fullPath : bases.git,
        clip: clipVerdict === "unignored" ? fullPath : bases.clip,
      };
      await walk(rootDir, fullPath, sources, childBases, results, ignorecase);
    } else if (entry.isFile()) {
      const relFromRoot = toPosixPath(path.relative(rootDir, fullPath));
      results.push(relFromRoot);
    }
  }
}
