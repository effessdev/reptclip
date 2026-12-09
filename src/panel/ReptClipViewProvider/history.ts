// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import type { Checkpoint } from "../../core/diffApplier";
import type { HostToWebviewMessage } from "../../core/types";
import { loadCheckpointHistory, saveCheckpointHistory } from "../projectState";
import type { StoredCheckpoint, StoredHistory } from "../projectState";

/** Sends a message to the webview. */
export type Post = (message: HostToWebviewMessage) => void;

/** Checkpoints are capped per project so the undo/redo stacks stay bounded. */
const MAX_CHECKPOINTS = 10;

/**
 * Undo/redo checkpoints, keyed by project root. A checkpoint carries full
 * before/after file contents, so it is kept in memory for as long as the
 * provider instance lives (the panel being hidden/shown does not lose it).
 *
 * When a project has a `.reptclip` folder, the stacks are also written to
 * `undo-redo.json` on every change (see `persist`), and read back the first
 * time the project is seen in this session (see `ensureHydrated`), so Undo
 * and Redo survive a VS Code restart. Without the folder — or with
 * `reptclip.storeProjectState` off — nothing is written and everything still
 * works for the current session only, exactly as before.
 */
export class CheckpointHistory {
  readonly undoStacks = new Map<string, Checkpoint[]>();
  readonly redoStacks = new Map<string, Checkpoint[]>();

  /**
   * The diff fingerprint that produced each checkpoint. Undo forgets the
   * "already applied" guard, redo restores it. A WeakMap keeps the checkpoint
   * identity through both stacks without changing the core Checkpoint shape,
   * and survives a checkpoint moving from one stack to the other.
   */
  private readonly fingerprints = new WeakMap<Checkpoint, string>();

  /** One hydration per project per provider instance; memoized by rootDir. */
  private readonly hydrated = new Map<string, Promise<void>>();

  canUndo(rootDir: string): boolean {
    return (this.undoStacks.get(rootDir)?.length ?? 0) > 0;
  }

  canRedo(rootDir: string): boolean {
    return (this.redoStacks.get(rootDir)?.length ?? 0) > 0;
  }

  /**
   * Loads any persisted undo/redo stacks for `rootDir` into memory, the first
   * time this project is touched. Call this (and await it) before reading or
   * changing a project's stacks, so a fresh provider instance picks up what an
   * earlier session saved. Cheap to call again: later calls reuse the same
   * promise.
   */
  ensureHydrated(rootDir: string): Promise<void> {
    let pending = this.hydrated.get(rootDir);
    if (!pending) {
      pending = this.load(rootDir);
      this.hydrated.set(rootDir, pending);
    }
    return pending;
  }

  private async load(rootDir: string): Promise<void> {
    let stored: StoredHistory | undefined;
    try {
      stored = await loadCheckpointHistory(rootDir);
    } catch (err) {
      console.warn("ReptClip: could not load saved undo/redo history.", err);
      return;
    }
    if (!stored) {
      return;
    }
    // Nothing else populates these before hydration finishes, but the guard
    // keeps this safe if that ever changes.
    if (!this.undoStacks.has(rootDir)) {
      this.undoStacks.set(
        rootDir,
        stored.undo.slice(-MAX_CHECKPOINTS).map((entry) => this.revive(entry)),
      );
    }
    if (!this.redoStacks.has(rootDir)) {
      this.redoStacks.set(
        rootDir,
        stored.redo.slice(-MAX_CHECKPOINTS).map((entry) => this.revive(entry)),
      );
    }
  }

  private revive(entry: StoredCheckpoint): Checkpoint {
    const checkpoint: Checkpoint = { files: entry.files };
    if (entry.fingerprint !== undefined) {
      this.fingerprints.set(checkpoint, entry.fingerprint);
    }
    return checkpoint;
  }

  private toStored(checkpoint: Checkpoint): StoredCheckpoint {
    const fingerprint = this.fingerprints.get(checkpoint);
    return fingerprint === undefined
      ? { files: checkpoint.files }
      : { files: checkpoint.files, fingerprint };
  }

  /** Writes the current stacks out, if the project can persist them. */
  private async persist(rootDir: string): Promise<void> {
    try {
      await saveCheckpointHistory(rootDir, {
        undo: (this.undoStacks.get(rootDir) ?? []).map((cp) =>
          this.toStored(cp),
        ),
        redo: (this.redoStacks.get(rootDir) ?? []).map((cp) =>
          this.toStored(cp),
        ),
      });
    } catch (err) {
      console.warn("ReptClip: could not save undo/redo history.", err);
    }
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
    void this.persist(rootDir);
  }

  /** The diff that produced this checkpoint, if the host recorded one. */
  fingerprintOf(checkpoint: Checkpoint): string | undefined {
    return this.fingerprints.get(checkpoint);
  }

  /** Pushes onto the redo stack, dropping the oldest once past the cap. */
  pushRedo(rootDir: string, checkpoint: Checkpoint): void {
    this.push(this.redoStacks, rootDir, checkpoint);
    void this.persist(rootDir);
  }

  /** A fresh apply invalidates anything that could have been redone. */
  clearRedo(rootDir: string): void {
    this.redoStacks.set(rootDir, []);
    void this.persist(rootDir);
  }

  /** Pops the top of the undo stack, for a caller about to act on it. */
  popUndo(rootDir: string): Checkpoint | undefined {
    const checkpoint = this.undoStacks.get(rootDir)?.pop();
    if (checkpoint !== undefined) {
      void this.persist(rootDir);
    }
    return checkpoint;
  }

  /** Puts a checkpoint back on the undo stack (the pop didn't go through). */
  restoreUndo(rootDir: string, checkpoint: Checkpoint): void {
    this.push(this.undoStacks, rootDir, checkpoint);
    void this.persist(rootDir);
  }

  /** Pops the top of the redo stack, for a caller about to act on it. */
  popRedo(rootDir: string): Checkpoint | undefined {
    const checkpoint = this.redoStacks.get(rootDir)?.pop();
    if (checkpoint !== undefined) {
      void this.persist(rootDir);
    }
    return checkpoint;
  }

  /** Puts a checkpoint back on the redo stack (the pop didn't go through). */
  restoreRedo(rootDir: string, checkpoint: Checkpoint): void {
    this.push(this.redoStacks, rootDir, checkpoint);
    void this.persist(rootDir);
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
