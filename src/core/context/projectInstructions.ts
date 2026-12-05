// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import {
  hasLevelOneMarkdownHeading,
  lowerMarkdownHeadings,
} from "../util/markdown";

const PROJECT_INSTRUCTIONS_FILENAME = "REPTCLIP.md";

/**
 * Reads project-root REPTCLIP.md and normalizes its heading hierarchy when it
 * contains a level 1 heading. Missing, unreadable, and non-file entries are
 * treated the same as no project-specific instructions.
 */
export async function loadProjectInstructions(
  rootDir: string,
): Promise<string | undefined> {
  try {
    const stat = await fs.stat(
      path.join(rootDir, PROJECT_INSTRUCTIONS_FILENAME),
    );
    if (!stat.isFile()) {
      return undefined;
    }
    const content = await fs.readFile(
      path.join(rootDir, PROJECT_INSTRUCTIONS_FILENAME),
      "utf8",
    );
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
