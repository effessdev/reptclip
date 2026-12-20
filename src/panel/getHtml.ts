// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import { randomBytes } from "crypto";
import * as vscode from "vscode";
import panelHtml from "./panel.html";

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

  return panelHtml
    .replace(/\{\{cspSource\}\}/g, () => webview.cspSource)
    .replace(/\{\{nonce\}\}/g, () => nonce)
    .replace(/\{\{styleUri\}\}/g, () => styleUri.toString())
    .replace(/\{\{scriptUri\}\}/g, () => scriptUri.toString());
}

/** A fresh, unguessable value for the Content-Security-Policy. */
function getNonce(): string {
  return randomBytes(24).toString("base64url");
}
