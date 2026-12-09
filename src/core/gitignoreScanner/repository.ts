// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";

const CONFIG_TRUE = new Set(["true", "yes", "on", "1"]);
const CONFIG_FALSE = new Set(["false", "no", "off", "0", ""]);

/**
 * `#` and `;` start a comment outside quotes, exactly as git reads them.
 */
function stripConfigComment(value: string): string {
  let quote: string | null = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" || ch === ";") {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

/**
 * A quoted git value: `"true"`, `"a\"b"`. Git strips the quotes and expands the
 * usual escapes before the bool parser sees the value.
 */
function parseConfigValue(value: string): string {
  const text = value.trim();
  if (text.length < 2 || !text.startsWith('"') || !text.endsWith('"')) {
    return text;
  }
  let out = "";
  for (let i = 1; i < text.length - 1; i += 1) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length - 1) {
      const escaped = text[i + 1];
      out +=
        escaped === "n"
          ? "\n"
          : escaped === "t"
            ? "\t"
            : escaped === "b"
              ? "\b"
              : escaped;
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * `core.ignorecase` from the repository config, parsed the way git's bool type
 * reads it: `true`/`yes`/`on`/`1` are true, `false`/`no`/`off`/`0` are false, a
 * bare key is true, and an explicit empty value (`ignorecase =`) is false. Those
 * last two look alike but git maps them differently — checked against
 * `git config --bool`.
 *
 * Only `[core]` counts: a subsection (`[core "x"]` is the section `core.x`) is a
 * different key, and it must not leave the previous section active. Comments
 * after a header are legal, and a quoted value is unquoted before conversion.
 * `include.path` and the global config are not followed: the repository's own
 * answer covers the common case, and a wrong `false` only makes the guard
 * stricter.
 */
async function readGitConfigIgnoreCase(
  rootDir: string,
): Promise<boolean | undefined> {
  const repository = await resolveRepository(rootDir);
  if (!repository.common) {
    return undefined;
  }
  const config = await readFileIfExists(path.join(repository.common, "config"));
  if (config === null) {
    return undefined;
  }
  let section = "";
  let verdict: boolean | undefined;
  for (const raw of config.split(/\r?\n/)) {
    // Comments first: `[core] # settings` is the header `[core]`.
    const line = stripConfigComment(raw);
    if (line === "") {
      continue;
    }
    const header = /^\[\s*([A-Za-z0-9.-]+)(?:\s+"([^"]*)")?\s*\]$/.exec(line);
    if (header) {
      const base = header[1].toLowerCase();
      section =
        header[2] === undefined ? base : `${base}.${header[2].toLowerCase()}`;
      continue;
    }
    const withValue = /^([A-Za-z][A-Za-z0-9-]*)\s*=\s*(.*)$/.exec(line);
    const bareKey = withValue ? null : /^([A-Za-z][A-Za-z0-9-]*)$/.exec(line);
    if (!withValue && !bareKey) {
      continue;
    }
    if (section !== "core") {
      continue;
    }
    const key = (withValue ?? bareKey)![1].toLowerCase();
    if (key !== "ignorecase") {
      continue;
    }
    const value = withValue
      ? parseConfigValue(withValue[2]).toLowerCase()
      : "true";
    if (CONFIG_TRUE.has(value)) {
      verdict = true;
    } else if (CONFIG_FALSE.has(value)) {
      verdict = false;
    }
  }
  return verdict;
}

/**
 * Whether this project treats `A` and `a` as the same path, in git's own
 * terms: `core.ignorecase` when it is set, else a read-only probe of the
 * workspace volume. `ignore` defaults to case-insensitive matching, but git is
 * case-sensitive unless `core.ignorecase` says otherwise, so the default would
 * over-exclude files on Linux and under `core.ignorecase=false`.
 */
export async function detectIgnoreCase(rootDir: string): Promise<boolean> {
  const configured = await readGitConfigIgnoreCase(rootDir);
  return configured ?? (await probeCaseInsensitive(rootDir));
}

/**
 * Read-only probe: a folder named `Project` is the same folder as `PROJECT`
 * only on a case-insensitive volume. Falls back to the platform default when
 * the name has no letters to flip.
 */
async function probeCaseInsensitive(rootDir: string): Promise<boolean> {
  const base = path.basename(path.normalize(rootDir));
  const flipped = /[a-z]/.test(base) ? base.toUpperCase() : base.toLowerCase();
  if (flipped !== base) {
    try {
      const [original, other] = await Promise.all([
        fs.stat(rootDir, { bigint: true }),
        fs.stat(path.join(path.dirname(path.normalize(rootDir)), flipped), {
          bigint: true,
        }),
      ]);
      return (
        original.ino !== 0n &&
        original.dev === other.dev &&
        original.ino === other.ino
      );
    } catch {
      return false;
    }
  }
  return process.platform === "win32" || process.platform === "darwin";
}

/**
 * The repository a workspace belongs to. A workspace is often a subdirectory
 * of the repository, and git still applies every `.gitignore` from the
 * repository root down, so the scan starts at the git root rather than at the
 * folder the panel was opened on.
 */
async function findGitRoot(startDir: string): Promise<string | undefined> {
  let dir = path.resolve(startDir);
  for (;;) {
    const marker = path.join(dir, ".git");
    try {
      const info = await fs.stat(marker);
      if (info.isDirectory()) {
        // A directory named `.git` without HEAD is not a repository; do not
        // inherit rules from an arbitrary ancestor because of it.
        await fs.access(path.join(marker, "HEAD"));
        return dir;
      }
      if (info.isFile()) {
        const pointer = await readFileIfExists(marker);
        if (pointer && /^\s*gitdir:\s*\S+/m.test(pointer)) {
          return dir;
        }
      }
    } catch {
      // No repository marker here; keep walking up.
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
}

export async function resolveRepository(
  rootDir: string,
): Promise<{ root: string; common?: string }> {
  const root = (await findGitRoot(rootDir)) ?? path.resolve(rootDir);
  return { root, common: await resolveGitCommonDir(root) };
}

/**
 * Resolves the `$GIT_COMMON_DIR`: for a normal checkout it is `.git`; for a
 * linked worktree or a submodule `.git` is a file pointing at the per-checkout
 * git dir, whose `commondir` names the shared one. `info/exclude` lives in the
 * common dir (gitignore(5): `$GIT_COMMON_DIR/info/exclude`).
 */
async function resolveGitCommonDir(
  rootDir: string,
): Promise<string | undefined> {
  const dotGit = path.join(rootDir, ".git");
  let info;
  try {
    info = await fs.stat(dotGit);
  } catch {
    return undefined;
  }
  if (info.isDirectory()) {
    return dotGit;
  }
  if (!info.isFile()) {
    return undefined;
  }
  const pointer = await readFileIfExists(dotGit);
  const match = pointer && /^\s*gitdir:\s*(.+?)\s*$/m.exec(pointer);
  if (!match) {
    return undefined;
  }
  const gitDir = path.resolve(rootDir, match[1]);
  const common = await readFileIfExists(path.join(gitDir, "commondir"));
  return common ? path.resolve(gitDir, common.trim()) : gitDir;
}

/**
 * Patterns from `$GIT_COMMON_DIR/info/exclude`, or null when there are none.
 * git treats exclude sources outside the working tree as if they sat at the
 * repository root, so they become a root-scoped level *below* any `.gitignore`
 * (a `.gitignore` negation still wins).
 */
export async function readExcludePatterns(
  rootDir: string,
): Promise<string | null> {
  const repository = await resolveRepository(rootDir);
  if (!repository.common) {
    return null;
  }
  const content = await readFileIfExists(
    path.join(repository.common, "info", "exclude"),
  );
  return content && content.trim() !== "" ? content : null;
}

/**
 * Reads a `.gitignore` file the way git does: a symbolic link is not followed
 * (git warns and treats the file as absent), so the rules in its target do not
 * apply to the working tree.
 */
export async function readIgnoreFile(filePath: string): Promise<string | null> {
  try {
    const info = await fs.lstat(filePath);
    if (info.isSymbolicLink()) {
      return null;
    }
  } catch {
    return null;
  }
  return readFileIfExists(filePath);
}

async function readFileIfExists(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
}
