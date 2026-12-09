// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { Ignore } from "ignore";

/** The folder ReptClip keeps its per-project state in. */
export const STATE_DIR_NAME = ".reptclip";

/**
 * Directories that are never read into context and never written by a diff,
 * whatever any ignore file says.
 */
export const ALWAYS_IGNORED_DIR_NAMES = new Set([".git", STATE_DIR_NAME]);

/** The first path segment that names one of the always-hidden directories. */
export function hiddenSegment(segments: readonly string[]): string | undefined {
  return segments.find((segment) =>
    ALWAYS_IGNORED_DIR_NAMES.has(segment.toLowerCase()),
  );
}

/** The application-specific ignore file, read next to every `.gitignore`. */
export const PROTECTION_FILE = ".reptclipignore";

export interface IgnoreLevel {
  /** Absolute directory the .gitignore file that produced `ig` lives in. */
  dir: string;
  ig: Ignore;
  /** Whether this level matches case-insensitively, following `core.ignorecase`. */
  ignorecase: boolean;
  /**
   * Each positive pattern compiled on its own. A single-rule instance lets
   * `isInheritedDirectoryExclusion` tell "the same rule that excludes the base
   * also excludes this path" from "a different rule excludes it", which a
   * combined matcher cannot answer. Patterns without a trailing slash are
   * included: `build` excludes the directory just as `build/` does.
   */
  rules: Ignore[];
}

export interface IgnoreSources {
  git: IgnoreLevel[];
  clip: IgnoreLevel[];
}

/** Per-source re-inclusion base; the two sources re-include independently. */
export interface ReincludeBases {
  git?: string;
  clip?: string;
}

/**
 * How the scanner evaluates the two ignore sources.
 *
 * `overrideGitignore` lets a `.reptclipignore` negation re-include a path that
 * `.gitignore` excludes, at the same or a deeper directory — the way a deeper
 * gitignore wins over a shallower one. It is off by default and must never be
 * enabled on the write path: it is a reader decision, so an apply can still not
 * write a file the repository ignores.
 */
export interface ScannerOptions {
  overrideGitignore?: boolean;
}

export interface InheritedLevels {
  levels: IgnoreSources;
  bases: ReincludeBases;
  /**
   * Set when the workspace folder itself is excluded by an ancestor rule of
   * either source. Descendant paths are then judged relative to the source's
   * own re-inclusion base, exactly as the walker does inside the tree.
   */
  excluded?: string;
}

/** Verdict from the embedding guard: may this path be read into context? */
export interface EmbedVerdict {
  ok: boolean;
  /** Human-readable cause, shown in the panel when `ok` is false. */
  reason?: string;
  /** Canonical path to read; set when `ok` is true. */
  absPath?: string;
}
