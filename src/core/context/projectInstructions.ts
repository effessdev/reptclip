// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import {
  hasLevelOneMarkdownHeading,
  lowerMarkdownHeadings,
} from "../util/markdown";
import type { EmbedVerdict } from "../gitignoreScanner";

const PROJECT_INSTRUCTIONS_FILENAME = "REPTCLIP.md";

/**
 * Reads project-root REPTCLIP.md and normalizes its heading hierarchy when it
 * contains a level 1 heading. Missing, unreadable, and non-file entries are
 * treated the same as no project-specific instructions.
 *
 * When a guard is supplied, REPTCLIP.md is judged by it first, so a file the
 * user has `.gitignore`d (or `.reptclipignore`d) is not embedded as project
 * instructions either. The read then uses the guard's canonical path so a
 * symlinked workspace still reads the file the guard approved.
 */
export async function loadProjectInstructions(
  rootDir: string,
  guard?: (relPath: string) => Promise<EmbedVerdict>,
): Promise<string | undefined> {
  try {
    let absPath = path.join(rootDir, PROJECT_INSTRUCTIONS_FILENAME);
    if (guard) {
      const verdict = await guard(PROJECT_INSTRUCTIONS_FILENAME);
      if (!verdict.ok) {
        return undefined;
      }
      absPath = verdict.absPath ?? absPath;
    }
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      return undefined;
    }
    const content = await fs.readFile(absPath, "utf8");
    const trimmed = content.trim();
    if (!trimmed) {
      return undefined;
    }

    const normalized = hasLevelOneMarkdownHeading(trimmed)
      ? lowerMarkdownHeadings(trimmed)
      : trimmed;
    return normalized;
  } catch {
    return undefined;
  }
}
