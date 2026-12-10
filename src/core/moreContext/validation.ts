// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import * as fs from "fs/promises";
import { createEmbeddingGuard } from "../gitignoreScanner";
import type { ScannerOptions } from "../gitignoreScanner";
import { countFileLines } from "../files/fileGuards";
import type {
  EmbeddingGuard,
  MoreContextCommand,
  ValidatedCommand,
} from "./types";

/**
 * Pre-flight, all-or-nothing: every cat/outline path must clear the embedding
 * guard and be a real file; every grep path must clear the guard and be a file
 * or directory ("." means the project root). Nothing is read or searched until
 * the whole list passes.
 */
export async function validateCommands(
  rootDir: string,
  commands: MoreContextCommand[],
  scanner: ScannerOptions = {},
  outlineHashes?: Map<string, string>,
): Promise<ValidatedCommand[]> {
  const guard = createEmbeddingGuard(rootDir, scanner);
  const rejected: string[] = [];
  const validated: ValidatedCommand[] = [];

  for (const command of commands) {
    if (command.kind === "grep") {
      const absPaths = await validateSearchPaths(
        rootDir,
        command.request.paths,
        guard,
        rejected,
      );
      if (absPaths !== undefined) {
        validated.push({
          kind: "grep",
          request: command.request,
          absPaths,
          line: command.line,
        });
      }
      continue;
    }

    if (command.kind === "ls") {
      const relPath = command.relPath ?? ".";
      const absPath = await validateDirectoryPath(
        rootDir,
        relPath,
        guard,
        rejected,
      );
      if (absPath !== undefined) {
        validated.push({
          kind: "ls",
          relPath,
          absPath,
          recursive: command.recursive,
          line: command.line,
        });
      }
      continue;
    }

    const absPath = await validateFilePath(
      rootDir,
      command.relPath,
      guard,
      rejected,
    );
    if (absPath === undefined) continue;

    if (command.kind === "cat" || command.kind === "outline") {
      validated.push({ ...command, absPath });
      continue;
    }

    const totalLines = await countFileLines(absPath);
    if (
      totalLines !== undefined &&
      command.startLine > totalLines &&
      // A file that shrank below a line this outline promised is exactly the
      // stale case: let it through so the read can carry the note, instead of
      // failing the block with a line count the reader cannot act on.
      !outlineHashes?.has(absPath)
    ) {
      rejected.push(
        `${command.relPath} (start_line ${command.startLine} exceeds file's line count of ${totalLines})`,
      );
      continue;
    }
    validated.push({ ...command, absPath });
  }

  if (rejected.length > 0) {
    throw new Error(`Cannot run commands: ${rejected.join(", ")}`);
  }
  return validated;
}

/** Validate a path that must resolve to an embeddable regular file. */
async function validateFilePath(
  rootDir: string,
  relPath: string,
  guard: EmbeddingGuard,
  rejected: string[],
): Promise<string | undefined> {
  const verdict = await guard(relPath);
  if (!verdict.ok) {
    rejected.push(`${relPath} (${verdict.reason ?? "cannot be embedded"})`);
    return undefined;
  }

  const absPath = verdict.absPath ?? path.join(rootDir, relPath);
  try {
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      rejected.push(`${relPath} (not a file)`);
      return undefined;
    }
  } catch {
    rejected.push(`${relPath} (not found)`);
    return undefined;
  }
  return absPath;
}

/** Validate grep targets; an omitted path (or ".") means the project root. */
async function validateSearchPaths(
  rootDir: string,
  requestedPaths: string[],
  guard: EmbeddingGuard,
  rejected: string[],
): Promise<string[] | undefined> {
  const relPaths = requestedPaths.length > 0 ? requestedPaths : ["."];
  const absPaths: string[] = [];
  let valid = true;

  for (const relPath of relPaths) {
    if (relPath === "." || relPath === "./") {
      absPaths.push(rootDir);
      continue;
    }

    // Know whether this target is a directory before the guard judges it:
    // directory-only patterns (`build/`) and their negations match `build/`,
    // not the file-shaped `build`.
    let isDirectory = false;
    try {
      const stat = await fs.stat(path.join(rootDir, relPath));
      if (!stat.isFile() && !stat.isDirectory()) {
        rejected.push(`${relPath} (not a file or directory)`);
        valid = false;
        continue;
      }
      isDirectory = stat.isDirectory();
    } catch {
      rejected.push(`${relPath} (not found)`);
      valid = false;
      continue;
    }

    const verdict = await guard(relPath, { isDirectory });
    if (!verdict.ok) {
      rejected.push(`${relPath} (${verdict.reason ?? "cannot be searched"})`);
      valid = false;
      continue;
    }

    absPaths.push(verdict.absPath ?? path.join(rootDir, relPath));
  }

  return valid ? absPaths : undefined;
}

/** Validate an `ls` target: it must clear the guard and be a directory. */
async function validateDirectoryPath(
  rootDir: string,
  relPath: string,
  guard: EmbeddingGuard,
  rejected: string[],
): Promise<string | undefined> {
  if (relPath === "." || relPath === "./") {
    return rootDir;
  }
  try {
    const stat = await fs.stat(path.join(rootDir, relPath));
    if (!stat.isDirectory()) {
      rejected.push(`${relPath} (not a directory)`);
      return undefined;
    }
  } catch {
    rejected.push(`${relPath} (not found)`);
    return undefined;
  }

  const verdict = await guard(relPath, { isDirectory: true });
  if (!verdict.ok) {
    rejected.push(`${relPath} (${verdict.reason ?? "cannot be listed"})`);
    return undefined;
  }
  return verdict.absPath ?? path.join(rootDir, relPath);
}
