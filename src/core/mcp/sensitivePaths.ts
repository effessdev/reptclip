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

export function isAutoRunPath(relPath: string): boolean {
  const segments = relPath
    .split(/[\\/]+/)
    .filter((s) => s !== "" && s !== ".")
    // Windows ignores trailing dots and spaces and `::$DATA`-style suffixes.
    .map((s) =>
      s
        .split(":")[0]
        .replace(/[. ]+$/, "")
        .toLowerCase(),
    );
  return segments.some(
    (s) =>
      EXECUTABLE_DIRS.has(s) ||
      s === ".devcontainer.json" ||
      s.endsWith(".code-workspace"),
  );
}
