// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * What the last Execute click actually ran, and the exact text that click put
 * on the clipboard. The panel copies its own status and error text there, so a
 * second click used to parse that text as a block and fail with "must start
 * with block-type"; with this record the click is a retry instead.
 *
 * Kept in memory on purpose: a block can be a large diff, and a copy of the
 * user's code in `globalState` would outlive the session that produced it. The
 * map is keyed by the project so a retry in one folder never runs another
 * folder's block, and it lives for the extension host, not for one panel view.
 */
export interface LastExecution {
  /** The clipboard text that was executed (the block, header included). */
  block: string;
  /** The text this click copied, if it copied anything. */
  output: string;
}

const lastByProject = new Map<string, LastExecution>();

function projectKey(rootDir: string): string {
  // Windows opens `C:\Repo` and `c:\repo` as the same folder.
  return process.platform === "win32" ? rootDir.toLowerCase() : rootDir;
}

/** Remembers the block and the output of the click that just finished. */
export function rememberExecution(
  rootDir: string,
  block: string,
  output: string,
): void {
  lastByProject.set(projectKey(rootDir), { block, output });
}

/**
 * The block to run for this click: the remembered one when the clipboard still
 * holds exactly what the last click copied, otherwise the clipboard itself.
 */
export function resolveExecution(rootDir: string, clipboardText: string): string {
  const last = lastByProject.get(projectKey(rootDir));
  return last && clipboardText === last.output ? last.block : clipboardText;
}

/**
 * Forgets the record. Called when the clipboard is neither a block nor our own
 * output, so a later click cannot revive an older block by accident.
 */
export function clearExecution(rootDir: string): void {
  lastByProject.delete(projectKey(rootDir));
}
