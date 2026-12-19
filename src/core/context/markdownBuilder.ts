// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { fenceFor, fencedSection } from "./fence";
import {
  generateAdditionalAIInstructions,
  generateAIInstructions,
  projectStructureNote,
} from "./aiInstructions";
import type { RunMode } from "./runMode";
import { normalizeMarkdownHeadingLevel } from "../util/markdown";
import { formatSkillsSection } from "./skills";
import type { SkillInfo } from "./skills";
import { estimateTokens } from "../tokens/tokenEstimator";

export interface BuildMarkdownInput {
  allFiles: string[];
  attachedFiles: string[];
  fileContents: Record<string, string>;
  includeStructure: boolean;
  includeDiffFormat: boolean;
  includeFiles: boolean;
  includePromptTail: boolean;
  /** Replaces the built-in AI instructions block when non-empty. */
  aiInstructions?: string;
  /** Project-root REPTCLIP.md content, already normalized for heading levels. */
  projectInstructions?: string;
  /**
   * Per-file raw line counts to append next to each path in the "Project
   * structure" listing, e.g. `main.py (120)`. A path missing from the map
   * (or mapped to `undefined`) renders with no count, for binary/oversized
   * files. Leave the whole field `undefined` to turn the feature off
   * entirely — the explanatory sentence below the heading is then omitted
   * too.
   */
  lineCounts?: Record<string, number | undefined>;
  /** Name of the project's root folder, shown above the file listing. */
  rootDirName?: string;
  /** Skills from `.agent/skills`; listed under AI instructions when non-empty. */
  skills?: SkillInfo[];
  /** Appends custom Markdown below the built-in or overridden AI instructions. */
  additionalAiInstructions?: string;
  /**
   * When the full "Un-ignored files" listing would estimate to more tokens
   * than this, it collapses to just the entries directly in the project
   * root: files keep their line count, and every path under a root-level
   * folder is rolled into a single `<name>/ (<count>)` line, where `<count>`
   * is how many files live anywhere under that folder. Leave `undefined` to
   * never collapse.
   */
  fileListTokenLimit?: number;
  /** Selects the Workflow steps in the built-in AI instructions. Defaults to normal. */
  runMode?: RunMode;
}

// Instruction block placed before the project info when the
// "AI instructions" checkbox is on. It lives in a plain TypeScript module
// (`./aiInstructions`) rather than a Markdown file, so it needs no bundler
// text loader and can be imported and tested directly.
function removeHtmlComments(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, "").trim();
}

/**
 * The lines of the "Un-ignored files" listing, collapsed to root-level
 * entries when the full listing exceeds `fileListTokenLimit`. Computed before
 * the AI instructions, which explain the listing.
 */
function layoutListing(input: BuildMarkdownInput): {
  lines: string[];
  isCollapsed: boolean;
} {
  const counts = input.lineCounts;
  const fullLines = counts
    ? input.allFiles.map((file) => {
        const count = counts[file];
        return count === undefined ? file : `${file} (${count})`;
      })
    : input.allFiles;
  const isCollapsed =
    input.fileListTokenLimit !== undefined &&
    estimateTokens(fullLines.join("\n")) > input.fileListTokenLimit;
  return {
    lines: isCollapsed
      ? collapseToRootLevel(input.allFiles, counts)
      : fullLines,
    isCollapsed,
  };
}

/**
 * Collapses the full "Un-ignored files" listing down to just the entries
 * directly in the project root, for when the full listing is too large to
 * show. A path with no "/" keeps its own line; every other path is rolled up
 * into its first path segment, shown once as a `<name>/` entry. Root entries
 * appear in the order their name is first seen while scanning `allFiles`.
 */
function collapseToRootLevel(
  allFiles: string[],
  lineCounts?: Record<string, number | undefined>,
): string[] {
  const order: string[] = [];
  const folderCounts = new Map<string, number>();
  const seenRootFiles = new Set<string>();

  for (const file of allFiles) {
    const slash = file.indexOf("/");
    if (slash === -1) {
      if (!seenRootFiles.has(file)) {
        seenRootFiles.add(file);
        order.push(file);
      }
      continue;
    }
    const folder = file.slice(0, slash);
    if (!folderCounts.has(folder)) {
      order.push(`${folder}/`);
    }
    folderCounts.set(folder, (folderCounts.get(folder) ?? 0) + 1);
  }

  return order.map((entry) => {
    if (entry.endsWith("/")) {
      return `${entry} (${folderCounts.get(entry.slice(0, -1))})`;
    }
    const count = lineCounts?.[entry];
    return count === undefined ? entry : `${entry} (${count})`;
  });
}

/**
 * Produces the same overall shape as the original CLI's output:
 *   # AI instructions     (optional, Search/Replace instructions)
 *   # Project structure   (optional, root name and full non-ignored tree)
 *   # Attached files               (optional, one section containing attached files)
 *     ## <path>           (one subsection per attached file)
 *   # Prompt              (optional tail)
 */
export function buildMarkdown(input: BuildMarkdownInput): string {
  const parts: string[] = [];
  const override = input.aiInstructions?.trim();
  const structure = input.includeStructure ? layoutListing(input) : undefined;
  // The built-in AI instructions explain the file listing and how to use
  // skills. When they are off, or replaced by `reptclip.aiInstructions`, the
  // listing and the Skills section carry their own descriptions instead.
  const explainedInInstructions = input.includeDiffFormat && !override;

  if (input.includeDiffFormat) {
    const additionalSection = generateAdditionalAIInstructions(
      input.additionalAiInstructions,
    );

    if (override) {
      const overrideBody = normalizeMarkdownHeadingLevel(
        removeHtmlComments(override),
        3,
      );
      const aiParts = [
        `# AI instructions\n\n## AI instructions from ReptClip\n\n${overrideBody}${additionalSection}`,
      ];
      const projectInstructions = input.projectInstructions?.trim();
      if (projectInstructions) {
        const normalized = normalizeMarkdownHeadingLevel(
          removeHtmlComments(projectInstructions),
          3,
        );
        aiParts.push(
          `## Project specific instructions from user\n\nThese are instructions specific to this project only, specified by the user. The content comes from REPTCLIP.md, with headings lowered to preserve the hierarchy.\n\n${normalized}`,
        );
      }
      const skillsSection = formatSkillsSection(input.skills ?? []);
      if (skillsSection) {
        aiParts.push(skillsSection);
      }
      parts.push(aiParts.join("\n\n"));
    } else {
      const aiMarkdown = removeHtmlComments(
        generateAIInstructions(input.additionalAiInstructions, input.runMode, {
          skills: (input.skills?.length ?? 0) > 0,
          projectStructure: structure
            ? projectStructureNote(!!input.lineCounts, structure.isCollapsed)
            : undefined,
        }),
      );
      const aiParts = [aiMarkdown];
      const projectInstructions = input.projectInstructions?.trim();
      if (projectInstructions) {
        const normalized = normalizeMarkdownHeadingLevel(
          removeHtmlComments(projectInstructions),
          3,
        );
        aiParts.push(
          `## Project specific instructions from user\n\nThese are instructions specific to this project only, specified by the user. The content comes from REPTCLIP.md, with headings lowered to preserve the hierarchy.\n\n${normalized}`,
        );
      }
      const skillsSection = formatSkillsSection(input.skills ?? [], false);
      if (skillsSection) {
        aiParts.push(skillsSection);
      }
      parts.push(aiParts.join("\n\n"));
    }
  }

  if (input.includeStructure) {
    const projectParts: string[] = [];

    if (input.rootDirName) {
      projectParts.push(
        `## Project root directory name\n\n${input.rootDirName}`,
      );
    }

    const { lines, isCollapsed } = structure ?? layoutListing(input);
    const listing = lines.join("\n");
    const fence = fenceFor(listing);
    const baseDescription = input.lineCounts
      ? "A list of the relative paths of all files not excluded by `.gitignore` or `.reptclipignore` are shown in this section. The `.reptclipignore` file follows the same syntax and rules as `.gitignore`, but its exclusions apply only to ReptClip VS Code extension, applied on top of what `.gitignore` already excludes. The number in parentheses after a file is its raw line count (including blank lines). Binary or unreadable files are listed without a line count. Ignored files are completely hidden from you."
      : "A list of the relative paths of all files not excluded by `.gitignore` or `.reptclipignore`.";
    const unignoredDescription = isCollapsed
      ? `${baseDescription} The project has too many files to list individually, so only the files and folders directly in the project root are shown. Folders end in \`/\`, with the number of files inside shown in parentheses instead of a line count.`
      : baseDescription;
    const description = explainedInInstructions
      ? ""
      : `${unignoredDescription}\n\n`;
    projectParts.push(
      `## Un-ignored files in the project\n\n${description}${fence}\n${listing}\n${fence}`,
    );

    parts.push(`# Project structure\n\n${projectParts.join("\n\n")}`);
  }

  if (input.includeFiles) {
    const fileSections = input.attachedFiles.map((file) =>
      fencedSection(file, input.fileContents[file] ?? "", false),
    );
    const filesBody =
      fileSections.length > 0
        ? fileSections.join("\n\n")
        : "No files attached.";
    parts.push(`# Attached files\n\n${filesBody}`);
  }

  if (input.includePromptTail) {
    parts.push("# Prompt");
  }

  const body = parts.join("\n\n").trimEnd();
  return input.includePromptTail ? body + "\n\n" : body + "\n";
}
