// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { getHtml } from "../getHtml";
import {
  loadProjectState,
  saveProjectState,
  getConfiguredDefaultUiState,
  hasSavedProjectState,
} from "../projectState";
import type { UiState, WebviewToHostMessage } from "../../core/types";
import { handleExecute } from "./execute";
import type { ExecuteOptions } from "./execute";
import { FileIndex } from "./fileIndex";
import { handleRun } from "./generate";
import { CheckpointHistory, type Post } from "./history";
import { handleRedo, handleUndo } from "./undoRedo";
import { chooseRootDir } from "../rootDir";
import {
  approvePendingPreview,
  hasPendingPreview,
  onPendingPreviewChange,
} from "./preview";
import type { PanelLink } from "../mcp/backend";

/** The part of the MCP server the panel's button needs. */
export interface McpToggle {
  isRunning(): boolean;
  toggle(): Promise<void>;
  connect(): Promise<void>;
  resetToken(): Promise<void>;
  onChange(listener: (running: boolean) => void): vscode.Disposable;
}

export interface ClipboardWatcherToggle {
  isRunning(): boolean;
  toggle(): void;
  onChange(listener: (running: boolean) => void): () => void;
}

/** Shown when a panel action is refused because a preview waits for a decision. */
const PREVIEW_OPEN = "A preview is open: click Apply or Cancel first.";

/**
 * Counts write blocks in flight. A counter, not a flag: overlapping requests
 * queue on the apply lock, so the first completion must not clear the busy
 * state for the second.
 */
export function createWriteCounter(): {
  enter(): void;
  leave(): void;
  busy(): boolean;
} {
  let count = 0;
  return {
    enter: () => {
      count += 1;
    },
    leave: () => {
      count = Math.max(0, count - 1);
    },
    busy: () => count > 0,
  };
}

export class ReptclipViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "reptclip.panelView";

  /** Undo/redo checkpoints; in memory only, see `CheckpointHistory`. */
  private readonly history = new CheckpointHistory();

  /** Cached file lists and the watcher that keeps them fresh. */
  private readonly fileIndex = new FileIndex();

  /** The last real file's folder; keeps preview documents from re-scoping. */
  private lastRootDir: string | undefined;

  /**
   * Write blocks in flight. It lives on the provider, not on one webview view:
   * VS Code may dispose and re-resolve the view while a write is still
   * running, and the replacement must see the same busy state.
   */
  private readonly writes = createWriteCounter();

  /** Set after construction; absent in hosts without the MCP server. */
  private mcp: McpToggle | undefined;

  /** Clipboard monitoring is opt-in and outlives the panel view. */
  private clipboardWatcher: ClipboardWatcherToggle | undefined;

  /** Refreshes the open panel's Undo/Redo and context-action buttons. */
  private refreshPanel: ((rootDir: string) => void) | undefined;

  /** Receives status updates from background clipboard executions when open. */
  private currentPost: Post | undefined;

  /** Latest panel controls, keyed by the project whose view supplied them. */
  private currentUiState: { rootDir: string; state: UiState } | undefined;

  /** Prevents clipboard monitoring from replaying a block already accepted. */
  private lastExecutedClipboardBlock:
    | { rootDir: string; text: string }
    | undefined;

  constructor(private readonly extensionUri: vscode.Uri) {}

  /** What MCP writes share with the panel: one history and one busy state. */
  panelLink(): PanelLink {
    return {
      history: this.history,
      writeStarted: () => this.writes.enter(),
      writeFinished: (rootDir) => {
        this.writes.leave();
        this.refreshPanel?.(rootDir);
      },
    };
  }

  attachMcp(mcp: McpToggle): void {
    this.mcp = mcp;
  }

  attachClipboardWatcher(watcher: ClipboardWatcherToggle): void {
    this.clipboardWatcher = watcher;
  }

  async executeClipboardBlock(
    text: string,
  ): Promise<"started" | "deferred"> {
    const rootDir = this.getRootDir();
    if (!rootDir || this.writes.busy() || hasPendingPreview(rootDir)) {
      return "deferred";
    }
    if (
      this.lastExecutedClipboardBlock?.rootDir === rootDir &&
      this.lastExecutedClipboardBlock.text === text
    ) {
      return "started";
    }

    const state =
      this.currentUiState?.rootDir === rootDir
        ? this.currentUiState.state
        : await loadProjectState(rootDir);
    if (this.writes.busy() || hasPendingPreview(rootDir)) {
      return "deferred";
    }

    const started = await this.executeBlock(
      { type: "execute", state },
      rootDir,
      this.currentPost ?? (() => undefined),
      { clipboardText: text },
      true,
    );
    return started ? "started" : "deferred";
  }

  private async executeBlock(
    message: Extract<WebviewToHostMessage, { type: "execute" }>,
    rootDir: string | undefined,
    post: Post,
    options?: ExecuteOptions,
    deferWhenBusy = false,
  ): Promise<boolean> {
    if (rootDir && hasPendingPreview(rootDir)) {
      post({
        type: "executeResult",
        status: PREVIEW_OPEN,
        isError: true,
      });
      return false;
    }
    if (rootDir) {
      await this.history.ensureHydrated(rootDir);
    }
    if (
      deferWhenBusy &&
      rootDir &&
      (this.writes.busy() || hasPendingPreview(rootDir))
    ) {
      return false;
    }
    await handleExecute(
      message,
      rootDir,
      post,
      this.history,
      (active) => {
        if (active) {
          this.writes.enter();
        } else {
          this.writes.leave();
        }
      },
      {
        ...options,
        onBlockStarted: (text) => {
          if (rootDir) {
            this.lastExecutedClipboardBlock = { rootDir, text };
          }
        },
      },
    );
    if (rootDir) {
      post({
        type: "previewState",
        pending: hasPendingPreview(rootDir),
      });
    }
    return true;
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    // NOTE: the view's context is kept alive across panel-tab switches via
    // `retainContextWhenHidden`, set at registration in extension.ts.
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, "webview-ui"),
      ],
    };
    webviewView.webview.html = getHtml(webviewView.webview, this.extensionUri);

    const post: Post = (message) => webviewView.webview.postMessage(message);
    this.currentPost = post;

    const rootDir = this.getRootDir();

    this.refreshPanel = (changedRoot) => {
      if (changedRoot === rootDir) {
        this.history.sendState(changedRoot, post);
        post({
          type: "previewState",
          pending: hasPendingPreview(changedRoot),
        });
      }
    };
    const mcpListener = this.mcp?.onChange((running) =>
      post({ type: "mcpState", running }),
    );
    const clipboardListener = this.clipboardWatcher?.onChange((running) =>
      post({ type: "clipboardState", running }),
    );
    webviewView.onDidDispose(() => {
      mcpListener?.dispose();
      clipboardListener?.();
      if (this.currentPost === post) {
        this.currentPost = undefined;
      }
      this.refreshPanel = undefined;
    });

    // "A preview waits" is not the whole busy state: the diff tab takes up to
    // ten seconds to appear, and the panel can click again meanwhile. `writes`
    // counts actual write blocks (a read block must not claim an apply), and a
    // counter — not a flag — survives two overlapping executes. It lives on the
    // provider so a re-resolved view sees the same state.
    const writes = this.writes;
    const busy = (): "apply" | "preview" | undefined =>
      rootDir !== undefined && hasPendingPreview(rootDir)
        ? "preview"
        : writes.busy()
          ? "apply"
          : undefined;
    const refuseWhenBusy = (): boolean => {
      const state = busy();
      if (state === undefined) {
        return false;
      }
      post({
        type: "executeResult",
        status:
          state === "apply"
            ? "An apply is in progress: wait for it to finish."
            : PREVIEW_OPEN,
        isError: true,
      });
      return true;
    };

    const sendInit = async (): Promise<void> => {
      if (rootDir) {
        await this.history.ensureHydrated(rootDir);
      }
      const state = rootDir
        ? await loadProjectState(rootDir)
        : getConfiguredDefaultUiState();
      this.currentUiState = rootDir ? { rootDir, state } : undefined;
      post({
        type: "init",
        state,
        hasWorkspace: !!rootDir,
        canUndo: !!rootDir && this.history.canUndo(rootDir),
        canRedo: !!rootDir && this.history.canRedo(rootDir),
        previewPending: !!rootDir && hasPendingPreview(rootDir),
        showExcludeField: vscode.workspace
          .getConfiguration("reptclip")
          .get<boolean>("showExcludeField", false),
      });
    };

    // The webview posts "ready" once its script has attached its own message
    // listener (see webview-ui/main.js). Posting "init" any earlier is a
    // silent no-op if the webview isn't listening yet — VS Code does not
    // queue messages sent before that, so the panel would render its
    // unchecked, all-fields-visible HTML defaults with no error on either
    // side. Waiting for this handshake instead of posting "init" immediately
    // here closes that race.

    // The panel is the decision surface: while a preview waits, Execute turns
    // into Apply and the status line says so, so a notification that the host
    // hides cannot leave the write undecidable.
    const previewListener = onPendingPreviewChange((root, pending) => {
      // The panel's captured folder is the one its actions act on; comparing
      // with a re-resolved root loses the notification as soon as the user
      // focuses a file from another workspace folder.
      if (root === rootDir) {
        post({ type: "previewState", pending });
      }
    });
    webviewView.onDidDispose(() => previewListener.dispose());

    if (rootDir) {
      this.fileIndex.watch(rootDir, webviewView, post);
    }

    // A new project (nothing saved yet) tracks the configured defaults live,
    // so editing a `reptclip.default*` setting updates the panel immediately
    // instead of only taking effect next time the panel is opened.
    if (rootDir) {
      const configListener = vscode.workspace.onDidChangeConfiguration(
        async (e) => {
          if (
            e.affectsConfiguration("reptclip") &&
            !(await hasSavedProjectState(rootDir))
          ) {
            await this.history.ensureHydrated(rootDir);
            const state = getConfiguredDefaultUiState();
            this.currentUiState = { rootDir, state };
            post({
              type: "init",
              state,
              hasWorkspace: true,
              canUndo: this.history.canUndo(rootDir),
              canRedo: this.history.canRedo(rootDir),
              previewPending: hasPendingPreview(rootDir),
              showExcludeField: vscode.workspace
                .getConfiguration("reptclip")
                .get<boolean>("showExcludeField", false),
            });
          }
        },
      );
      webviewView.onDidDispose(() => configListener.dispose());
    }

    // NOTE: handlers are called without a preceding `await`. The apply
    // handler must start its clipboard read in the same tick the click
    // arrives (see handleApplyDiffs).
    webviewView.webview.onDidReceiveMessage(
      async (message: WebviewToHostMessage) => {
        switch (message.type) {
          case "ready": {
            await sendInit();
            if (this.mcp) {
              post({ type: "mcpState", running: this.mcp.isRunning() });
            }
            if (this.clipboardWatcher) {
              post({
                type: "clipboardState",
                running: this.clipboardWatcher.isRunning(),
              });
            }
            return;
          }

          case "stateChanged": {
            if (rootDir) {
              this.currentUiState = { rootDir, state: message.state };
              try {
                await saveProjectState(rootDir, message.state);
              } catch (err) {
                post({
                  type: "executeResult",
                  status: err instanceof Error ? err.message : String(err),
                  isError: true,
                });
              }
            }
            return;
          }

          case "toggleMcp": {
            await this.mcp?.toggle();
            return;
          }

          case "toggleClipboardWatcher": {
            this.clipboardWatcher?.toggle();
            return;
          }

          case "connectMcp": {
            await this.mcp?.connect();
            return;
          }

          case "resetMcpToken": {
            await this.mcp?.resetToken();
            return;
          }

          case "suggest": {
            if (!rootDir) {
              return;
            }
            await this.fileIndex.suggest(
              rootDir,
              post,
              message.requestId,
              message.prefix,
            );
            return;
          }

          case "highlight": {
            if (!rootDir) {
              return;
            }
            await this.fileIndex.highlight(
              rootDir,
              post,
              message.requestId,
              message.attach,
              message.exclude,
            );
            return;
          }

          case "applyPreview": {
            if (rootDir && hasPendingPreview(rootDir)) {
              approvePendingPreview(rootDir);
              return;
            }
            // The first click is committing and the decision is gone: this is
            // the same decision, not a new one.
            if (writes.busy()) {
              return;
            }
            // Nothing waited for this folder: resynchronise the panel instead
            // of leaving it on a button that does nothing.
            if (rootDir) {
              post({
                type: "previewState",
                pending: hasPendingPreview(rootDir),
              });
            }
            post({
              type: "executeResult",
              status: "There is no preview to apply.",
              isError: true,
            });
            return;
          }

          case "run":
          case "runFiles": {
            if (refuseWhenBusy()) {
              return;
            }
            await handleRun(message, rootDir, post);
            return;
          }

          case "execute": {
            // A second Execute is deliberate: the apply queue serialises it and
            // the write re-enters the preview gate (see applyQueue).
            await this.executeBlock(message, rootDir, post);
            return;
          }

          case "undo": {
            if (refuseWhenBusy()) {
              return;
            }
            if (rootDir) {
              await this.history.ensureHydrated(rootDir);
            }
            await handleUndo(rootDir, post, this.history);
            return;
          }

          case "redo": {
            if (refuseWhenBusy()) {
              return;
            }
            if (rootDir) {
              await this.history.ensureHydrated(rootDir);
            }
            await handleRedo(rootDir, post, this.history);
            return;
          }
        }
      },
    );
  }

  /**
   * Resolves the "current project" when the view is resolved: the last real
   * file's folder is remembered; preview, untitled and webview editors never
   * replace that memory. With nothing remembered, the first open folder is
   * both the fallback and the remembered target (the pre-existing behaviour).
   */
  private getRootDir(): string | undefined {
    // The workspace path as the user opened it: it addresses the files and it
    // keys the saved state, the undo history and the buffer lookup. Tying
    // those to the resolved path would move file operations and storage keys
    // to a different spelling (and lose the saved state for every folder with
    // an uppercase letter). Identity — a junction, a symlinked parent, another
    // casing — is resolved inside the lock, where that is all it is used for.
    //
    // A ReptClip preview document is not a project. When it is the active
    // editor, keep the last real folder instead of falling back to the first
    // one, or Execute/Undo would silently retarget another project in a
    // multi-root window.
    const activeUri = vscode.window.activeTextEditor?.document.uri;
    const activeFolder =
      activeUri === undefined
        ? undefined
        : vscode.workspace.getWorkspaceFolder(activeUri)?.uri.fsPath;
    const folders = (vscode.workspace.workspaceFolders ?? []).map(
      (folder) => folder.uri.fsPath,
    );
    const choice = chooseRootDir(
      activeUri?.scheme,
      activeFolder,
      folders,
      this.lastRootDir,
    );
    this.lastRootDir = choice.lastRoot;
    return choice.root;
  }
}
