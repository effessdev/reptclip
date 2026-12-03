// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Stable key for a project across the spellings the editor can hand us: a
 * workspace folder may arrive with a trailing separator, and Windows opens
 * `C:\Repo` and `c:\repo` as the same folder. One helper for every per-project
 * map, so two maps cannot disagree about what "the same project" means.
 */
export function projectKey(rootDir: string): string {
  const trimmed = rootDir.replace(/[\\/]+$/, "");
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
}
