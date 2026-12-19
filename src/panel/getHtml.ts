// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";

export function getHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
): string {
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, "webview-ui", "main.js"),
  );
  const styleUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, "webview-ui", "style.css"),
  );
  const nonce = getNonce();

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';"
  />
  <link href="${styleUri}" rel="stylesheet" />
  <title>ReptClip</title>
</head>
<body>
  <div class="content">
    <div id="warning" class="warning" hidden>Open a folder to use ReptClip.</div>

    <div id="top-row" class="top-row">
    <span id="status" class="status" aria-live="polite">Click "Initial Context" to copy it to your clipboard. Paste it into any chatbot, type your prompt, and hit Send.</span>

    <div id="pattern-pair" class="pattern-pair" hidden>
      <section id="attach-section" class="section pattern-column pattern-column--attach" hidden>
        <div class="pattern-editor">
          <div id="attach-backdrop" class="pattern-backdrop" aria-hidden="true"></div>
          <textarea
            id="attach"
            rows="1"
            spellcheck="false"
            placeholder="Files to attach (relative paths/glob patterns)."
          ></textarea>
        </div>
      </section>

      <div class="pattern-divider" aria-hidden="true" title="Drag to resize attach/exclude columns"></div>

      <section id="exclude-section" class="section pattern-column pattern-column--exclude" hidden>
        <div class="pattern-editor">
          <div id="exclude-backdrop" class="pattern-backdrop" aria-hidden="true"></div>
          <textarea
            id="exclude"
            rows="1"
            spellcheck="false"
            placeholder="Files to exclude from attached files."
          ></textarea>
        </div>
      </section>
    </div>
    </div>

  </div>

  <div class="actions">
    <div class="actions-tools">
      <span class="undo-redo-group">
        <button id="undoBtn" type="button" title="Undo the last applied diff" aria-label="Undo" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="1 4 1 10 7 10"></polyline>
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
          </svg>
        </button>
        <button id="redoBtn" type="button" title="Redo the last undone diff" aria-label="Redo" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="23 4 23 10 17 10"></polyline>
            <path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10"></path>
          </svg>
        </button>
      </span>
      <section class="section checkboxes">
        <label class="checkbox">
          <input type="checkbox" id="diffFormat" />
          <span>AI instructions</span>
        </label>
        <label class="checkbox">
          <input type="checkbox" id="structure" />
          <span>Project struct</span>
        </label>
        <label class="checkbox">
          <input type="checkbox" id="files" />
          <span>Files</span>
        </label>
      </section>
    </div>
    <div id="runGroup" class="run-group">
      <button id="runModeBtn" type="button" class="run-mode-toggle" title="Context detail level: Normal" aria-label="Context detail level: Normal. Click to change." aria-haspopup="menu" aria-expanded="false" aria-controls="runModeMenu">
        <span id="runModeLetter" class="run-mode-letter">N</span>
        <svg class="run-mode-caret" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="2 4 5 7 8 4"></polyline>
        </svg>
      </button>
      <button id="runBtn" type="button"><span class="label-full">Initial Context</span><span class="label-short">Context</span></button>
      <div id="runModeMenu" class="run-mode-menu" role="menu" hidden>
        <button type="button" class="run-mode-item" role="menuitemradio" data-mode="efficient">
          <span class="run-mode-title"><span class="run-mode-check" aria-hidden="true">✓</span><span class="run-mode-name">Efficient</span></span>
          <span class="run-mode-desc">Smaller context. Minimal sections for the lowest token use.</span>
        </button>
        <button type="button" class="run-mode-item selected" role="menuitemradio" data-mode="normal">
          <span class="run-mode-title"><span class="run-mode-check" aria-hidden="true">✓</span><span class="run-mode-name">Normal</span></span>
          <span class="run-mode-desc">Balanced context. The default sections and detail.</span>
        </button>
        <button type="button" class="run-mode-item" role="menuitemradio" data-mode="lazy">
          <span class="run-mode-title"><span class="run-mode-check" aria-hidden="true">✓</span><span class="run-mode-name">Lazy</span></span>
          <span class="run-mode-desc">Larger context. Extra detail and full listings for deeper answers.</span>
        </button>
      </div>
    </div>
    <button id="executeBtn" type="button" title='Run a "block-type: read" (cat/outline/grep/read-lines) or "block-type: write" (Search/Replace) block from the clipboard'><span class="label-full">Execute Block</span><span class="label-short">Execute</span></button>
  </div>

  <div id="suggest" class="suggest" role="listbox" hidden></div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function getNonce(): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
