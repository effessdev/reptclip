// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { McpController } from "./panel/mcp/controller";
import { initializeReptclip } from "./panel/initialize";
import { createSkill } from "./panel/createSkill";
import { createReptclip } from "./panel/createReptclip";
import { ReptclipViewProvider } from "./panel/ReptClipViewProvider";
import { ClipboardWatcher } from "./panel/clipboardWatcher";
import {
  disposePreview,
  approveAllPendingPreviews,
} from "./panel/ReptClipViewProvider/preview";

export function activate(context: vscode.ExtensionContext): void {
  const provider = new ReptclipViewProvider(context.extensionUri);

  const clipboardWatcher = new ClipboardWatcher({
    readClipboard: () => Promise.resolve(vscode.env.clipboard.readText()),
    clearClipboard: () => Promise.resolve(vscode.env.clipboard.writeText("")),
    executeBlock: (text) => provider.executeClipboardBlock(text),
    onAutoApply: () => approveAllPendingPreviews(),
  });
  provider.attachClipboardWatcher(clipboardWatcher);
  context.subscriptions.push(clipboardWatcher);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ReptclipViewProvider.viewType,
      provider,
      {
        // Keep the webview alive when the user switches to another tab in the
        // bottom panel (Terminal, Output, ...). Without this the view's context
        // is destroyed on hide and the panel comes back empty of unsaved edits.
        webviewOptions: { retainContextWhenHidden: true },
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("reptclip.initialize", initializeReptclip),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("reptclip.createSkill", createSkill),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("reptclip.createReptclip", createReptclip),
  );

  // The status-bar MCP control (off by default) lets external AI tools use
  // this project.
  const mcp = new McpController(context, provider.panelLink());
  mcp.register();
  context.subscriptions.push(mcp);
}

export function deactivate(): void {
  // Cancels a pending preview and drops its document provider / status entry.
  disposePreview();
}
