// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { buildReptclipTemplate } from "../core/context/reptclipTemplate";
import { chooseRootDir } from "./rootDir";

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

export async function createReptclip(): Promise<void> {
  const rootDir = pickRootDir();
  if (!rootDir) {
    void vscode.window.showErrorMessage(
      "ReptClip: open a folder or workspace first.",
    );
    return;
  }

  const reptclipPath = path.join(rootDir, "REPTCLIP.md");

  try {
    await fs.writeFile(reptclipPath, buildReptclipTemplate(rootDir), {
      encoding: "utf8",
      flag: "wx",
    });
    const document = await vscode.workspace.openTextDocument(reptclipPath);
    await vscode.window.showTextDocument(document);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      void vscode.window.showInformationMessage(
        "ReptClip: REPTCLIP.md already exists.",
      );
      try {
        const document = await vscode.workspace.openTextDocument(reptclipPath);
        await vscode.window.showTextDocument(document);
      } catch {
        void vscode.window.showErrorMessage(
          "ReptClip: could not open the existing REPTCLIP.md.",
        );
      }
      return;
    }
    void vscode.window.showErrorMessage(
      `ReptClip: could not create REPTCLIP.md. ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
