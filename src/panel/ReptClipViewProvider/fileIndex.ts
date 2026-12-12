// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSia)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import {
  collectCandidates,
  filterCandidates,
} from "../../core/files/completions";
import { collectNonIgnoredFiles } from "../../core/gitignoreScanner";
import { matchesAnyFile } from "../../core/files/patternMatcher";
import { tokenize } from "../../core/tokens/tokenizer";
import type { Post } from "./history";

/**
 * Cached workspace file lists behind autocomplete and token highlighting,
 * kept fresh by a filesystem watcher.
 */
export class FileIndex {
  /** Cached workspace path list used for autocomplete; built on first use. */
  private candidates?: Promise<string[]>;

  /** Cached non-gitignored file list used for token highlighting. */
  private files?: Promise<string[]>;

  /** Last highlight evaluation, replayed whenever the file list changes. */
  private lastHighlight?: {
    requestId: number;
    attach: string;
    exclude: string;
  };

  /** Watches the workspace so the cached file list stays fresh. */
  private fileWatcher?: vscode.FileSystemWatcher;

  /** Debounce timer coalescing bursts of filesystem events. */
  private fileChangeTimer?: ReturnType<typeof setTimeout>;

  /** Last `overrideGitignore` value the caches were built with. */
  private overrideUsed = false;

  /**
   * Reads the per-project override and drops the caches when it changed, so a
   * settings edit takes effect on the next suggestion instead of waiting for a
   * file event.
   */
  private scanner(rootDir: string): { overrideGitignore: boolean } {
    const overrideGitignore = vscode.workspace
      .getConfiguration("reptclip", vscode.Uri.file(rootDir))
      .get<boolean>("overrideGitignore", false);
    if (overrideGitignore !== this.overrideUsed) {
      this.overrideUsed = overrideGitignore;
      this.candidates = undefined;
      this.files = undefined;
    }
    return { overrideGitignore };
  }

  /** Answers an autocomplete request. */
  async suggest(
    rootDir: string,
    post: Post,
    requestId: number,
    prefix: string,
  ): Promise<void> {
    const scanner = this.scanner(rootDir);
    this.candidates ??= collectCandidates(rootDir, scanner);
    const candidates = await this.candidates;
    post({
      type: "suggestResult",
      requestId,
      items: filterCandidates(candidates, prefix),
    });
  }

  /** Remembers the request (for replay on file changes) and evaluates it. */
  async highlight(
    rootDir: string,
    post: Post,
    requestId: number,
    attach: string,
    exclude: string,
  ): Promise<void> {
    this.lastHighlight = { requestId, attach, exclude };
    await this.evaluateHighlight(rootDir, post, requestId, attach, exclude);
  }

  /**
   * The cached file list goes stale the moment a file is created/deleted,
   * so watch the workspace, drop the cache, and re-evaluate the patterns
   * already in the boxes — that is what makes colors update in real time.
   */
  watch(rootDir: string, webviewView: vscode.WebviewView, post: Post): void {
    this.fileWatcher?.dispose();
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(rootDir), "**/*"),
    );
    const scheduleRefresh = (uri?: vscode.Uri) => {
      // ReptClip's own state writes are not project files; reacting to them
      // would rescan the project on every checkbox click.
      if (uri && /[\\/]\.reptclip([\\/]|$)/i.test(uri.fsPath)) {
        return;
      }
      if (this.fileChangeTimer) {
        clearTimeout(this.fileChangeTimer);
      }
      this.fileChangeTimer = setTimeout(() => {
        this.files = undefined; // force a fresh scan on the next evaluation
        this.candidates = undefined; // force a fresh candidate list for suggestions
        if (this.lastHighlight) {
          void this.evaluateHighlight(
            rootDir,
            post,
            this.lastHighlight.requestId,
            this.lastHighlight.attach,
            this.lastHighlight.exclude,
          );
        }
      }, 200);
    };
    watcher.onDidCreate(scheduleRefresh);
    watcher.onDidChange(scheduleRefresh);
    watcher.onDidDelete(scheduleRefresh);
    this.fileWatcher = watcher;
    webviewView.onDidDispose(() => {
      watcher.dispose();
      if (this.fileWatcher === watcher) {
        this.fileWatcher = undefined;
      }
    });
  }

  // Computes match flags for every attach/exclude token against the current
  // file list. Shared by the live request and the filesystem watcher.
  private async evaluateHighlight(
    rootDir: string,
    post: Post,
    requestId: number,
    attach: string,
    exclude: string,
  ): Promise<void> {
    const scanner = this.scanner(rootDir);
    this.files ??= collectNonIgnoredFiles(rootDir, scanner);
    const files = await this.files;
    post({
      type: "highlightResult",
      requestId,
      attach: tokenize(attach).map((p) => matchesAnyFile(files, p)),
      exclude: tokenize(exclude).map((p) => matchesAnyFile(files, p)),
    });
  }
}
