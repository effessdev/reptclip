// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { copyToClipboard, readClipboard } from "../clipboard";
import { parseExecuteBlock } from "../../core/executeParser";
import { saveProjectState } from "../projectState";
import type { WebviewToHostMessage } from "../../core/types";
import { runReadBlock } from "./generate";
import { runWriteBlock } from "./apply";
import {
  clearExecution,
  peekExecution,
  rememberExecution,
  resolveExecution,
  type LastExecution,
} from "./lastExecution";
import type { CheckpointHistory, Post } from "./history";

export interface ExecuteOptions {
  clipboardText?: string;
  onBlockStarted?(text: string): void;
}

/**
 * Handles the single "Execute" button. The clipboard is exactly one block:
 * a `block-type: read` or `block-type: write` header decides which existing
 * pipeline the rest of the clipboard runs through (cat/outline/grep/read-lines, or
 * Search/Replace diffs) — never both at once.
 */
export async function handleExecute(
  message: Extract<WebviewToHostMessage, { type: "execute" }>,
  rootDir: string | undefined,
  post: Post,

  history: CheckpointHistory,
  onWriteState?: (writing: boolean) => void,
  options: ExecuteOptions = {},
): Promise<void> {
  // Read the clipboard in this same tick, before queueing anything: a click
  // must act on what was on the clipboard when it was made, not on what a
  // later confirmation dialog left behind.
  const clipboardTextPromise =
    options.clipboardText === undefined
      ? readClipboard()
      : Promise.resolve(options.clipboardText);
  clipboardTextPromise.catch(() => undefined);

  if (!rootDir) {
    post({
      type: "executeResult",
      status: "Open a folder first.",
      isError: true,
    });
    return;
  }

  // Snapshot the record before any await: this click may clear only what it
  // saw. A concurrent click can write a newer record while this one is
  // waiting on project state, and that newer retry must survive our failure.
  const seenAtClick = peekExecution(rootDir);

  try {
    await saveProjectState(rootDir, message.state);
  } catch (err) {
    post({
      type: "executeResult",
      status: err instanceof Error ? err.message : String(err),
      isError: true,
    });
    return;
  }

  let clipboardText: string;
  try {
    clipboardText = await clipboardTextPromise;
  } catch (err) {
    // A clipboard that cannot be read must not leave the button on "Working…".
    const message_ = err instanceof Error ? err.message : String(err);
    post({
      type: "executeResult",
      status: `Could not read the clipboard: ${message_}`,
      isError: true,
    });
    return;
  }
  // Clicking Execute twice is a retry, not a request to parse our own status
  // text: when the clipboard still holds exactly what the click saw when it
  // started, run the block that produced it instead.
  const blockText = resolveExecution(clipboardText, seenAtClick);
  let parsed;
  try {
    parsed = parseExecuteBlock(blockText);
  } catch (err) {
    // Neither a block nor our last output (or an output from another project):
    // forget the retry so a later click cannot revive an older block.
    clearExecution(rootDir, seenAtClick);
    const message_ = err instanceof Error ? err.message : String(err);
    await copyToClipboard(message_);
    post({
      type: "executeResult",
      status: `Error copied to clipboard. ${message_}`,
      isError: true,
    });
    return;
  }
  options.onBlockStarted?.(blockText);

  if (parsed.blockType === "read") {
    let outcome: Awaited<ReturnType<typeof runReadBlock>>;
    try {
      outcome = await runReadBlock(
        rootDir,
        parsed.body,
        message.state,
        post,
        (text) => rememberExecution(rootDir, blockText, text),
      );
    } catch (err) {
      clearExecution(rootDir, seenAtClick);
      postUnreportedFailure(post, err);
      return;
    }
    recordExecution(rootDir, outcome.copiedText, seenAtClick);
    post({
      type: "executeResult",
      status: outcome.statusText,
      isError: !outcome.success,
    });
    return;
  }

  let outcome: Awaited<ReturnType<typeof runWriteBlock>>;
  // Only a write can conflict with undo/redo; a read block must not claim one.
  try {
    onWriteState?.(true);
    outcome = await runWriteBlock(
      rootDir,
      parsed.body,
      history,
      (text) => rememberExecution(rootDir, blockText, text),
    );
  } catch (err) {
    clearExecution(rootDir, seenAtClick);
    postUnreportedFailure(post, err);
    return;
  } finally {
    onWriteState?.(false);
  }
  recordExecution(rootDir, outcome.copiedText, seenAtClick);
  post({
    type: "executeResult",
    status: outcome.statusText,
    isError: !outcome.success,
  });
  // A failed save may still have recorded a recovery entry and cleared redo,
  // so the panel is told after every write outcome, not only on success.
  history.sendState(rootDir, post);
}

/**
 * A run that could not even report its result (the clipboard write failed
 * twice, so `runReadBlock`/`runWriteBlock` rejected). Without this the message
 * handler rejects, nothing is posted, and the button stays on "Working…".
 */
function postUnreportedFailure(post: Post, err: unknown): void {
  const message_ = err instanceof Error ? err.message : String(err);
  post({
    type: "executeResult",
    status: `The block failed and its message could not be delivered: ${message_}`,
    isError: true,
  });
}

/**
 * A run that copied nothing (Copy to clipboard is off and no output file) has
 * no output a later click could match, so its record is dropped rather than
 * left to match a coincidentally identical clipboard text.
 */
function recordExecution(
  rootDir: string,
  copiedText: string | undefined,
  seenAtClick: LastExecution | undefined,
): void {
  if (copiedText === undefined) {
    clearExecution(rootDir, seenAtClick);
  }
  // A successful copy was recorded by `onCopied` at the moment it reached the
  // clipboard, so a concurrent click's newer record cannot be overwritten by
  // this run's later awaits (such as the output file write).
}
