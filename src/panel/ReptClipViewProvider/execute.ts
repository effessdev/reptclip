// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import { copyToClipboard, readClipboard } from "../clipboard";
import { parseExecuteBlock } from "../../core/executeParser";
import { saveProjectState } from "../projectStorage";
import type { WebviewToHostMessage } from "../../core/types";
import { runReadBlock } from "./generate";
import { runWriteBlock } from "./apply";
import type { CheckpointHistory, Post } from "./history";

/**
 * Handles the single "Execute" button. The clipboard is exactly one block:
 * a `block-type: read` or `block-type: write` header decides which existing
 * pipeline the rest of the clipboard runs through (cat/grep/read-lines, or
 * Search/Replace diffs) — never both at once.
 */
export async function handleExecute(
  message: Extract<WebviewToHostMessage, { type: "execute" }>,
  rootDir: string | undefined,
  post: Post,
  context: vscode.ExtensionContext,
  history: CheckpointHistory,
): Promise<void> {
  // Read the clipboard in this same tick, before queueing anything: a click
  // must act on what was on the clipboard when it was made, not on what a
  // later confirmation dialog left behind.
  const clipboardTextPromise = readClipboard();
  clipboardTextPromise.catch(() => undefined);

  if (!rootDir) {
    post({
      type: "executeResult",
      status: "Open a folder first.",
      isError: true,
    });
    return;
  }

  await saveProjectState(context, rootDir, message.state);

  const clipboardText = await clipboardTextPromise;
  let parsed;
  try {
    parsed = parseExecuteBlock(clipboardText);
  } catch (err) {
    const message_ = err instanceof Error ? err.message : String(err);
    await copyToClipboard(message_);
    post({
      type: "executeResult",
      status: "An error occurred. The error message was copied to clipboard.",
      isError: true,
    });
    return;
  }

  if (parsed.blockType === "read") {
    const outcome = await runReadBlock(
      rootDir,
      parsed.body,
      message.state,
      context,
      post,
    );
    post({
      type: "executeResult",
      status: outcome.statusText,
      isError: !outcome.success,
    });
    return;
  }

  const outcome = await runWriteBlock(rootDir, parsed.body, context, history);
  post({
    type: "executeResult",
    status: outcome.statusText,
    isError: !outcome.success,
  });
  if (outcome.success) {
    history.sendState(rootDir, post);
  }
}
