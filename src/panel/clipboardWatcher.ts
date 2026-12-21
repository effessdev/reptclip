// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

export type ClipboardExecutionAttempt = "started" | "deferred";

export interface ClipboardWatcherOptions {
  readClipboard(): Promise<string>;
  executeBlock(text: string): Promise<ClipboardExecutionAttempt>;
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 1000;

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
  private lastExecutedText: string | undefined;
  private pendingText: string | undefined;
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
    this.pendingText = undefined;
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

      if (text !== this.lastObservedText) {
        this.lastObservedText = text;
        this.pendingText = isExecuteBlock(text) ? text : undefined;
      }
      if (
        this.pendingText === undefined ||
        this.pendingText === this.lastExecutedText
      ) {
        this.lastErrorMessage = undefined;
        return;
      }

      const pendingText = this.pendingText;
      const attempt = await this.options.executeBlock(pendingText);
      if (!this.running || generation !== this.generation) {
        return;
      }
      this.lastErrorMessage = undefined;
      if (attempt === "started") {
        this.lastExecutedText = pendingText;
        this.pendingText = undefined;
      }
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
