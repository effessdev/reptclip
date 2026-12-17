// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as fs from "fs/promises";
import * as path from "path";
import {
  hasLevelOneMarkdownHeading,
  lowerMarkdownHeadings,
  markdownLines,
} from "../util/markdown";
import type { EmbedVerdict } from "../gitignoreScanner";
import { readFileSafe } from "../files/fileGuards";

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
 *
 * The contents go through `readFileSafe`, the same read the rest of the
 * embedding pipeline uses, so an oversized, binary, or non-UTF-8 file is
 * skipped instead of being pasted into the context verbatim.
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
    const result = await readFileSafe(absPath);
    if (result.skipped) {
      return undefined;
    }
    const expanded = guard
      ? await expandFileReferences(result.content ?? "", rootDir, guard)
      : (result.content ?? "");
    const trimmed = expanded.trim();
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

async function expandFileReferences(
  markdown: string,
  rootDir: string,
  guard: (relPath: string) => Promise<EmbedVerdict>,
): Promise<string> {
  const lines = markdownLines(markdown);
  let fence = "";

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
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
    if (fence) {
      continue;
    }

    const segments = line.split(/(`+[^`]*`+)/g);
    for (let segment = 0; segment < segments.length; segment += 2) {
      segments[segment] = await expandInlineReferences(
        segments[segment],
        rootDir,
        guard,
      );
    }
    lines[index] = segments.join("");
  }

  return lines.join("\n");
}

async function expandInlineReferences(
  line: string,
  rootDir: string,
  guard: (relPath: string) => Promise<EmbedVerdict>,
): Promise<string> {
  const referencePattern = /(^|[\s([{])@([^\s`"'<>()[\]{}]+)/g;
  let output = "";
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = referencePattern.exec(line)) !== null) {
    const includePath = match[2];
    const trailingPunctuation = includePath.match(/[.,;:!?]+$/)?.[0] ?? "";
    const reference = includePath.slice(
      0,
      includePath.length - trailingPunctuation.length,
    );
    if (!reference) {
      continue;
    }

    output += line.slice(cursor, match.index) + match[1];
    cursor = match.index + match[0].length;

    const absPath = path.resolve(rootDir, reference);
    const relPath = path.relative(rootDir, absPath);
    const verdict = await guard(relPath);
    if (!verdict.ok) {
      output += `@${reference}${trailingPunctuation}`;
      continue;
    }

    try {
      const result = await readFileSafe(verdict.absPath ?? absPath);
      output += result.skipped
        ? `@${reference}${trailingPunctuation}`
        : `${result.content ?? ""}${trailingPunctuation}`;
    } catch (error) {
      if (!isExpectedReadError(error)) {
        throw error;
      }
      output += `@${reference}${trailingPunctuation}`;
    }
  }

  return output + line.slice(cursor);
}

function isExpectedReadError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const code = error.code;
  return (
    typeof code === "string" &&
    ["EACCES", "EISDIR", "ELOOP", "ENOENT", "ENOTDIR", "EPERM"].includes(code)
  );
}
