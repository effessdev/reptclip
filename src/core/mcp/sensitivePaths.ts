// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Some files run code just by existing: editor tasks, CI workflows, git hooks,
 * dev containers. When MCP writes are allowed without approval, a model that
 * was tricked by text inside the project must not be able to plant one.
 */

/** Folders whose contents can execute commands. */
const EXECUTABLE_DIRS = new Set([
  ".vscode",
  ".devcontainer",
  ".husky",
  ".github",
]);

/**
 * `platform` is a parameter so the Windows rules can be tested anywhere. On
 * other systems `.vscode:notes` and `.vscode.` are ordinary names, so they are
 * judged as written.
 */
export function isAutoRunPath(
  relPath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const windows = platform === "win32";
  const segments = relPath
    .split(/[\\/]+/)
    .filter((s) => s !== "" && s !== ".")
    .map((s) => {
      // Windows ignores trailing dots and spaces and `::$DATA`-style suffixes.
      const name = windows ? s.split(":")[0].replace(/[. ]+$/, "") : s;
      return name.toLowerCase();
    });
  return segments.some(
    (s) =>
      EXECUTABLE_DIRS.has(s) ||
      s === ".devcontainer.json" ||
      s.endsWith(".code-workspace"),
  );
}
