// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import {
  buildSkillTemplate,
  validateSkillName,
} from "../core/context/skillTemplate";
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

export async function createSkill(): Promise<void> {
  const rootDir = pickRootDir();
  if (!rootDir) {
    void vscode.window.showErrorMessage(
      "ReptClip: open a folder or workspace first.",
    );
    return;
  }

  const name = await vscode.window.showInputBox({
    title: "Create ReptClip Skill",
    prompt: "Folder name for the new skill",
    placeHolder: "release-notes",
    validateInput: validateSkillName,
  });
  if (name === undefined) {
    return;
  }

  const trimmed = name.trim();
  const validationError = validateSkillName(trimmed);
  if (validationError) {
    void vscode.window.showErrorMessage(`ReptClip: ${validationError}`);
    return;
  }

  const skillDir = path.join(rootDir, ".agent", "skills", trimmed);
  const skillPath = path.join(skillDir, "SKILL.md");

  try {
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(skillPath, buildSkillTemplate(trimmed), {
      encoding: "utf8",
      flag: "wx",
    });
    const document = await vscode.workspace.openTextDocument(skillPath);
    await vscode.window.showTextDocument(document);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      void vscode.window.showInformationMessage(
        `ReptClip: a skill named "${trimmed}" already exists.`,
      );
      try {
        const document = await vscode.workspace.openTextDocument(skillPath);
        await vscode.window.showTextDocument(document);
      } catch {
        void vscode.window.showErrorMessage(
          "ReptClip: could not open the existing skill.",
        );
      }
      return;
    }
    void vscode.window.showErrorMessage(
      `ReptClip: could not create the skill. ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
