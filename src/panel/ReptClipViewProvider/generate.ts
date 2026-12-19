// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { copyToClipboard } from "../clipboard";
import {
  generateContext,
  generateFilesContext,
} from "../../core/context/generateContext";
import {
  outputWritePolicy,
  writeOutputFile,
} from "../../core/context/outputWriter";
import {
  DEFAULT_RUN_MODE,
  parseRunMode,
  pickFileListTokenLimit,
} from "../../core/context/runMode";
import { saveProjectState } from "../projectState";
import { confirmCopy } from "./secrets";
import { createOutlineProvider } from "./outline";
import type { UiState, WebviewToHostMessage } from "../../core/types";
import type { Post } from "./history";

/**
 * `WorkspaceConfiguration.inspect` exists in the editor, but a test host or a
 * minimal stand-in may not implement it. Without it the value is treated as
 * user-provided, which is the pre-existing behavior.
 */
function inspectOutputFile(config: vscode.WorkspaceConfiguration) {
  return typeof config.inspect === "function"
    ? config.inspect<string>("outputFile")
    : undefined;
}

/**
 * Outlines answered so far, keyed by absolute path. Kept per extension host
 * rather than per block: the point is to notice that a file moved between the
 * `outline` in one Execute click and the `read-lines` in a later one.
 */
const outlineHashes = new Map<string, string>();

/** LSP-backed symbol source for `outline`; `moreContext` falls back to text. */
const outlineProvider = createOutlineProvider();

/** Mirrors the webview's former formatTokenCount, now needed on the host
 * since the "Execute" status text is built here instead of in main.js. */
function formatTokenCount(count: number): string {
  if (count < 1000) {
    return String(count);
  }
  if (count < 1000000) {
    const thousands = count / 1000;
    return `${thousands.toFixed(1).replace(/\.0$/, "")}K`;
  }
  const millions = count / 1000000;
  return `${millions.toFixed(1).replace(/\.0$/, "")}M`;
}

export async function handleRun(
  message: Extract<WebviewToHostMessage, { type: "run" | "runFiles" }>,
  rootDir: string | undefined,
  post: Post,
): Promise<void> {
  if (!rootDir) {
    post({
      type: "runResult",
      ok: false,
      error: "Open a folder first.",
    });
    return;
  }

  try {
    await saveProjectState(rootDir, message.state);
  } catch (err) {
    post({
      type: "runResult",
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  try {
    const showLineCounts = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("showLineCounts", true);
    const aiInstructions = vscode.workspace
      .getConfiguration("reptclip")
      .get<string>("aiInstructions", "");
    const additionalAiInstructions = vscode.workspace
      .getConfiguration("reptclip")
      .get<string>("additionalAiInstructions", "");
    const overrideGitignore = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("overrideGitignore", false);
    const copyToClipboardEnabled = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("copyToClipboard", true);
    const outputFileSetting = vscode.workspace
      .getConfiguration("reptclip")
      .get<string>("outputFile", "");
    const outputPolicy = outputWritePolicy(
      outputFileSetting,
      inspectOutputFile(vscode.workspace.getConfiguration("reptclip")),
    );
    const includePromptSection = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("includePromptSection", true);
    const includeProjectInstructions = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("includeProjectInstructions", true);
    const includeSkills = vscode.workspace
      .getConfiguration("reptclip")
      .get<boolean>("includeSkills", true);
    const runMode =
      message.type === "run"
        ? parseRunMode(message.state.runMode)
        : DEFAULT_RUN_MODE;
    const fileListTokenLimit = pickFileListTokenLimit(
      runMode,
      vscode.workspace
        .getConfiguration("reptclip")
        .get<number>("fileListTokenLimit", 1000),
      vscode.workspace
        .getConfiguration("reptclip")
        .get<number>("lazyModeFileListTokenLimit", 5000),
    );
    const result =
      message.type === "runFiles"
        ? await generateFilesContext(
            rootDir,
            message.state,
            { overrideGitignore },
            (text) => post({ type: "runProgress", text }),
            includePromptSection,
          )
        : await generateContext(
            rootDir,
            message.state,
            showLineCounts,
            aiInstructions,
            { overrideGitignore },
            (text) => post({ type: "runProgress", text }),
            includePromptSection,
            includeProjectInstructions,
            additionalAiInstructions,
            includeSkills,
            fileListTokenLimit,
            runMode,
          );

    // The secret gate covers every sink, not just the clipboard: a file write
    // can carry the same text out of the extension, so it must not depend on
    // the clipboard switch.
    const writesFile = outputFileSetting.trim().length > 0;
    if (copyToClipboardEnabled || writesFile) {
      if (
        !(await confirmCopy(
          result.markdown,
          rootDir,
          copyToClipboardEnabled ? "copy" : "write",
        ))
      ) {
        post({
          type: "runResult",
          ok: false,
          error:
            "Cancelled: the text looks like it contains a secret. Nothing was copied or written.",
        });
        return;
      }
    }
    if (copyToClipboardEnabled) {
      await copyToClipboard(result.markdown);
    }
    if (outputFileSetting.trim()) {
      try {
        await writeOutputFile(rootDir, outputFileSetting, result.markdown, {
          allowOutside: outputPolicy.allowOutside,
          fromWorkspace: outputPolicy.fromWorkspace,
        });
      } catch (err) {
        // The context may already be on the clipboard; a refused file write
        // must not replace it with the error text.
        const message_ = err instanceof Error ? err.message : String(err);
        post({
          type: "runResult",
          ok: false,
          error: `The output file was not written: ${message_}`,
        });
        return;
      }
    }

    post({
      type: "runResult",
      ok: true,
      fileCount: result.attachedFiles.length,
      structureFileCount:
        message.type === "runFiles" ? undefined : result.allFiles.length,
      filesOnly: message.type === "runFiles",
      copiedToClipboard: copyToClipboardEnabled,
      writtenToFile: outputFileSetting.trim().length > 0,
      tokenCount: result.tokenCount,
    });
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    post({ type: "runResult", ok: false, error: message_ });
  }
}

/**
 * Runs a "read" Execute block: cat/outline/grep/read-lines commands that were
 * the body of a `block-type: read` clipboard paste. On success, builds the same
 * status text "More Context" always produced (unchanged). On failure, the
 * actual error goes to the clipboard and only a generic notice is returned.
 */
export async function runReadBlock(
  rootDir: string,
  body: string,
  state: UiState,
  post: Post,
  /**
   * Called as soon as a clipboard write succeeds, before anything else is
   * awaited. The retry record is tied to the text that is on the clipboard at
   * that moment; recording later lets a concurrent click's newer record be
   * overwritten by this one.
   */
  onCopied?: (text: string) => void,
): Promise<{ success: boolean; statusText: string; copiedText?: string }> {
  try {
    if (!body.trim()) {
      throw new Error(
        "The block has no commands. Add cat/outline/grep/read-lines lines below the header.",
      );
    }

    const config = vscode.workspace.getConfiguration("reptclip");
    // Loaded on first use, not at extension activation: `grepts` and the rest
    // of the `moreContext` module graph are otherwise required eagerly via a
    // static import, which blocks `resolveWebviewView` from rendering the
    // panel until that whole chain finishes loading.
    const { moreContext } = await import("../../core/moreContext/index.js");
    const result = await moreContext(rootDir, body, {
      grepBatchBytes: config.get<number>("searchBatchSize", 4 * 1024 * 1024),
      grepTimeoutMs: config.get<number>("searchTimeout", 15_000),
      overrideGitignore: config.get<boolean>("overrideGitignore", false),
      // One map per extension host: an outline answered in one Execute click
      // has to be visible to the read-lines in the next one, or the stale
      // warning could never fire.
      outlineHashes,
      outlineProvider,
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

    const copyToClipboardEnabled = config.get<boolean>("copyToClipboard", true);
    const outputFileSetting = config.get<string>("outputFile", "");
    const outputPolicy = outputWritePolicy(
      outputFileSetting,
      inspectOutputFile(config),
    );

    let copiedText: string | undefined;
    const writesFile = outputFileSetting.trim().length > 0;
    if (copyToClipboardEnabled || writesFile) {
      if (
        !(await confirmCopy(
          result.markdown,
          rootDir,
          copyToClipboardEnabled ? "copy" : "write",
        ))
      ) {
        return {
          success: false,
          statusText:
            "Cancelled: the text looks like it contains a secret. Nothing was copied or written.",
        };
      }
    }
    if (copyToClipboardEnabled) {
      await copyToClipboard(result.markdown);
      copiedText = result.markdown;
      onCopied?.(result.markdown);
    }
    let outputError: string | undefined;
    if (outputFileSetting.trim()) {
      try {
        await writeOutputFile(rootDir, outputFileSetting, result.markdown, {
          allowOutside: outputPolicy.allowOutside,
          fromWorkspace: outputPolicy.fromWorkspace,
        });
      } catch (err) {
        // The context is already on the clipboard (or was never copied); the
        // file refusal is reported in the status, not copied over the context.
        outputError = err instanceof Error ? err.message : String(err);
      }
    }

    const wroteFile =
      outputFileSetting.trim().length > 0 && outputError === undefined;
    const destinationStatus =
      copiedText !== undefined && wroteFile
        ? "Context copied to clipboard and written to file"
        : copiedText !== undefined
          ? "Context copied to clipboard"
          : wroteFile
            ? "Context written to file"
            : "Context generated but not written anywhere (please enable Copy to clipboard or specify Ouput file path)";

    // `moreContext` keys attachments by resolved path (`./a.ts` and `a.ts`
    // are one file, and case is folded on Windows), so the length is already
    // the number of files, not of sections.
    const statusText =
      `${destinationStatus}. ${result.attachedFiles.length} file(s) attached, ` +
      `${result.searchCount} search(es) run, ${result.searchResultCount} result(s) found. ` +
      `~${formatTokenCount(result.tokenCount)} token(s).`;

    if (outputError !== undefined) {
      if (copiedText === undefined) {
        return {
          success: false,
          statusText: `The output file was not written: ${outputError}`,
          copiedText,
        };
      }
      return {
        success: true,
        statusText: `${statusText} The output file was not written: ${outputError}`,
        copiedText,
      };
    }

    return { success: true, statusText, copiedText };
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    await copyToClipboard(message_);
    onCopied?.(message_);
    return {
      success: false,
      statusText: `Error copied to clipboard. ${message_}`,
      copiedText: message_,
    };
  }
}
