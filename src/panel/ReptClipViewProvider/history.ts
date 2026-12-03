// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { Checkpoint } from "../../core/diffApplier";
import type { HostToWebviewMessage } from "../../core/types";

/** Sends a message to the webview. */
export type Post = (message: HostToWebviewMessage) => void;

/** Checkpoints are capped per project so the undo/redo stacks stay bounded. */
const MAX_CHECKPOINTS = 10;

/**
 * Undo/redo checkpoints, keyed by project root. Held in memory only (not
 * persisted via projectStorage): a checkpoint carries full before/after
 * file contents, which is more than we want to write to globalState, and
 * stale undo history surviving a VS Code restart would be surprising
 * anyway. The stacks live as long as the provider instance, so they
 * persist across the panel being hidden/shown but reset on reload.
 */
export class CheckpointHistory {
  readonly undoStacks = new Map<string, Checkpoint[]>();
  readonly redoStacks = new Map<string, Checkpoint[]>();

  /**
   * The diff fingerprint that produced each checkpoint. Undo forgets the
   * "already applied" guard, redo restores it. A WeakMap keeps the checkpoint
   * identity through both stacks without changing the core Checkpoint shape.
   */
  private readonly fingerprints = new WeakMap<Checkpoint, string>();

  canUndo(rootDir: string): boolean {
    return (this.undoStacks.get(rootDir)?.length ?? 0) > 0;
  }

  canRedo(rootDir: string): boolean {
    return (this.redoStacks.get(rootDir)?.length ?? 0) > 0;
  }

  /** Pushes onto the undo stack, dropping the oldest once past the cap. */
  pushUndo(
    rootDir: string,
    checkpoint: Checkpoint,
    fingerprint?: string,
  ): void {
    if (fingerprint !== undefined) {
      this.fingerprints.set(checkpoint, fingerprint);
    }
    this.push(this.undoStacks, rootDir, checkpoint);
  }

  /** The diff that produced this checkpoint, if the host recorded one. */
  fingerprintOf(checkpoint: Checkpoint): string | undefined {
    return this.fingerprints.get(checkpoint);
  }

  /** Pushes onto the redo stack, dropping the oldest once past the cap. */
  pushRedo(rootDir: string, checkpoint: Checkpoint): void {
    this.push(this.redoStacks, rootDir, checkpoint);
  }

  /** A fresh apply invalidates anything that could have been redone. */
  clearRedo(rootDir: string): void {
    this.redoStacks.set(rootDir, []);
  }

  /** Tells the webview whether the undo/redo buttons should be enabled. */
  sendState(rootDir: string, post: Post): void {
    post({
      type: "undoRedoState",
      canUndo: this.canUndo(rootDir),
      canRedo: this.canRedo(rootDir),
    });
  }

  /** Pushes a checkpoint onto a stack, dropping the oldest once past the cap. */
  private push(
    stacks: Map<string, Checkpoint[]>,
    rootDir: string,
    checkpoint: Checkpoint,
  ): void {
    const stack = stacks.get(rootDir) ?? [];
    stack.push(checkpoint);
    if (stack.length > MAX_CHECKPOINTS) {
      stack.shift();
    }
    stacks.set(rootDir, stack);
  }
}
