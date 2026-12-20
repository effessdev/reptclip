// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";

export async function copyToClipboard(text: string): Promise<void> {
  const normalized =
    "# ReptClip output\n\n" +
    text.replace(/\n+$/, "") +
    "\n\n#Prompt\n\n";
  await vscode.env.clipboard.writeText(normalized);
}

export async function readClipboard(): Promise<string> {
  return vscode.env.clipboard.readText();
}
