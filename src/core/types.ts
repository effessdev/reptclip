// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * The full set of controls exposed in the panel, and the shape that gets
 * persisted per-project and sent back and forth to the webview.
 */
export interface UiState {
  /** Current file attachment patterns. */
  attach: string;
  exclude: string;
  projectStructure: boolean;
  diffFormat: boolean;
  files: boolean;
  /**
   * Context detail mode chosen next to "Initial Context". Optional so that
   * state saved before the mode existed still loads.
   */
  runMode?: RunMode;
}

export function defaultUiState(): UiState {
  return {
    attach: "",
    exclude: "",
    projectStructure: true,
    diffFormat: true,
    files: false,
    runMode: "normal",
  };
}

export interface GenerateResult {
  markdown: string;
  allFiles: string[];
  attachedFiles: string[];
  /** Rough chars/4 estimate of the final markdown's token count, for the status line. */
  tokenCount: number;
}

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage =
  | {
      type: "init";
      state: UiState;
      hasWorkspace: boolean;
      canUndo: boolean;
      canRedo: boolean;
      previewPending: boolean;
      showExcludeField: boolean;
    }
  | { type: "previewState"; pending: boolean }
  | {
      type: "runResult";
      ok: true;
      fileCount: number;
      structureFileCount?: number;
      copiedToClipboard: boolean;
      writtenToFile: boolean;
      /** True when only the attached files were copied (Enter in a pattern box). */
      filesOnly?: boolean;
      tokenCount: number;
      searchCount?: number;
      searchResultCount?: number;
    }
  | { type: "runResult"; ok: false; error: string }
  | { type: "executeResult"; status: string; isError: boolean }
  | {
      type: "undoResult";
      ok: true;
      modified: number;
      created: number;
      deleted: number;
    }
  | { type: "undoResult"; ok: false; error: string }
  | {
      type: "redoResult";
      ok: true;
      modified: number;
      created: number;
      deleted: number;
    }
  | { type: "redoResult"; ok: false; error: string }
  | { type: "undoRedoState"; canUndo: boolean; canRedo: boolean }
  | { type: "suggestResult"; requestId: number; items: string[] }
  | {
      type: "highlightResult";
      requestId: number;
      attach: boolean[];
      exclude: boolean[];
    }
  | { type: "moreContextProgress"; percent: number }
  | { type: "runProgress"; text: string }
  | { type: "mcpState"; running: boolean }
  | { type: "clipboardState"; running: boolean };

/** Context detail level chosen next to the "Initial Context" button. */
export type RunMode = "strict" | "normal" | "lazy";

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage =
  | { type: "stateChanged"; state: UiState }
  | { type: "run"; state: UiState }
  | { type: "runFiles"; state: UiState }
  | { type: "execute"; state: UiState }
  | { type: "applyPreview" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "suggest"; requestId: number; prefix: string }
  | { type: "highlight"; requestId: number; attach: string; exclude: string }
  | { type: "toggleClipboardWatcher" }
  | { type: "toggleMcp" }
  | { type: "connectMcp" }
  | { type: "resetMcpToken" }
  | { type: "ready" };
