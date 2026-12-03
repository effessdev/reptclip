// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import * as fs from "fs/promises";

/**
 * Snapshot of every file-backed document. Dirty buffers replace the stale
 * disk copy; versions for *all* documents let the host abort if any target
 * becomes dirty or changes while the diff is resolved.
 */
export function captureBuffers(): {
  buffers: Map<string, string>;
  assertCurrent: () => void;
} {
  const documents = vscode.workspace.textDocuments.filter(
    (document) => document.uri.scheme === "file",
  );
  const buffers = new Map<string, string>();
  const versions = new Map<string, number>();
  for (const document of documents) {
    versions.set(document.uri.toString(), document.version);
    if (document.isDirty) {
      buffers.set(document.uri.fsPath, document.getText());
    }
  }
  return {
    buffers,
    assertCurrent: () => {
      for (const document of documents) {
        if (versions.get(document.uri.toString()) !== document.version) {
          throw new Error(
            "A file changed while the diff was being prepared, so nothing was applied. Copy the block again, then run Execute again.",
          );
        }
      }
    },
  };
}

/** Confirms undo/redo when the files changed after the checkpoint. */
export async function confirmDiscard(
  paths: string[],
  action: "undo" | "redo",
): Promise<boolean> {
  const label = action === "undo" ? "Undo" : "Redo";
  const choice = await vscode.window.showWarningMessage(
    `${paths.join(", ")} changed since this diff was applied. ${label} will overwrite those edits and they cannot be recovered. Continue?`,
    { modal: true },
    "Continue",
  );
  return choice === "Continue";
}

/**
 * Checks if a file has changed on disk compared to the expected content.
 * Returns true if the file exists on disk with different content than expected.
 */
export async function hasFileChangedOnDisk(
  absPath: string,
  expectedContent: string | undefined,
): Promise<boolean> {
  try {
    const currentContent = await fs.readFile(absPath, "utf8");
    const currentExists = true;
    const expectedExists = expectedContent !== undefined;

    // File existence mismatch means it changed on disk
    if (currentExists !== expectedExists) {
      return true;
    }

    // Both exist but content differs
    if (currentExists && expectedExists && currentContent !== expectedContent) {
      return true;
    }

    return false;
  } catch {
    // File doesn't exist on disk
    return expectedContent !== undefined;
  }
}
