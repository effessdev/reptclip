// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export interface WriteBlock {
  file: string;
  search: string;
  replace: string;
  /** A standalone file operation instead of a SEARCH/REPLACE block. */
  kind?: "move" | "delete" | "clear";
  destination?: string;
}

/**
 * A command that could not be applied and was skipped, with enough
 * information to show the user and to let it be retried.
 */
export interface FailedCommand {
  /** The file path as written in the write block. */
  file: string;
  /** Why the command could not be applied. */
  message: string;
  /** The original command, reconstructed verbatim, for pasting back for a retry. */
  raw: string;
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
  /**
   * Set when `after` never reached the disk (a failed save): the effect lives
   * in the document buffer, so the disk still holds `before`. Read on the same
   * object as the content it describes, so no lookups can drift.
   */
  unsaved?: boolean;
  /**
   * The disk content at the moment a save failed, before this operation's
   * write reached it (a creation is the empty file the host made). Undo
   * compares the disk against this, not against `before`, which may be a
   * dirty buffer's text.
   */
  diskAtFailure?: string | undefined;
}

/** One applied write block's worth of undo/redo information. */
export interface Checkpoint {
  files: FileSnapshot[];
}

export interface ApplyResult extends ApplySummary {
  /** Lets the caller push this apply onto an undo stack. */
  checkpoint: Checkpoint;
  /**
   * Commands skipped because of a content-level error (bad SEARCH, a
   * delete/move/clear on a missing or conflicting file), when
   * `ApplyOptions.collectFailures` was set. Empty otherwise.
   */
  failed: FailedCommand[];
  /**
   * Workspace-relative paths the user edited in the preview before approving
   * it. Their edited text is what was written, not the block's own REPLACE
   * text. Omitted when no preview ran or nothing was edited there.
   */
  editedInPreview?: string[];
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
   * Called right before anything is written, with the absolute paths this
   * operation will touch. The host uses it to abort if a document changed or
   * a dirty buffer was closed (and its edits discarded) while the write block
   * was being resolved or previewed (TOCTOU).
   */
  assertBuffersCurrent?: (paths: readonly string[]) => void | Promise<void>;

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

  /**
   * When true, a content-level error on one block (no match found, a
   * delete/move/clear on a missing or conflicting file, an edit after a
   * delete) is recorded instead of aborting the whole apply: the block is
   * skipped and reported in `ApplyResult.failed`, and every other block still
   * applies. Workspace-safety and confirmation failures (gitignore-excluded
   * paths, paths outside the project, declined confirmations) still abort
   * the whole apply regardless of this flag. Defaults to false, matching the
   * previous all-or-nothing behavior.
   */
  collectFailures?: boolean;

  /**
   * Decide whether to show the prepared changes as a diff. Called after every
   * plan is built and validated, before the destructive confirmation. The
   * host applies its own policy (for example by risk), so core stays free of
   * settings and UI.
   */
  shouldPreview?: (request: PreviewRequest) => boolean;

  /**
   * Show the prepared changes and resolve with what the user approved.
   *
   * - `"apply"`: every changed file was shown and approved.
   * - `"cancel"`: nothing may be written.
   * - `"incomplete"`: the user approved, but not every file could be shown
   *   (for example, only the first diff in a fallback).
   *
   * A delete or move is still confirmed through `confirmDestructive` when the
   * preview returned `"apply"`: one gate is not traded for another.
   */
  preview?: (request: PreviewRequest) => Promise<PreviewOutcome>;
}

/** What a host's preview actually showed and what the user decided. */
export type PreviewOutcome = "apply" | "cancel" | "incomplete";

/** Everything a host needs to show a before/after diff before writing. */
export interface PreviewRequest {
  /** Files whose content actually changes; no-op blocks are excluded. */
  changes: FilePlan[];
  /** SEARCH blocks that only matched through the lenient fallback. */
  fuzzy: number;
  /** Deletes and moves in the block. */
  destructive: DestructiveOperation[];
  /** Commands skipped because of a content-level error. */
  failed: FailedCommand[];
}

/** Options for `applySnapshot` (undo/redo). */
export interface SnapshotOptions {
  /** In-editor buffers that win over the on-disk copy, keyed by absolute path. */
  bufferOverrides?: Map<string, string>;

  /** Abort if a touched document changed or a dirty buffer was closed. */
  assertBuffersCurrent?: (paths: readonly string[]) => void | Promise<void>;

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
  /** Re-read the disk for this deletion immediately before the edit. */
  checkDisk?: boolean;
  /** The disk content the deletion expects; `undefined` means absent. */
  diskOriginal?: string | undefined;
}

/** A write-block path resolved against the workspace root. */
export interface ResolvedPath {
  /** The lexical absolute path used for the edit. */
  absPath: string;
  /** The workspace-relative real path, used for path-based rules. */
  realRelPath: string;
}
