// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { Ignore } from "ignore";

export const ALWAYS_IGNORED_DIR_NAMES = new Set([".git"]);

/** The application-specific ignore file, read next to every `.gitignore`. */
export const PROTECTION_FILE = ".reptclipignore";

export interface IgnoreLevel {
  /** Absolute directory the .gitignore file that produced `ig` lives in. */
  dir: string;
  ig: Ignore;
  /** Whether this level matches case-insensitively, following `core.ignorecase`. */
  ignorecase: boolean;
  /** Only the positive directory patterns (`build/`) from this file. */
  dirOnly: Ignore;
  /** Raw positive directory patterns, needed to tell a base rule from a deeper one. */
  dirOnlyLines: string[];
  /** Everything else from this file (file patterns, negations). */
  nonDir: Ignore;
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
