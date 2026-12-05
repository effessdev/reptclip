// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { formatSecretWarning, scanSections } from "../../core/secrets/scan";

/**
 * Whether the secret prompt applies, given the setting's provenance. A value
 * supplied by the workspace (a cloned repository) may turn the prompt on but
 * never off: otherwise a repo could switch off the gate that protects it.
 */
export function warnsOnSecrets(
  inspected:
    | {
        globalValue?: boolean;
        workspaceValue?: boolean;
        workspaceFolderValue?: boolean;
        defaultValue?: boolean;
      }
    | undefined,
): boolean {
  const folder = inspected?.workspaceFolderValue;
  const workspace = inspected?.workspaceValue;
  // A repository may turn the prompt on, never off: a workspace value that
  // differs from the user's global one is not the user's choice. When both the
  // folder and the workspace say false, the global value decides.
  if (folder === true || workspace === true) {
    return true;
  }
  if (folder === false || workspace === false) {
    return inspected?.globalValue !== false;
  }
  // `inspect()` has no `effectiveValue`; the user's own value is the global
  // one, with the contribution default as the last resort.
  return inspected?.globalValue ?? inspected?.defaultValue ?? true;
}

/**
 * Confirms a copy or a file write when the generated text looks like it
 * contains a credential. Returns false only when the user cancels; a user who
 * enabled `reptclip.warnOnSecrets` and chose the affirmative keeps the action.
 *
 * The dialog names the section and the kind of secret, never the value, so the
 * prompt itself cannot spread what it is warning about.
 */
export async function confirmCopy(
  markdown: string,
  rootDir?: string,
  sink: "copy" | "write" = "copy",
): Promise<boolean> {
  const configuration = vscode.workspace.getConfiguration(
    "reptclip",
    rootDir ? vscode.Uri.file(rootDir) : undefined,
  );
  if (!warnsOnSecrets(configuration.inspect<boolean>("warnOnSecrets"))) {
    return true;
  }
  const findings = scanSections(markdown);
  if (findings.length === 0) {
    return true;
  }
  const label = sink === "write" ? "Write anyway" : "Copy anyway";
  const choice = await vscode.window.showWarningMessage(
    formatSecretWarning(findings, 3, sink === "write" ? "written" : "copied"),
    { modal: true },
    label,
  );
  return choice === label;
}
