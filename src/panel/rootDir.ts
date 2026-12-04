// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export interface RootChoice {
  root: string | undefined;
  lastRoot: string | undefined;
}

/**
 * Picks the "current project" for a panel action.
 *
 * A real file in a workspace folder wins and is remembered. Anything else —
 * a ReptClip preview document, an untitled buffer, a webview — must not replace
 * that memory: a preview in a multi-root window would otherwise retarget
 * Execute and Undo to whatever folder that editor implied.
 *
 * Only `file` and `vscode-remote` are admitted. A remote window's documents use
 * `vscode-remote` but the same `fsPath`, so they are real targets; a `vscode-vfs`
 * document (GitHub Repositories) has no node-fs path at all, so admitting it
 * would point Execute at a root it cannot read. With nothing admitted, the
 * remembered folder or the first-folder fallback applies.
 */
export function chooseRootDir(
  activeScheme: string | undefined,
  activeFolder: string | undefined,
  folders: readonly string[],
  lastRoot: string | undefined,
): RootChoice {
  if (
    (activeScheme === "file" || activeScheme === "vscode-remote") &&
    activeFolder !== undefined
  ) {
    return { root: activeFolder, lastRoot: activeFolder };
  }

  const remembered =
    lastRoot !== undefined && folders.includes(lastRoot)
      ? lastRoot
      : folders[0];
  return { root: remembered, lastRoot: remembered };
}
