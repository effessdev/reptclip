// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { addStateIgnoreEntry } from "../core/diffApplier/stateFolder";
import { prepareStateFolder, stateFolderExists } from "./projectState";
import { chooseRootDir } from "./rootDir";

/** Same "current project" rule the panel uses, without a remembered root. */
function pickRootDir(): string | undefined {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  const activeFolder =
    activeUri === undefined
      ? undefined
      : vscode.workspace.getWorkspaceFolder(activeUri)?.uri.fsPath;
  const folders = (vscode.workspace.workspaceFolders ?? []).map(
    (folder) => folder.uri.fsPath,
  );
  return chooseRootDir(activeUri?.scheme, activeFolder, folders, undefined)
    .root;
}

/**
 * Command handler for "ReptClip: Initialize Project". Creating `.reptclip`
 * used to happen implicitly on the first applied write block; now it only
 * happens here, as an explicit, one-time step.
 */
export async function initializeReptclip(): Promise<void> {
  const rootDir = pickRootDir();
  if (!rootDir) {
    void vscode.window.showErrorMessage(
      "ReptClip: open a folder or workspace first.",
    );
    return;
  }

  try {
    if (await stateFolderExists(rootDir)) {
      void vscode.window.showInformationMessage(
        "ReptClip is already initialized in this project.",
      );
      return;
    }

    const addedEntry = await addStateIgnoreEntry(rootDir);
    await prepareStateFolder(rootDir);

    void vscode.window.showInformationMessage(
      addedEntry
        ? "Initialized ReptClip: created .reptclip and added it to .gitignore."
        : "Initialized ReptClip: created .reptclip (.gitignore already ignored it).",
    );
  } catch (err) {
    void vscode.window.showErrorMessage(
      `ReptClip: could not initialize this project. ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
