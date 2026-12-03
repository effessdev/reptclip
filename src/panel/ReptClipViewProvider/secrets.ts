// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { formatSecretWarning, scanSections } from "../../core/secrets/scan";

/**
 * Confirms a clipboard copy when the generated text looks like it contains a
 * credential. Returns false only when the user cancels; a user who enabled
 * `reptclip.warnOnSecrets` and chose "Copy anyway" keeps the copy.
 *
 * The dialog names the section and the kind of secret, never the value, so the
 * prompt itself cannot spread what it is warning about.
 */
export async function confirmCopy(markdown: string): Promise<boolean> {
  const warn = vscode.workspace
    .getConfiguration("reptclip")
    .get<boolean>("warnOnSecrets", true);
  if (!warn) {
    return true;
  }
  const findings = scanSections(markdown);
  if (findings.length === 0) {
    return true;
  }
  const choice = await vscode.window.showWarningMessage(
    formatSecretWarning(findings),
    { modal: true },
    "Copy anyway",
  );
  return choice === "Copy anyway";
}
