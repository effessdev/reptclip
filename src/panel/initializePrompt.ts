// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { STATE_DIR_NAME } from "../core/gitignoreScanner/types";
import { stateFolderExists } from "./projectState";

const OPEN_COUNT_KEY = "reptclip.initializePromptOpens";
const DISMISSED_KEY = "reptclip.initializePromptDismissed";
const MIN_OPENS_BEFORE_PROMPT = 2;

let promptedThisSession = false;
let promptInFlight = false;

function isStoreProjectStateEnabled(): boolean {
  return vscode.workspace
    .getConfiguration("reptclip")
    .get<boolean>("storeProjectState", true);
}

/**
 * Records when ReptClip opens on a project and, after the very first open,
 * offers to run `reptclip.initialize` when `.reptclip` does not exist.
 */
export async function maybePromptInitialize(
  rootDir: string | undefined,
  globalState?: vscode.Memento,
): Promise<void> {
  if (!rootDir || !globalState || !isStoreProjectStateEnabled()) {
    return;
  }

  const nextCount = (globalState.get<number>(OPEN_COUNT_KEY, 0) ?? 0) + 1;
  await globalState.update(OPEN_COUNT_KEY, nextCount);

  if (
    promptedThisSession ||
    promptInFlight ||
    nextCount < MIN_OPENS_BEFORE_PROMPT ||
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
