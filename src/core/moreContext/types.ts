// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { createEmbeddingGuard } from "../gitignoreScanner";
import type { GenerateResult } from "../types";

export type EmbeddingGuard = ReturnType<typeof createEmbeddingGuard>;

export type MoreContextCommand =
  | { kind: "cat"; relPath: string; line: string }
  | { kind: "outline"; relPath: string; line: string }
  | { kind: "ls"; relPath?: string; recursive: boolean; line: string }
  | { kind: "grep"; request: GrepRequest; line: string }
  | {
      kind: "readLines";
      relPath: string;
      startLine: number;
      endLine?: number;
      line: string;
    };

/**
 * One entry of a file's symbol map. `name` is qualified when the symbol is
 * nested (`GrepBatch.run`), `line` is 1-based and points at the declaration.
 */
export interface OutlineSymbol {
  /** Short kind label, e.g. "function", "class", "method" (lowercase). */
  kind: string;
  name: string;
  line: number;
}

/**
 * What a provider returns for one file. `hash` identifies the text the symbols
 * were taken from: the panel asks a language server about the editor's buffer,
 * which can hold unsaved edits, so the map may describe something other than
 * the bytes on disk. Leaving `hash` out means "the symbols describe the file as
 * read from disk", which is what a caller reading the same bytes can promise.
 */
export interface OutlineResult {
  symbols: OutlineSymbol[];
  hash?: string;
}

/**
 * Turns one absolute file path into its symbol list, or `undefined` when the
 * file has no map to offer (no language server, unsupported language, empty
 * document). The panel supplies an LSP-backed implementation; core stays
 * `vscode`-free. Core also bounds each call (`outlineTimeoutMs`) and stops
 * calling a provider that keeps timing out, so an implementation may rely on
 * that instead of capping itself.
 */
export type OutlineProvider = (
  absPath: string,
) => Promise<OutlineResult | undefined>;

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
  | { kind: "outline"; relPath: string; absPath: string; line: string }
  | { kind: "grep"; request: GrepRequest; absPaths: string[]; line: string }
  | {
      kind: "ls";
      /** Project-relative path of the directory; "." for the project root. */
      relPath: string;
      absPath: string;
      recursive: boolean;
      line: string;
    }
  | {
      kind: "readLines";
      relPath: string;
      absPath: string;
      startLine: number;
      endLine?: number;
      line: string;
    };

export interface MoreContextResult extends GenerateResult {
  /** Number of commands executed (cat + outline + grep + read-lines), for status reporting. */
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
   * Symbol source for `outline`. Omitting it is not an error: every `outline`
   * falls back to the file's full text, which is what the panel shows for a
   * language with no server running.
   */
  outlineProvider?: OutlineProvider;
  /**
   * How long one `outline` provider call may take, in milliseconds. Past this
   * the file's text is used, so a server that never answers cannot hold the
   * block.
   */
  outlineTimeoutMs?: number;
  /**
   * Consecutive provider timeouts tolerated in one block before the provider is
   * treated as unavailable: the remaining `outline` commands then fall back to
   * the file's text without waiting again.
   */
  outlineTimeoutBudget?: number;
  /**
   * Hashes of the outlines already handed out, keyed by absolute path. When
   * `read-lines` later reads a file whose content no longer matches, its
   * section carries a note that the line numbers may be stale. Callers that
   * keep the map across Execute clicks get the warning; a per-call map cannot.
   * Core only writes to it after a whole batch has rendered, so a failed batch
   * leaves no fingerprint for a map the reader never received.
   */
  outlineHashes?: Map<string, string>;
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
