// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as vscode from "vscode";
import * as fs from "fs/promises";
import { isFileDocument, isSameFile } from "../../core/diffApplier";

/**
 * Snapshot of every file-backed document. Dirty buffers replace the stale
 * disk copy; versions for *all* documents let the host abort if any target
 * becomes dirty or changes while the diff is resolved.
 */
export function captureBuffers(
  sameFile: (first: string, second: string) => Promise<boolean> = isSameFile,
): {
  buffers: Map<string, string>;
  assertCurrent: (paths: readonly string[]) => Promise<void>;
} {
  const documents = vscode.workspace.textDocuments.filter((document) =>
    isFileDocument(document.uri),
  );
  const buffers = new Map<string, string>();
  const versions = new Map<string, number>();
  const dirtyDocuments = new Map<string, vscode.TextDocument>();
  for (const document of documents) {
    versions.set(document.uri.toString(), document.version);
    if (document.isDirty) {
      buffers.set(document.uri.fsPath, document.getText());
      dirtyDocuments.set(document.uri.fsPath, document);
    }
  }
  return {
    buffers,
    assertCurrent: async (paths) => {
      // Closing a dirty document discards its edits, so the snapshot stops
      // being what the user sees; its override would also hide the disk copy
      // from the "changed while prepared" guard. Refuse if it is a target.
      // The plan may spell the same file with other casing or through a link,
      // so identity comes from the filesystem, not from a lowercase string: a
      // different file that differs only by case must not abort the apply.
      // This lookup awaits, so it runs before the version scan below: that
      // scan must be the last thing before the caller's applyEdit.
      for (const path of paths) {
        let target = dirtyDocuments.get(path);
        if (target === undefined) {
          for (const [documentPath, document] of dirtyDocuments) {
            if (await sameFile(documentPath, path)) {
              target = document;
              break;
            }
          }
        }
        if (target?.isClosed === true) {
          throw new Error(
            "A file with unsaved changes was closed while the diff was being prepared, so nothing was applied. Copy the block again, then run Execute again.",
          );
        }
      }
      // Only documents that are part of this operation can invalidate it: an
      // unrelated editor may change while the preview is open, and refusing
      // then would blame the user for editing another file.
      const affected = new Set<vscode.TextDocument>();
      for (const document of documents) {
        const documentPath = document.uri.fsPath;
        if (paths.includes(documentPath)) {
          affected.add(document);
          continue;
        }
        for (const path of paths) {
          if (await sameFile(documentPath, path)) {
            affected.add(document);
            break;
          }
        }
      }
      for (const document of affected) {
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
