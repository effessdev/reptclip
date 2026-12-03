// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

export interface RootChoice {
  root: string | undefined;
  lastRoot: string | undefined;
}

/**
 * Picks the "current project" for a panel action.
 *
 * A real file in a workspace folder wins and is remembered. Any other active
 * editor — a ReptClip preview document, an untitled buffer, a webview — must
 * not replace that memory: a preview in a multi-root window would otherwise
 * retarget Execute and Undo to whatever folder that editor implied. With
 * nothing remembered, the pre-existing first-folder fallback still applies.
 */
export function chooseRootDir(
  activeScheme: string | undefined,
  activeFolder: string | undefined,
  folders: readonly string[],
  lastRoot: string | undefined,
): RootChoice {
  if (activeScheme === "file" && activeFolder !== undefined) {
    return { root: activeFolder, lastRoot: activeFolder };
  }

  const remembered =
    lastRoot !== undefined && folders.includes(lastRoot)
      ? lastRoot
      : folders[0];
  return { root: remembered, lastRoot: remembered };
}
