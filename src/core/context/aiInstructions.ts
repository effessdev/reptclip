// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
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

  return `\n\n## AI instructions from the user\n\n${normalized}`;
}

export function generateAIInstructions(
  lineThreshold: number = 500,
  additionalInstructions?: string,
): string {
  const threshold =
    Number.isFinite(lineThreshold) && lineThreshold >= 1
      ? Math.floor(lineThreshold)
      : 500;

  const body = stripHtmlComments(template)
    .replace(/^# AI instructions\s*\n+/m, "")
    .replaceAll("{{LINE_THRESHOLD}}", String(threshold))
    .replace(/^<+ SEARCH$/gm, "<<<<<<< SEARCH")
    .replace(/^={3,}$/gm, "=======")
    .replace(/^>+ REPLACE$/gm, ">>>>>>> REPLACE");

  const normalizedBody = normalizeMarkdownHeadingLevel(body, 3);
  return `# AI instructions\n\n## AI instructions from ReptClip\n\n${normalizedBody}${generateAdditionalAIInstructions(additionalInstructions)}`;
}
