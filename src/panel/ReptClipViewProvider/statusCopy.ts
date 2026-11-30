// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import type { Post } from "./history";

/**
 * The status line is clamped to two lines in the webview (2.4em at a 1.2 line
 * height), so a copy can carry text the user cannot see. A cap keeps a
 * malformed or hostile message from turning the clipboard into an unbounded
 * write; anything longer is refused.
 */
export const MAX_STATUS_COPY_LENGTH = 100_000;

/**
 * Copies the status text the webview asked for. The webview sandbox has no
 * clipboard access, so this is the only writer. A failure is reported back
 * instead of being swallowed: the webview only shows its confirmation on an
 * acknowledged success.
 *
 * `requestId` is echoed untouched (or as 0 when it is not a finite number):
 * the webview uses it to discard an answer for a copy the user has already
 * superseded, so a slower first click cannot overwrite the feedback for the
 * second one.
 */
export async function handleCopyStatus(
  text: unknown,
  requestId: unknown,
  post: Post,
): Promise<void> {
  const id =
    typeof requestId === "number" && Number.isFinite(requestId)
      ? requestId
      : 0;
  if (
    typeof text !== "string" ||
    text.length === 0 ||
    text.length > MAX_STATUS_COPY_LENGTH
  ) {
    post({ type: "statusCopyResult", ok: false, requestId: id });
    return;
  }
  try {
    await vscode.env.clipboard.writeText(text);
    post({ type: "statusCopyResult", ok: true, requestId: id });
  } catch {
    post({ type: "statusCopyResult", ok: false, requestId: id });
  }
}
