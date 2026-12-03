// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { getHtml } from "../getHtml";
import {
  loadProjectState,
  saveProjectState,
  getConfiguredDefaultUiState,
  hasSavedProjectState,
} from "../projectStorage";
import type { WebviewToHostMessage } from "../../core/types";
import { handleExecute } from "./execute";
import { FileIndex } from "./fileIndex";
import { handleRun } from "./generate";
import { CheckpointHistory, type Post } from "./history";
import { handleRedo, handleUndo } from "./undoRedo";
import { chooseRootDir } from "../rootDir";

export class ReptclipViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "reptclip.panelView";

  /** Undo/redo checkpoints; in memory only, see `CheckpointHistory`. */
  private readonly history = new CheckpointHistory();

  /** Cached file lists and the watcher that keeps them fresh. */
  private readonly fileIndex = new FileIndex();

  /** The last real file's folder; keeps preview documents from re-scoping. */
  private lastRootDir: string | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly context: vscode.ExtensionContext,
  ) {}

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

    const rootDir = this.getRootDir();
    const state = rootDir
      ? loadProjectState(this.context, rootDir)
      : getConfiguredDefaultUiState();
    post({
      type: "init",
      state,
      hasWorkspace: !!rootDir,
      canUndo: !!rootDir && this.history.canUndo(rootDir),
      canRedo: !!rootDir && this.history.canRedo(rootDir),
      showExcludeField: vscode.workspace
        .getConfiguration("reptclip")
        .get<boolean>("showExcludeField", false),
    });

    if (rootDir) {
      this.fileIndex.watch(rootDir, webviewView, post);
    }

    // A new project (nothing saved yet) tracks the configured defaults live,
    // so editing a `reptclip.default*` setting updates the panel immediately
    // instead of only taking effect next time the panel is opened.
    if (rootDir) {
      const configListener = vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          e.affectsConfiguration("reptclip") &&
          !hasSavedProjectState(this.context, rootDir)
        ) {
          post({
            type: "init",
            state: getConfiguredDefaultUiState(),
            hasWorkspace: true,
            canUndo: this.history.canUndo(rootDir),
            canRedo: this.history.canRedo(rootDir),
            showExcludeField: vscode.workspace
              .getConfiguration("reptclip")
              .get<boolean>("showExcludeField", false),
          });
        }
      });
      webviewView.onDidDispose(() => configListener.dispose());
    }

    // NOTE: handlers are called without a preceding `await`. The apply
    // handler must start its clipboard read in the same tick the click
    // arrives (see handleApplyDiffs).
    webviewView.webview.onDidReceiveMessage(
      async (message: WebviewToHostMessage) => {
        switch (message.type) {
          case "stateChanged": {
            if (rootDir) {
              await saveProjectState(this.context, rootDir, message.state);
            }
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

          case "run": {
            await handleRun(message, rootDir, post, this.context);
            return;
          }

          case "execute": {
            await handleExecute(
              message,
              rootDir,
              post,
              this.context,
              this.history,
            );
            return;
          }

          case "undo": {
            await handleUndo(rootDir, post, this.history, this.context);
            return;
          }

          case "redo": {
            await handleRedo(rootDir, post, this.history, this.context);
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
