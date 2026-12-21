// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import * as path from "path";
import type { EmbedVerdict } from "../gitignoreScanner";
import { readFileSafe } from "../files/fileGuards";
import { mapLimit } from "../util/mapLimit";

/** Where skills live, relative to the project root. */
export const SKILLS_DIR = ".agent/skills";

const SKILL_PATH_PATTERN = /^\.agent\/skills\/([^/]+)\/SKILL\.md$/;
const SKILL_READ_CONCURRENCY = 8;
const MAX_DESCRIPTION_CHARS = 400;

export interface SkillInfo {
  name: string;
  description: string;
  /** Project-relative path of the skill's SKILL.md. */
  path: string;
}

/**
 * Picks the SKILL.md files out of the already-scanned, un-ignored file list.
 * No directory walk happens here, so anything the scanner hid stays hidden.
 */
export function findSkillPaths(allFiles: string[]): string[] {
  return allFiles.filter((file) =>
    SKILL_PATH_PATTERN.test(file.replace(/\\/g, "/")),
  );
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' || first === "'") && first === last) {
      return value.slice(1, -1);
    }
  }
  return value;
}

function splitFrontmatter(text: string): {
  fields: Record<string, string>;
  body: string;
} {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    return { fields: {}, body: lines.join("\n") };
  }
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (end === -1) {
    return { fields: {}, body: lines.join("\n") };
  }

  const fields: Record<string, string> = {};
  for (let i = 1; i < end; i++) {
    const match = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!match) {
      continue;
    }
    let value = match[2].trim();
    if (/^[>|][+-]?$/.test(value)) {
      // Block scalar: join the indented lines that follow.
      const parts: string[] = [];
      while (i + 1 < end && /^\s+\S/.test(lines[i + 1])) {
        i += 1;
        parts.push(lines[i].trim());
      }
      value = parts.join(" ");
    } else {
      value = unquote(value);
    }
    fields[match[1].toLowerCase()] = value;
  }
  return { fields, body: lines.slice(end + 1).join("\n") };
}

function singleLine(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > MAX_DESCRIPTION_CHARS
    ? `${collapsed.slice(0, MAX_DESCRIPTION_CHARS - 1)}…`
    : collapsed;
}

function firstProseLine(body: string): string {
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("<!--")) {
      return trimmed;
    }
  }
  return "";
}

/**
 * Builds a skill's summary from its SKILL.md. Frontmatter `name` and
 * `description` win; a missing `name` falls back to the folder name and a
 * missing `description` to the first prose line of the body.
 */
export function parseSkill(relPath: string, content: string): SkillInfo {
  const normalized = relPath.replace(/\\/g, "/");
  const folder = SKILL_PATH_PATTERN.exec(normalized)?.[1] ?? normalized;
  const { fields, body } = splitFrontmatter(content);
  return {
    name: singleLine(fields.name ?? "") || folder,
    description:
      singleLine(fields.description ?? "") || singleLine(firstProseLine(body)),
    path: normalized,
  };
}

/**
 * Reads every skill through the embedding guard, like REPTCLIP.md. A skill the
 * guard rejects, or that is binary, oversized or unreadable, is left out.
 */
export async function loadSkills(
  rootDir: string,
  allFiles: string[],
  guard: (relPath: string) => Promise<EmbedVerdict>,
): Promise<SkillInfo[]> {
  const results = await mapLimit(
    findSkillPaths(allFiles),
    SKILL_READ_CONCURRENCY,
    async (relPath): Promise<SkillInfo | undefined> => {
      try {
        const verdict = await guard(relPath);
        if (!verdict.ok) {
          return undefined;
        }
        const read = await readFileSafe(
          verdict.absPath ?? path.join(rootDir, relPath),
        );
        if (read.skipped) {
          return undefined;
        }
        return parseSkill(relPath, read.content ?? "");
      } catch {
        return undefined;
      }
    },
  );
  return results
    .filter((skill): skill is SkillInfo => skill !== undefined)
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** The "Skills" subsection of AI instructions. */
export function formatSkillsSection(
  skills: SkillInfo[],
  explain: boolean = true,
): string {
  if (skills.length === 0) {
    return "### Skills\n\nNo skills found.";
  }
  const entries = skills.map((skill) => {
    const description = skill.description ? ` — ${skill.description}` : "";
    return `- **${skill.name}**${description}\n  Path: \`${skill.path}\``;
  });
  if (!explain) {
    // The built-in instructions explain how to use skills ("Using skills").
    return `### Skills\n\nThese are the skills available in this project. See "Using skills" above for how to use them.\n\n${entries.join("\n")}`;
  }
  return `### Skills\n\nThese are reusable skills the user keeps in \`${SKILLS_DIR}\`. Each entry shows the skill's name, when it applies, and the path of its \`SKILL.md\`. Their contents are not loaded here. When the task matches a skill's description, read its \`SKILL.md\` with \`cat\` in a Read Block before you start, then follow it. Don't read skills that don't apply.\n\n${entries.join("\n")}`;
}
