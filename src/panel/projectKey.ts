// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Stable key for an in-memory per-project map: a workspace folder may arrive
 * with a trailing separator, and Windows opens `C:\Repo` and `c:\repo` as the
 * same folder. Persisted keys keep their own rule and must not fold case —
 * user settings are keyed by the path as it was opened (see `projectStorage`),
 * so folding them would orphan state saved by an earlier version.
 */
export function projectKey(rootDir: string): string {
  // A backslash is a separator only on Windows; on POSIX it is a filename
  // character, so trimming it there would merge two different folders.
  const trailing = process.platform === "win32" ? /[\\/]+$/ : /\/+$/;
  const trimmed = rootDir.replace(trailing, "");
  // A volume root ("C:\") and a POSIX root ("/") lose their meaning when the
  // trailing separator is dropped: "C:" is a drive-relative path.
  const stable =
    trimmed === "" || /^[A-Za-z]:$/.test(trimmed) ? rootDir : trimmed;
  return process.platform === "win32" ? stable.toLowerCase() : stable;
}
