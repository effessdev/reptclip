// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export interface DiffBlock {
  file: string;
  search: string;
  replace: string;
  /** A standalone file operation instead of a SEARCH/REPLACE block. */
  kind?: "move" | "delete";
  destination?: string;
}

export interface ApplySummary {
  modified: number;
  created: number;
  deleted: number;
  /** Blocks whose SEARCH matched only via the whitespace-lenient fallbacks. */
  fuzzy: number;
}

/**
 * The before/after content of a single file touched by an apply, keyed by
 * its workspace-relative path. `undefined` means the file does not exist
 * on that side, allowing snapshots to represent creations and deletions.
 */
export interface FileSnapshot {
  relPath: string;
  before: string | undefined;
  after: string | undefined;
}

/** One applied diff's worth of undo/redo information. */
export interface Checkpoint {
  files: FileSnapshot[];
}

export interface ApplyResult extends ApplySummary {
  /** Lets the caller push this apply onto an undo stack. */
  checkpoint: Checkpoint;
}

/** A delete or move, i.e. a file operation that removes the old path. */
export type DestructiveOperation =
  | { kind: "delete"; path: string }
  | { kind: "move"; path: string; destination: string };

/** Optional hooks a host provides so core code stays free of VS Code dialogs. */
export interface ApplyOptions {
  /**
   * In-editor buffers that win over the on-disk copy, keyed by absolute path.
   * A dirty document is the truth the user sees; matching against the stale
   * disk copy would either miss the block or silently drop unsaved edits.
   */
  bufferOverrides?: Map<string, string>;

  /**
   * Called right before anything is written. The host uses it to abort if a
   * document changed while the diff was being resolved (TOCTOU).
   */
  assertBuffersCurrent?: () => void;

  /**
   * Resolve true to apply a block whose REPLACE contains a `=======` line,
   * which usually means the SEARCH separator was swallowed by the parser.
   */
  confirmSuspiciousReplace?: (files: string[]) => Promise<boolean>;

  /**
   * Resolve true to create, modify, delete, or move a `.gitignore` or
   * `.reptclipignore` file.
   * Changing one can un-ignore previously protected paths, so the host must
   * warn the user explicitly before this is allowed to proceed. `moves`
   * carries the source paths of moves whose *destination* is a protection
   * file, so the dialog can name what leaves the old location.
   */
  confirmGitignoreEdits?: (
    paths: string[],
    moves?: Array<{ from: string; to: string }>,
  ) => Promise<boolean>;

  /**
   * Resolve true to delete or move ordinary files. Without this hook the
   * apply refuses destructive operations, so no caller can delete a file
   * silently. Protection files are reported through `confirmGitignoreEdits`
   * instead, so a single operation asks one question, not two.
   */
  confirmDestructive?: (operations: DestructiveOperation[]) => Promise<boolean>;
}

/** Options for `applySnapshot` (undo/redo). */
export interface SnapshotOptions {
  /** In-editor buffers that win over the on-disk copy, keyed by absolute path. */
  bufferOverrides?: Map<string, string>;

  /** Abort if a document changed while undo/redo was being prepared. */
  assertBuffersCurrent?: () => void;

  /** Resolve true to overwrite files that changed since the checkpoint. */
  confirmConflict?: (paths: string[]) => Promise<boolean>;
}

export interface FilePlan {
  absPath: string;
  /** Workspace-relative path (forward slashes), used to key a checkpoint. */
  relPath: string;
  existed: boolean;
  /** The file's content before this operation, if it existed. */
  original: string | undefined;
  content: string;
  deleted: boolean;
}

/** A diff path resolved against the workspace root. */
export interface ResolvedPath {
  /** The lexical absolute path used for the edit. */
  absPath: string;
  /** The workspace-relative real path, used for path-based rules. */
  realRelPath: string;
}
