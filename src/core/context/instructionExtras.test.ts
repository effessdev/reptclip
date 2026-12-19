// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import { generateAIInstructions, projectStructureNote } from "./aiInstructions";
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
  text.search(new RegExp(`^#{2,3} ${name}$`, "m"));

test("Using skills is added to the built-in instructions only when asked for", () => {
  assert.ok(
    headingIndex(
      generateAIInstructions(undefined, "normal", { skills: true }),
      "Using skills",
    ) >= 0,
  );
  assert.equal(headingIndex(generateAIInstructions(), "Using skills"), -1);
});

test("the structure note is a plain paragraph inside File access restrictions", () => {
  const note = projectStructureNote(true, false);
  const plain = generateAIInstructions();
  const withNote = generateAIInstructions(undefined, "normal", {
    projectStructure: note,
  });
  const headings = (text: string) => text.match(/^#{1,6} /gm)?.length ?? 0;
  assert.equal(headings(withNote), headings(plain));

  const start = headingIndex(withNote, "File access restrictions");
  const at = withNote.indexOf(note);
  const end = headingIndex(withNote, "Don't forget these rules");
  assert.ok(start >= 0 && at > start && at < end);
  assert.ok(!plain.includes("# Project structure"));
});

test("projectStructureNote mentions line counts and collapsing only when they apply", () => {
  assert.match(projectStructureNote(true, false), /raw line count/);
  assert.doesNotMatch(projectStructureNote(false, false), /line count/);
  assert.doesNotMatch(projectStructureNote(true, false), /too many files/);
  assert.match(
    projectStructureNote(true, true),
    /too many files to list individually, so only the files and folders directly in the project root are shown/,
  );
});

test("with the built-in instructions the listing has no description of its own", () => {
  const markdown = buildMarkdown(input());
  const note = projectStructureNote(true, false);
  assert.ok(markdown.includes(note));
  assert.ok(
    markdown.indexOf(note) < markdown.indexOf("# Project structure"),
    "the note belongs to the AI instructions",
  );
  assert.ok(
    markdown.includes("## Un-ignored files in the project\n\n```\na.ts (3)"),
  );
});

test("the listing keeps its own description when the built-in instructions are off or replaced", () => {
  for (const overrides of [
    { includeDiffFormat: false },
    { aiInstructions: "# Mine" },
  ]) {
    const markdown = buildMarkdown(input(overrides));
    assert.match(
      markdown,
      /## Un-ignored files in the project\n\nA list of the relative paths of all files not excluded by/,
    );
    assert.ok(!markdown.includes(projectStructureNote(true, false)));
  }
});

test("skills are explained once, under Using skills, with the built-in instructions", () => {
  const markdown = buildMarkdown(input());
  assert.match(markdown, /^### Using skills$/m);
  assert.match(markdown, /^## Skills\n\nThese are the skills available/m);
  assert.match(markdown, /\*\*release-notes\*\*/);
  assert.equal(markdown.split("with `cat` in a Read Block").length - 1, 1);
});

test("a replaced AI instructions block keeps the explanation in the Skills section", () => {
  const markdown = buildMarkdown(input({ aiInstructions: "# Mine" }));
  assert.doesNotMatch(markdown, /Using skills/);
  assert.match(markdown, /^## Skills\n\nThese are reusable skills/m);
});

test("projects without skills add no Using skills subsection", () => {
  const markdown = buildMarkdown(input({ skills: [] }));
  assert.doesNotMatch(markdown, /Using skills/);
  assert.doesNotMatch(markdown, /## Skills/);
});
