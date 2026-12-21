// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";

/**
 * Copies text to the clipboard.
 *
 * Plain copies (Initial Context, MCP URLs, etc.) put the text on the clipboard
 * as-is. Results of executing a read/write block (and their error messages)
 * pass `blockResult: true` so they are wrapped in the `# ReptClip output` /
 * `# Prompt` framing the AI instructions describe; that framing tells the AI
 * the text came from ReptClip, not from the user.
 */
export async function copyToClipboard(
  text: string,
  options?: { blockResult?: boolean },
): Promise<void> {
  if (options?.blockResult) {
    const normalized =
      "# ReptClip output\n\n" + text.replace(/\n+$/, "") + "\n\n# Prompt\n\n";
    await vscode.env.clipboard.writeText(normalized);
  } else {
    await vscode.env.clipboard.writeText(text);
  }
}

export async function readClipboard(): Promise<string> {
  return vscode.env.clipboard.readText();
}
