// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import { generateAIInstructions } from "./aiInstructions";
import { buildMarkdown, type BuildMarkdownInput } from "./markdownBuilder";

const skill = {
  name: "release-notes",
  description: "Use when writing release notes.",
  path: ".agent/skills/release-notes/SKILL.md",
};

function input(
  overrides: Partial<BuildMarkdownInput> = {},
): BuildMarkdownInput {
  return {
    allFiles: ["a.ts"],
    attachedFiles: [],
    fileContents: {},
    includeStructure: true,
    includeDiffFormat: true,
    includeFiles: false,
    includePromptTail: false,
    rootDirName: "proj",
    lineCounts: { "a.ts": 3 },
    skills: [skill],
    ...overrides,
  };
}

const headingIndex = (text: string, name: string) =>
  text.search(new RegExp(`^#{2,4} ${name}$`, "m"));

test("skills and structure guidance are always present in built-in instructions", () => {
  const instructions = generateAIInstructions();
  assert.ok(headingIndex(instructions, "Using skills") >= 0);
  assert.ok(
    headingIndex(instructions, "Understanding Project Structure Listings") >= 0,
  );
  // The listing is explained in prose: line counts and the collapsed form.
  assert.match(instructions, /line count/i);
  assert.match(instructions, /collapsed/i);
});

test("built-in instructions carry the structure listing and the listing keeps its shape", () => {
  const markdown = buildMarkdown(input());
  // The dynamic description is omitted when the built-in instructions explain it.
  assert.ok(
    markdown.indexOf("#### Using skills") <
      markdown.indexOf("## Project structure"),
    "the static guidance belongs to the AI instructions",
  );
  assert.ok(
    markdown.includes("### Un-ignored files in the project\n\n```\na.ts (3)"),
  );
});

test("the listing keeps its own description when the built-in instructions are off or replaced", () => {
  for (const overrides of [
    { includeDiffFormat: false },
    { aiInstructions: "# Mine" },
  ]) {
    const markdown = buildMarkdown(input(overrides));
    // With no static explanation, the listing must describe itself: line
    // counts and the collapsed form are mentioned in its own note.
    const afterHeading = markdown.slice(
      markdown.indexOf("### Un-ignored files in the project"),
    );
    assert.match(afterHeading, /relative paths of all files not excluded by/);
    assert.match(afterHeading, /raw line count/i);
  }
});

test("skills are explained once, under Using skills, with the built-in instructions", () => {
  const markdown = buildMarkdown(input());
  assert.match(markdown, /^#### Using skills$/m);
  assert.match(markdown, /^### Skills\n\nThese are the skills available/m);
  assert.match(markdown, /\*\*release-notes\*\*/);
  assert.equal(markdown.split("with `cat` in a Read Block").length - 1, 1);
});

test("a replaced AI instructions block keeps the explanation in the Skills section", () => {
  const markdown = buildMarkdown(input({ aiInstructions: "# Mine" }));
  assert.doesNotMatch(markdown, /Using skills/);
  assert.match(markdown, /^### Skills\n\nThese are reusable skills/m);
});

test("built-in instructions explain skills even when no skills are found", () => {
  const markdown = buildMarkdown(input({ skills: [] }));
  assert.match(markdown, /^#### Using skills$/m);
  assert.match(markdown, /^### Skills\n\nNo skills found\.$/m);
});

test("built-in instructions identify the project structure as turned off when disabled", () => {
  const markdown = buildMarkdown(input({ includeStructure: false }));
  assert.match(markdown, /^## Project structure$/m);
  assert.match(markdown, /Turned off by the user\./);
});
