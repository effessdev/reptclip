// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { copyToClipboard, readClipboard } from "../clipboard";
import { generateContext } from "../../core/context/generateContext";
import { writeOutputFile } from "../../core/context/outputWriter";
import { saveProjectState } from "../projectStorage";
import type { WebviewToHostMessage } from "../../core/types";
import type { Post } from "./history";

export async function handleRun(
  message: Extract<WebviewToHostMessage, { type: "run" }>,
  rootDir: string | undefined,
  post: Post,
  context: vscode.ExtensionContext,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "runResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  await saveProjectState(context, rootDir, message.state);

  try {
    const showLineCounts = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("showLineCounts", true);
    const aiInstructions = vscode.workspace
      .getConfiguration("reptclip")
      .get<string>("aiInstructions", "");
    const overrideGitignore = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("overrideGitignore", false);
    const result = await generateContext(
      rootDir,
      message.state,
      showLineCounts,
      aiInstructions,
      { overrideGitignore },
      (text) => post({ type: "runProgress", text }),
    );

    if (message.state.clipboard) {
      await copyToClipboard(result.markdown);
    }
    if (message.state.outputFile.trim()) {
      await writeOutputFile(rootDir, message.state.outputFile, result.markdown);
    }

    post({
      type: "runResult",
      ok: true,
      fileCount: result.attachedFiles.length,
      structureFileCount: result.allFiles.length,
      copiedToClipboard: message.state.clipboard,
      writtenToFile: message.state.outputFile.trim().length > 0,
      tokenCount: result.tokenCount,
    });
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "runResult", ok: false, error: message_ });
  }
}

export async function handleMoreContext(
  message: Extract<WebviewToHostMessage, { type: "moreContext" }>,
  rootDir: string | undefined,
  post: Post,
  context: vscode.ExtensionContext,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "runResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  await saveProjectState(context, rootDir, message.state);

  try {
    const clipboardText = await readClipboard();
    if (!clipboardText.trim()) {
      throw new Error(
        "Clipboard is empty. Please copy cat/grep commands first.",
      );
    }

    const config = vscode.workspace.getConfiguration("reptclip");
    // Loaded on first use, not at extension activation: `grepts` and the rest
    // of the `moreContext` module graph are otherwise required eagerly via a
    // static import, which blocks `resolveWebviewView` from rendering the
    // panel until that whole chain finishes loading.
    const { moreContext } = await import("../../core/moreContext/index.js");
    const result = await moreContext(rootDir, clipboardText, {
      grepBatchBytes: config.get<number>("searchBatchSize", 4 * 1024 * 1024),
      grepTimeoutMs: config.get<number>("searchTimeout", 15_000),
      overrideGitignore: config.get<boolean>("overrideGitignore", false),
      onSearchProgress: (percent) => {
        post({ type: "moreContextProgress", percent });
      },
      confirmContinueSearch: async ({ line }) => {
        const choice = await vscode.window.showWarningMessage(
          `Searching is taking longer than expected (${line}). Continue anyway?`,
          { modal: true },
          "Continue",
        );
        return choice === "Continue";
      },
    });

    if (message.state.clipboard) {
      await copyToClipboard(result.markdown);
    }
    if (message.state.outputFile.trim()) {
      await writeOutputFile(rootDir, message.state.outputFile, result.markdown);
    }

    post({
      type: "runResult",
      ok: true,
      fileCount: result.attachedFiles.length,
      copiedToClipboard: message.state.clipboard,
      writtenToFile: message.state.outputFile.trim().length > 0,
      tokenCount: result.tokenCount,
      searchCount: result.searchCount,
      searchResultCount: result.searchResultCount,
    });
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "runResult", ok: false, error: message_ });
  }
}
