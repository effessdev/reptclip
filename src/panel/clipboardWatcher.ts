// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

export interface ClipboardWatcherOptions {
  readClipboard(): Promise<string>;
  clearClipboard(): Promise<void>;
  executeBlock(text: string): Promise<void>;
  pollIntervalMs?: number;
  /** Called when the clipboard contains the auto-apply marker. */
  onAutoApply?(): void;
}

const DEFAULT_POLL_INTERVAL_MS = 1000;

const AUTO_APPLY_MARKER = "reptclip-write-block-apply-granted: true";

function isExecuteBlock(text: string): boolean {
  return /^block-type: (?:read|write)(?:\r?\n|$)/.test(text);
}

export class ClipboardWatcher {
  private readonly timer: ReturnType<typeof setInterval>;
  private polling: Promise<void> | undefined;
  private readonly listeners = new Set<(running: boolean) => void>();
  private running = false;
  private generation = 0;
  private initialized = false;
  private lastObservedText: string | undefined;
  private lastErrorMessage: string | undefined;

  constructor(private readonly options: ClipboardWatcherOptions) {
    this.timer = setInterval(
      () => void this.pollNow(),
      options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    );
  }

  isRunning(): boolean {
    return this.running;
  }

  setRunning(running: boolean): void {
    if (this.running === running) {
      return;
    }

    this.running = running;
    this.generation += 1;
    this.initialized = false;
    this.lastObservedText = undefined;
    for (const listener of this.listeners) {
      listener(running);
    }
    if (running) {
      void this.pollNow();
    }
  }

  toggle(): void {
    this.setRunning(!this.running);
  }

  onChange(listener: (running: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  pollNow(): Promise<void> {
    if (this.polling) {
      return this.polling;
    }

    const polling = this.poll();
    this.polling = polling;
    void polling.then(
      () => this.clearPolling(polling),
      (error: unknown) => {
        this.clearPolling(polling);
        this.reportError(error);
      },
    );
    return polling;
  }

  private async poll(): Promise<void> {
    try {
      if (!this.running) {
        return;
      }

      const generation = this.generation;
      const text = await this.options.readClipboard();
      if (!this.running || generation !== this.generation) {
        return;
      }
      if (!this.initialized) {
        this.initialized = true;
        this.lastObservedText = text;
        this.lastErrorMessage = undefined;
        return;
      }

      if (text === this.lastObservedText) {
        this.lastErrorMessage = undefined;
        return;
      }
      this.lastObservedText = text;
      this.lastErrorMessage = undefined;

      // Check for auto-apply marker
      if (text === AUTO_APPLY_MARKER) {
        await this.options.clearClipboard();
        if (!this.running || generation !== this.generation) {
          return;
        }
        this.lastObservedText = "";
        this.options.onAutoApply?.();
        return;
      }

      if (!isExecuteBlock(text)) {
        return;
      }

      // Clear before executing so the block cannot be picked up a second time,
      // even if the clipboard is re-read while execution is in flight.
      await this.options.clearClipboard();
      if (!this.running || generation !== this.generation) {
        return;
      }
      this.lastObservedText = "";
      await this.options.executeBlock(text);
    } catch (error) {
      this.reportError(error);
    }
  }

  private clearPolling(polling: Promise<void>): void {
    if (this.polling === polling) {
      this.polling = undefined;
    }
  }

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== this.lastErrorMessage) {
      this.lastErrorMessage = message;
      console.warn("ReptClip: clipboard watcher failed.", error);
    }
  }

  dispose(): void {
    clearInterval(this.timer);
  }
}
