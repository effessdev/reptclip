// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/** Which side of `applyEdit` a failure happened on. */
export type ApplyFailurePhase = "before-edit" | "after-edit";

/**
 * A failure that knows whether the workspace edit had already run.
 *
 * Before the edit nothing was written, so the caller may say so. After it,
 * VS Code does not promise a rollback and a save may have failed: the caller
 * must not claim "no files were changed" — the tree is in an unknown state.
 */
export class ApplyFailure extends Error {
  constructor(
    public readonly phase: ApplyFailurePhase,
    message: string,
  ) {
    super(message);
    this.name = "ApplyFailure";
  }
}
