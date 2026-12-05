// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";

const PROJECT_INSTRUCTIONS_FILENAME = "REPTCLIP.md";

function markdownLines(markdown: string): string[] {
  return markdown.replace(/\r\n?/g, "\n").split("\n");
}

/** Adds one heading level to ATX headings in Markdown. */
export function lowerMarkdownHeadings(markdown: string): string {
  const lines = markdownLines(markdown);
  let fence = "";

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) {
          fence = marker;
        } else if (marker[0] === fence[0] && marker.length >= fence.length) {
          fence = "";
        }
        return line;
      }
      if (fence) {
        return line;
      }

      return line.replace(
        /^([ \t]{0,3})(#{1,5})([ \t]+|$)/,
        (_match, indent, hashes, suffix) => `${indent}${hashes}#${suffix}`,
      );
    })
    .join("\n");
}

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

    let fence = "";
    let hasLevelOneHeading = false;
    for (const line of markdownLines(trimmed)) {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) {
          fence = marker;
        } else if (marker[0] === fence[0] && marker.length >= fence.length) {
          fence = "";
        }
        continue;
      }
      if (!fence && /^ {0,3}#(?:[ \t]+|$)/.test(line)) {
        hasLevelOneHeading = true;
        break;
      }
    }

    const normalized = hasLevelOneHeading
      ? lowerMarkdownHeadings(trimmed)
      : trimmed;
    return normalized;
  } catch {
    return undefined;
  }
}
