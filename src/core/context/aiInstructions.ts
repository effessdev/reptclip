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
import tipsLazy from "./tips-lazy.md";
import tipsNormal from "./tips-normal.md";
import tipsStrict from "./tips-strict.md";
import { normalizeMarkdownHeadingLevel } from "../util/markdown";
import { DEFAULT_RUN_MODE, type RunMode } from "./runMode";

// The "Tips" section depends on the selected context detail mode; the rest of
// the instructions is shared. `ai-instructions.md` marks the spot with
// `{{TIPS}}`.
const TIPS: Record<RunMode, string> = {
  strict: tipsStrict,
  normal: tipsNormal,
  lazy: tipsLazy,
};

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

export function generateAIInstructions(
  additionalInstructions?: string,
  runMode: RunMode = DEFAULT_RUN_MODE,
): string {
  const body = stripHtmlComments(template)
    .replace("{{TIPS}}", () => stripHtmlComments(TIPS[runMode]))
    .replace(/^<+ SEARCH$/gm, "<<<<<<< SEARCH")
    .replace(/^={3,}$/gm, "=======")
    .replace(/^>+ REPLACE$/gm, ">>>>>>> REPLACE");

  const normalizedBody = normalizeMarkdownHeadingLevel(body, 2);
  return `# AI instructions\n\n${normalizedBody}${generateAdditionalAIInstructions(additionalInstructions)}`;
}
