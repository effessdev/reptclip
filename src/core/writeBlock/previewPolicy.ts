// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Decides whether a prepared apply should be shown as a before/after diff.
 *
 * Applying is reversible (Undo/Redo plus git), so asking every time would be
 * the confirmation fatigue that hides real problems. The diff is shown only
 * when the result is not predictable from the block itself: a fuzzy match, a
 * delete/move, or a wide change.
 */
export type PreviewMode = "auto" | "always" | "never";

export interface PreviewCandidate {
  /** Files whose content actually changes; no-op blocks are not counted. */
  changedFiles: number;
  /** SEARCH blocks that only matched through the lenient fallback. */
  fuzzy: number;
  /** Deletes and moves in the block. */
  destructive: number;
}

/** Above this many changed files, "auto" shows the diff. */
export const PREVIEW_FILE_THRESHOLD = 3;

export function decidePreview(
  mode: PreviewMode,
  candidate: PreviewCandidate,
): boolean {
  if (candidate.changedFiles === 0) {
    return false;
  }

  if (mode === "never") {
    return false;
  }

  if (mode === "auto") {
    return (
      candidate.fuzzy > 0 ||
      candidate.destructive > 0 ||
      candidate.changedFiles > PREVIEW_FILE_THRESHOLD
    );
  }

  // An unrecognised value (a hand-edited setting) must fail towards showing
  // the diff, never towards writing without one.
  return true;
}
