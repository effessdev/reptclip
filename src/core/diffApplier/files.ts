// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";

/**
 * Files this tool is willing to edit in place. Context is capped at 1 MB and a
 * diff is generated from that context, so anything far above it is either a
 * mistake or a binary; refusing beats reading hundreds of megabytes into
 * memory just to fail later.
 */
const MAX_EDIT_BYTES = 8 * 1024 * 1024;

/**
 * Checks what a write to `absPath` would really touch, before any plan is
 * built and again right before the edit. A path that does not exist is fine
 * (the diff creates it). Anything else that is not a regular file is refused,
 * and so is a file with more than one hard link: editing one name would
 * silently rewrite every other name, including `.git/config`, `.env`, or a
 * gitignored file reached by a link the path-based guard cannot see.
 */
export async function assertWritableTarget(
  absPath: string,
  label: string,
): Promise<void> {
  let info: import("fs").Stats;
  try {
    info = await fs.stat(absPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return;
    }
    if (code === "ENOTDIR") {
      throw new Error(
        `Cannot edit ${label}: a parent path is not a directory. Nothing was applied.`,
      );
    }
    throw new Error(
      `Cannot edit ${label}: ${(err as Error).message}. Nothing was applied.`,
    );
  }
  if (info.isDirectory()) {
    throw new Error(
      `Cannot edit ${label}: it is a directory, not a file. Nothing was applied.`,
    );
  }
  if (!info.isFile()) {
    throw new Error(
      `Cannot edit ${label}: it is not a regular file. Nothing was applied.`,
    );
  }
  if (info.nlink > 1) {
    throw new Error(
      `Cannot edit ${label}: it is a hard link with ${info.nlink} names. ` +
        "Editing it would silently change every other name, so remove the link first.",
    );
  }
}

/**
 * Reads a file a diff wants to edit. Only "there is no such file" (ENOENT)
 * means "new file": a directory, a locked file, or a permission error must
 * abort the apply instead of being treated as an absent target and
 * overwritten with `createFile(overwrite: true)`.
 *
 * `enforceEditLimit` is off for undo/redo: a checkpoint must be restorable
 * even when the file grew past the limit after it was recorded.
 */
async function readFileIfExists(
  absPath: string,
  enforceEditLimit: boolean = true,
): Promise<string | undefined> {
  let stat: import("fs").Stats;
  try {
    stat = await fs.stat(absPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return undefined;
    }
    throw new Error(
      `Cannot read ${absPath}: ${(err as Error).message}. Nothing was applied.`,
    );
  }
  if (!stat.isFile()) {
    throw new Error(
      `Cannot edit ${absPath}: it is not a regular file. Nothing was applied.`,
    );
  }
  if (enforceEditLimit && stat.size > MAX_EDIT_BYTES) {
    throw new Error(
      `Cannot edit ${absPath}: it is ${(stat.size / (1024 * 1024)).toFixed(1)} MB, ` +
        `over the ${MAX_EDIT_BYTES / (1024 * 1024)} MB limit for applied diffs.`,
    );
  }
  try {
    return await fs.readFile(absPath, "utf8");
  } catch (err) {
    throw new Error(
      `Cannot read ${absPath}: ${(err as Error).message}. Nothing was applied.`,
    );
  }
}

/**
 * Checks whether a file has been modified on disk since the checkpoint was
 * recorded. Returns true if its existence or content differs from expected.
 */
export async function hasDiskChanges(
  absPath: string,
  expectedContent: string | undefined,
): Promise<boolean> {
  const currentContent = await readFileIfExists(absPath);
  const currentExists = currentContent !== undefined;
  const expectedExists = expectedContent !== undefined;

  if (currentExists !== expectedExists) {
    return true;
  }

  if (currentExists && expectedExists && currentContent !== expectedContent) {
    return true;
  }

  return false;
}

/** Schemes whose documents map to a real file on disk. */
const FILE_SCHEMES = new Set(["file", "vscode-remote"]);

/**
 * Whether this document addresses a file the extension may write. Remote
 * workspaces use `vscode-remote` in the extension host that owns the file, so it
 * shares the `fsPath` namespace. `vscode-vfs` is deliberately absent: it has no
 * node-fs path, and an override from it would mask the local file at the same
 * spelling.
 */
export function isFileDocument(uri: { scheme: string }): boolean {
  return FILE_SCHEMES.has(uri.scheme);
}

export async function isSameFile(
  first: string,
  second: string,
): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([
      fs.stat(first, { bigint: true }),
      fs.stat(second, { bigint: true }),
    ]);

    return a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;
  } catch {
    return false;
  }
}

/**
 * Buffer lookup by file identity.
 *
 * Exact path matches win immediately. Case-insensitive matches are accepted
 * only when the filesystem confirms that both paths refer to the same file.
 */
export async function findBufferOverride(
  overrides: Map<string, string> | undefined,
  absPath: string,
): Promise<string | undefined> {
  if (!overrides) {
    return undefined;
  }

  const exact = overrides.get(absPath);

  if (exact !== undefined) {
    return exact;
  }

  const needle = absPath.toLowerCase();

  for (const [key, value] of overrides) {
    if (key.toLowerCase() === needle && (await isSameFile(key, absPath))) {
      return value;
    }
  }

  return undefined;
}

/**
 * Reads the current content of a file, preferring an in-editor buffer over
 * the on-disk copy.
 */
export async function readCurrentContent(
  absPath: string,
  overrides: Map<string, string> | undefined,
  enforceEditLimit: boolean = true,
): Promise<string | undefined> {
  return (
    (await findBufferOverride(overrides, absPath)) ??
    (await readFileIfExists(absPath, enforceEditLimit))
  );
}
