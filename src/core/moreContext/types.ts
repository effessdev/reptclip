// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { createEmbeddingGuard } from "../gitignoreScanner";
import type { GenerateResult } from "../types";

export type EmbeddingGuard = ReturnType<typeof createEmbeddingGuard>;

export type MoreContextCommand =
  | { kind: "cat"; relPath: string; line: string }
  | { kind: "grep"; request: GrepRequest; line: string }
  | {
      kind: "readLines";
      relPath: string;
      startLine: number;
      endLine?: number;
      line: string;
    };

/** The grep flags we support, mapped 1:1 onto grepts' SearchOptions. */
export interface GrepRequest {
  pattern: string;
  paths: string[];
  ignoreCase: boolean;
  lineNumber: boolean;
  count: boolean;
  filesWithMatches: boolean;
  filesWithoutMatch: boolean;
  wordRegexp: boolean;
  fixedStrings: boolean;
  glob?: string;
  hidden: boolean;
  maxDepth?: number;
  maxCount?: number;
  invertMatch: boolean;
  multiline: boolean;
}

export type ValidatedCommand =
  | { kind: "cat"; relPath: string; absPath: string; line: string }
  | { kind: "grep"; request: GrepRequest; absPaths: string[]; line: string }
  | {
      kind: "readLines";
      relPath: string;
      absPath: string;
      startLine: number;
      endLine?: number;
      line: string;
    };

export interface MoreContextResult extends GenerateResult {
  /** Number of commands executed (cat + grep + read-lines), for status reporting. */
  commandCount: number;
  /** Number of grep searches executed, for status reporting. */
  searchCount: number;
  /** Total number of search results returned across all grep commands. */
  searchResultCount: number;
}

export interface MoreContextOptions {
  /** Overall wall-clock bound for one grep search, in milliseconds. */
  grepTimeoutMs?: number;
  /** Target combined file size per grep batch, in bytes. */
  grepBatchBytes?: number;
  /**
   * Let `.reptclipignore` reclaim git-ignored files for this run. Reads only:
   * the apply path never passes it.
   */
  overrideGitignore?: boolean;
  /** Reports 0-100 progress for whichever grep search is currently running. */
  onSearchProgress?: (percent: number) => void;
  /**
   * Asked when a search's deadline is reached, whether that's before a batch
   * starts or because a batch timed out mid-run. Returning true doubles the
   * deadline and resumes from the batch that was running, keeping every
   * earlier batch's results; returning false fails the search as it always
   * has.
   */
  confirmContinueSearch?: (info: {
    line: string;
    elapsedMs: number;
  }) => Promise<boolean>;
}
