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

  const normalized = normalizeMarkdownHeadingLevel(cleaned, 4);

  return `\n\n### AI instructions from the user\n\nThese are manually added by the user and can override AI instructions from ReptClip.\n\n${normalized}`;
}

export function generateAIInstructions(
  additionalInstructions?: string,
  runMode: RunMode = DEFAULT_RUN_MODE,
): string {
  const body = stripHtmlComments(template)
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

  const normalizedBody = normalizeMarkdownHeadingLevel(body, 3);
  return `## AI instructions\n\n${normalizedBody}${generateAdditionalAIInstructions(additionalInstructions)}`;
}
