// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import type { ResolvedPath } from "./types";

/**
 * Strips a trailing NTFS alternate-data-stream suffix from a path's final
 * segment. For example, `.env::$DATA` becomes `.env`.
 */
export function stripAdsSuffix(relative: string): string {
  // NTFS alternate data streams are a Windows concept; on POSIX a colon is an
  // ordinary filename character, so stripping it there would judge `a:b`
  // against rules written for `a`.
  if (process.platform !== "win32") {
    return relative;
  }
  const segments = relative.split(/[\\/]+/).filter(Boolean);

  if (segments.length === 0) {
    return relative;
  }

  const lastIndex = segments.length - 1;
  segments[lastIndex] = segments[lastIndex].split(":")[0];

  return segments.join("/");
}

/** The files whose edit changes what is protected from the chatbot. */
const PROTECTION_FILE_NAMES = new Set([".gitignore", ".reptclipignore"]);

/** Whether a diff path's final segment is one of the protection files. */
export function isProtectionFile(relative: string): boolean {
  const base = stripAdsSuffix(relative).split("/").pop()!.toLowerCase();
  return PROTECTION_FILE_NAMES.has(base);
}

/**
 * Whether `absPath` is the *same file* as a protection file, without being
 * spelled that way. Symbolic links and junctions resolve through
 * `realRelPath`; hard links do not — they are one inode under two names — so
 * the only way to see them is to compare the inode with every protection file
 * on the target's ancestor chain.
 */
export async function aliasesProtectionFile(absPath: string): Promise<boolean> {
  let target;
  try {
    target = await fs.stat(absPath, { bigint: true });
  } catch {
    return false; // a path that does not exist yet cannot be an alias
  }
  if (!target.isFile() || target.ino === 0n) {
    return false;
  }
  // Walk to the filesystem root, not just to the workspace: the scanner applies
  // `.gitignore` files from the repository root down, so a hard link to an
  // *ancestor* `.gitignore` is just as dangerous as one to a file in here.
  let dir = path.dirname(path.resolve(absPath));
  for (;;) {
    for (const name of PROTECTION_FILE_NAMES) {
      try {
        const candidate = await fs.stat(path.join(dir, name), { bigint: true });
        if (candidate.dev === target.dev && candidate.ino === target.ino) {
          return true;
        }
      } catch {
        // No such file at this level; try the other name.
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return false;
    }
    dir = parent;
  }
}

/** Whether `candidate` is `root` itself or lives inside it, using OS case rules. */
function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);

  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

/**
 * Resolves a diff path against the workspace root, rejecting escapes.
 *
 * Returns:
 * - `absPath`: the lexical absolute path used for the edit.
 * - `realRelPath`: the workspace-relative real path, used for path-based rules.
 *
 * Resolving the deepest existing ancestor also prevents symlinks and directory
 * junctions from redirecting writes outside the workspace.
 */
export async function resolveFile(
  rootDir: string,
  relative: string,
): Promise<ResolvedPath> {
  const cleaned = relative
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");

  const root = path.resolve(rootDir);
  const abs = path.resolve(root, cleaned);
  const prefix = root.toLowerCase() + path.sep;

  if (
    abs.toLowerCase() !== root.toLowerCase() &&
    !abs.toLowerCase().startsWith(prefix)
  ) {
    throw new Error(`Diff path escapes the workspace: ${relative}`);
  }

  const rootReal = await fs.realpath(root).catch(() => undefined);

  if (rootReal === undefined) {
    throw new Error(
      `Diff path escapes the workspace: ${relative} (workspace root is not readable)`,
    );
  }

  let probe = abs;
  const trailing: string[] = [];

  for (;;) {
    let probeReal: string | undefined;

    try {
      probeReal = await fs.realpath(probe);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new Error(
          `Diff path cannot be resolved: ${relative} (${(err as Error).message})`,
        );
      }

      // A dangling symlink still redirects a write. Reject it explicitly.
      const linkInfo = await fs.lstat(probe).catch(() => undefined);

      if (linkInfo?.isSymbolicLink()) {
        throw new Error(
          `Diff path escapes the workspace: ${relative} (dangling link at ${probe})`,
        );
      }
    }

    if (probeReal !== undefined) {
      const resolved = trailing.length
        ? path.resolve(probeReal, ...trailing)
        : probeReal;

      if (!isInside(rootReal, resolved)) {
        throw new Error(
          `Diff path escapes the workspace: ${relative} (resolves to ${resolved})`,
        );
      }

      return {
        absPath: abs,
        realRelPath: path
          .relative(rootReal, resolved)
          .split(path.sep)
          .join("/"),
      };
    }

    const parent = path.dirname(probe);

    if (parent === probe) {
      throw new Error(`Diff path escapes the workspace: ${relative}`);
    }

    trailing.unshift(path.basename(probe));
    probe = parent;
  }
}
