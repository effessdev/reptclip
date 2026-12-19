// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Returns the built-in "AI instructions" section of the generated context:
 * the contract the model is asked to follow for Read Blocks and Write Blocks.
 *
 * The text lives in `ai-instructions.md` (loaded by esbuild's text loader).
 * There, Write Block markers are written as `< SEARCH`, `===` and `> REPLACE`
 * so VS Code doesn't show them as merge conflicts; they are expanded to the
 * real markers here.
 */
import template from "./ai-instructions.md";
import { normalizeMarkdownHeadingLevel } from "../util/markdown";
import { DEFAULT_RUN_MODE, WORKFLOW_VALUES, type RunMode } from "./runMode";

// Removes HTML comments and trims whitespace from both ends
function stripHtmlComments(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, "").trim();
}

// Returns the optional user-added AI instructions section, or an empty string.
export function generateAdditionalAIInstructions(
  additionalInstructions?: string,
): string {
  const cleaned = stripHtmlComments(additionalInstructions ?? "");
  if (!cleaned) {
    return "";
  }

  const normalized = normalizeMarkdownHeadingLevel(cleaned, 3);

  return `\n\n## AI instructions from the user\n\nThese are manually added by the user and can override AI instructions from ReptClip.\n\n${normalized}`;
}

/** Optional pieces of the built-in instructions that depend on the project. */
export interface InstructionExtras {
  /** The project has skills: adds the "Using skills" subsection. */
  skills?: boolean;
  /** Explains the Project structure listing; see `projectStructureNote`. */
  projectStructure?: string;
}

const USING_SKILLS = `## Using skills

Skills are reusable instructions the user keeps in \`.agent/skills\`. The \`## Skills\` section lists each one with its name, when it applies, and the path of its \`SKILL.md\`, but not its contents. When the task matches a skill's description, read its \`SKILL.md\` with \`cat\` in a Read Block before you start, then follow it. Don't read skills that don't apply.`;

/**
 * Explains the "Project structure" listing. It goes into the built-in AI
 * instructions; without them the listing carries its own description.
 */
export function projectStructureNote(
  hasLineCounts: boolean,
  collapsed: boolean,
): string {
  const base = hasLineCounts
    ? "The `# Project structure` section lists the relative paths of all files not excluded by `.gitignore` or `.reptclipignore`. The `.reptclipignore` file follows the same syntax and rules as `.gitignore`, but its exclusions apply only to ReptClip VS Code extension, applied on top of what `.gitignore` already excludes. The number in parentheses after a file is its raw line count (including blank lines). Binary or unreadable files are listed without a line count. Ignored files are completely hidden from you."
    : "The `# Project structure` section lists the relative paths of all files not excluded by `.gitignore` or `.reptclipignore`.";
  return collapsed
    ? `${base} The project has too many files to list individually, so only the files and folders directly in the project root are shown. Folders end in \`/\`, with the number of files inside shown in parentheses instead of a line count.`
    : base;
}

export function generateAIInstructions(
  additionalInstructions?: string,
  runMode: RunMode = DEFAULT_RUN_MODE,
  extras: InstructionExtras = {},
): string {
  const body = stripHtmlComments(template)
    // Project-dependent pieces: each is dropped, with its blank line, when
    // it does not apply.
    .replace(/\n\n\{\{USING_SKILLS\}\}/, () =>
      extras.skills ? `\n\n${USING_SKILLS}` : "",
    )
    .replace(/\n\n\{\{PROJECT_STRUCTURE\}\}/, () =>
      extras.projectStructure ? `\n\n${extras.projectStructure}` : "",
    )
    // The "Workflow" steps are shared by every mode; placeholders such as
    // `{{CAT_LINES}}` are filled from the selected context detail mode.
    .replace(
      /\{\{([A-Z_]+)\}\}/g,
      (placeholder, key: string) =>
        WORKFLOW_VALUES[runMode][key] ?? placeholder,
    )
    .replace(/^<+ SEARCH$/gm, "<<<<<<< SEARCH")
    .replace(/^={3,}$/gm, "=======")
    .replace(/^>+ REPLACE$/gm, ">>>>>>> REPLACE");

  const normalizedBody = normalizeMarkdownHeadingLevel(body, 2);
  return `# AI instructions\n\n${normalizedBody}${generateAdditionalAIInstructions(additionalInstructions)}`;
}
