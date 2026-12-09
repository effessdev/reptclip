// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { fenceFor, fencedSection } from "./fence";
import {
  generateAdditionalAIInstructions,
  generateAIInstructions,
} from "./aiInstructions";
import { normalizeMarkdownHeadingLevel } from "../util/markdown";
import { formatSkillsSection } from "./skills";
import type { SkillInfo } from "./skills";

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
  /** Skills from `.agent/skills`; listed under Project information when non-empty. */
  skills?: SkillInfo[];
  /** Appends custom Markdown below the built-in or overridden AI instructions. */
  additionalAiInstructions?: string;
}

// Instruction block placed before the project info when the
// "AI instructions" checkbox is on. It lives in a plain TypeScript module
// (`./aiInstructions`) rather than a Markdown file, so it needs no bundler
// text loader and can be imported and tested directly.
function removeHtmlComments(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, "").trim();
}

/**
 * Produces the same overall shape as the original CLI's output:
 *   # AI instructions     (optional, Search/Replace instructions)
 *   # Project info   (optional, full non-ignored tree)
 *   # Attached files               (optional, one section containing attached files)
 *     ## <path>           (one subsection per attached file)
 *   # Prompt              (optional tail)
 */
export function buildMarkdown(input: BuildMarkdownInput): string {
  const parts: string[] = [];

  if (input.includeDiffFormat) {
    const override = input.aiInstructions?.trim();
    const additionalSection = generateAdditionalAIInstructions(
      input.additionalAiInstructions,
    );

    if (override) {
      const overrideBody = normalizeMarkdownHeadingLevel(
        removeHtmlComments(override),
        3,
      );
      parts.push(
        `# AI instructions\n\n## AI instructions from ReptClip\n\n${overrideBody}${additionalSection}`,
      );
    } else {
      parts.push(
        removeHtmlComments(
          generateAIInstructions(input.additionalAiInstructions),
        ),
      );
    }
  }

  if (input.includeStructure) {
    const projectParts: string[] = [];

    if (input.rootDirName) {
      projectParts.push(
        `## Project root directory name\n\n${input.rootDirName}`,
      );
    }

    const lines = input.lineCounts
      ? input.allFiles.map((file) => {
          const count = input.lineCounts![file];
          return count === undefined ? file : `${file} (${count})`;
        })
      : input.allFiles;
    const listing = lines.join("\n");
    const fence = fenceFor(listing);
    const unignoredDescription = input.lineCounts
      ? "A list of the relative paths of all files not excluded by `.gitignore` or `.reptclipignore` are shown in this section. The `.reptclipignore` file follows the same syntax and rules as `.gitignore`, but its exclusions apply only to ReptClip VS Code extension, applied on top of what `.gitignore` already excludes. The number in parentheses after a file is its raw line count (including blank lines). Binary or unreadable files are listed without a line count. Ignored files are completely hidden from you."
      : "A list of the relative paths of all files not excluded by `.gitignore` or `.reptclipignore`.";
    projectParts.push(
      `## Un-ignored files in the project\n\n${unignoredDescription}\n\n${fence}\n${listing}\n${fence}`,
    );

    const projectInstructions = input.projectInstructions?.trim();
    if (projectInstructions) {
      const normalized = normalizeMarkdownHeadingLevel(
        removeHtmlComments(projectInstructions),
        3,
      );
      projectParts.push(
        `## Project specific instructions from user\n\nThese are instructions specific to this project only, specified by the user. The content comes from REPTCLIP.md, with headings lowered to preserve the hierarchy.\n\n${normalized}`,
      );
    }

    const skillsSection = formatSkillsSection(input.skills ?? []);
    if (skillsSection) {
      projectParts.push(skillsSection);
    }

    parts.push(`# Project information\n\n${projectParts.join("\n\n")}`);
  }

  if (input.includeFiles) {
    const fileSections = input.attachedFiles.map((file) =>
      fencedSection(file, input.fileContents[file] ?? "", false),
    );
    parts.push(
      `# Attached files${
        fileSections.length > 0
          ? `\n\n${fileSections.join("\n\n")}`
          : "\n\nNo files attached."
      }`,
    );
  }

  if (input.includePromptTail) {
    parts.push("# Prompt");
  }

  const body = parts.join("\n\n").trimEnd();
  return input.includePromptTail ? body + "\n\n" : body + "\n";
}
