// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { addStateIgnoreEntry } from "../core/diffApplier/stateFolder";
import { STATE_DIR_NAME } from "../core/gitignoreScanner/types";
import { prepareStateFolder } from "./projectState";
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

async function stateFolderExists(rootDir: string): Promise<boolean> {
  try {
    const info = await fs.lstat(path.join(rootDir, STATE_DIR_NAME));
    return info.isDirectory();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return false;
    }
    throw err;
  }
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
