// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { STATE_DIR_NAME } from "../core/gitignoreScanner/types";
import { stateFolderExists } from "./projectState";

const USAGE_COUNT_KEY = "reptclip.initializePromptUses";
const DISMISSED_KEY = "reptclip.initializePromptDismissed";
const MIN_USES_BEFORE_PROMPT = 3;

let promptedThisSession = false;
let promptInFlight = false;

function isStoreProjectStateEnabled(): boolean {
  return vscode.workspace
    .getConfiguration("reptclip")
    .get<boolean>("storeProjectState", true);
}

/**
 * Records a completed user action and, once the user has tried ReptClip a few
 * times in a project without `.reptclip`, offers to run `reptclip.initialize`.
 */
export async function maybePromptInitialize(
  rootDir: string | undefined,
  globalState?: vscode.Memento,
): Promise<void> {
  if (!rootDir || !globalState || !isStoreProjectStateEnabled()) {
    return;
  }

  const nextCount = (globalState.get<number>(USAGE_COUNT_KEY, 0) ?? 0) + 1;
  await globalState.update(USAGE_COUNT_KEY, nextCount);

  if (
    promptedThisSession ||
    promptInFlight ||
    nextCount < MIN_USES_BEFORE_PROMPT ||
    globalState.get<boolean>(DISMISSED_KEY, false)
  ) {
    return;
  }

  if (await stateFolderExists(rootDir)) {
    return;
  }

  promptedThisSession = true;
  promptInFlight = true;
  try {
    const choice = await vscode.window.showInformationMessage(
      `Initialize ${STATE_DIR_NAME} in this project to persist checkboxes, textboxes, last edit block hashes, and undo/redo state?`,
      "Initialize Project",
      "Not Now",
      "Don't Ask Again",
    );
    if (choice === "Initialize Project") {
      await vscode.commands.executeCommand("reptclip.initialize");
    } else if (choice === "Don't Ask Again") {
      await globalState.update(DISMISSED_KEY, true);
    }
  } finally {
    promptInFlight = false;
  }
}
