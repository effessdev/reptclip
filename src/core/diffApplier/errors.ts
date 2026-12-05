// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { Checkpoint } from "./types";

/** Which side of `applyEdit` a failure happened on. */
export type ApplyFailurePhase = "before-edit" | "after-edit";

/** A file whose new text stayed in the buffer because the disk refused it. */
export interface UnsavedFile {
  relPath: string;
  /** The disk content when the save failed; `undefined` means it was absent. */
  disk: string | undefined;
}

/**
 * A failure that knows whether the workspace edit had already run.
 *
 * Before the edit nothing was written, so the caller may say so. After it,
 * VS Code does not promise a rollback and a save may have failed: the caller
 * must not claim "no files were changed" — the tree is in an unknown state.
 * When the edit landed, `checkpoint` carries what the caller needs to offer
 * Undo for a change the user can see; `unsaved` names the files whose new text
 * stayed in the buffer because the disk refused it.
 */
export class ApplyFailure extends Error {
  readonly unsaved?: readonly UnsavedFile[];
  /**
   * False when the operation cannot attribute any change to itself (a refused
   * workspace edit): the caller must not record a recovery entry for it.
   */
  readonly attributable: boolean;
  /**
   * Filled in by the layer that holds the pre-apply snapshot, once the edit is
   * known to have landed. Keeping the same error object preserves the stack.
   */
  checkpoint?: Checkpoint;

  constructor(
    public readonly phase: ApplyFailurePhase,
    message: string,
    details: { unsaved?: readonly UnsavedFile[]; attributable?: boolean } = {},
  ) {
    super(message);
    this.name = "ApplyFailure";
    this.unsaved = details.unsaved;
    this.attributable = details.attributable ?? true;
  }
}
