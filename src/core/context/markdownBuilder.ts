// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import { fenceFor, fencedSection } from "./fence";
import {
  generateAdditionalAIInstructions,
  generateAIInstructions,
} from "./aiInstructions";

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
  /** Maximum line count described by the built-in AI instructions. */
  aiInstructionsLineThreshold?: number;
  /** Appends custom Markdown below the built-in or overridden AI instructions. */
  additionalAiInstructions?: string;
}

// Instruction block placed before the project structure when the
// "AI instructions" checkbox is on. It lives in a plain TypeScript module
// (`./aiInstructions`) rather than a Markdown file, so it needs no bundler
// text loader and can be imported and tested directly.
function removeHtmlComments(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, "").trim();
}

/**
 * Produces the same overall shape as the original CLI's output:
 *   # AI instructions     (optional, Search/Replace instructions)
 *   # Project structure   (optional, full non-ignored tree)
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
    const aiInstructions = override
      ? `${override}${additionalSection}`
      : generateAIInstructions(
          input.aiInstructionsLineThreshold,
          input.additionalAiInstructions,
        );
    parts.push(removeHtmlComments(aiInstructions));
  }

  const projectInstructions = input.projectInstructions?.trim();
  if (input.includeDiffFormat && projectInstructions) {
    parts.push(
      `# Project-specific instructions\n\n${removeHtmlComments(projectInstructions)}`,
    );
  }

  if (input.includeStructure) {
    const lines = input.lineCounts
      ? input.allFiles.map((file) => {
          const count = input.lineCounts![file];
          return count === undefined ? file : `${file} (${count})`;
        })
      : input.allFiles;
    const heading = input.lineCounts
      ? "# Project structure\n\nThe number in parentheses after a file is its raw line count (including blank lines). Binary or unreadable files are listed without a line count. Files excluded by `.gitignore` or `.reptclipignore` are not shown here. The `.reptclipignore` file follows the same syntax and rules as `.gitignore`, but its exclusions apply only to ReptClip, applied on top of what `.gitignore` already excludes."
      : "# Project structure";
    const listing = lines.join("\n");
    const fence = fenceFor(listing);
    parts.push(`${heading}\n\n${fence}\n${listing}\n${fence}`);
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
