// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import {
  generateAIInstructions,
  generateAdditionalAIInstructions,
} from "./aiInstructions";

test("the instructions still define both block types", () => {
  assert.match(generateAIInstructions(), /block-type: read/);
  assert.match(generateAIInstructions(), /block-type: write/);
});

test("the write examples use the real markers on their own lines", () => {
  const instructions = generateAIInstructions();
  const searches = instructions.match(/^<<<<<<< SEARCH$/gm) ?? [];
  const separators = instructions.match(/^=======$/gm) ?? [];
  const replaces = instructions.match(/^>>>>>>> REPLACE$/gm) ?? [];

  assert.ok(searches.length > 0, "no SEARCH markers found");
  assert.equal(separators.length, searches.length);
  assert.equal(replaces.length, searches.length);
});

test("no placeholder markers from the .md file are left in the output", () => {
  const instructions = generateAIInstructions();
  assert.doesNotMatch(instructions, /^<{1,6} SEARCH/m);
  assert.doesNotMatch(instructions, /^>{1,6} REPLACE/m);
  assert.doesNotMatch(instructions, /^={1,6}$/m);
  assert.doesNotMatch(instructions, /\{\{[A-Z_]+\}\}/);
});

test("inline mentions of the markers in the rules are kept as written", () => {
  const instructions = generateAIInstructions();
  assert.match(instructions, /`<<<<<<< SEARCH`/);
  assert.match(instructions, /`>>>>>>> REPLACE`/);
});

test("the instructions document every read command", () => {
  for (const command of ["cat", "outline", "grep", "read-lines"]) {
    assert.match(
      generateAIInstructions(),
      new RegExp(`\`${command} `),
      `${command} is not documented`,
    );
  }
});

test("the section is substantial, starts with its heading, has no HTML comments", () => {
  const instructions = generateAIInstructions();
  assert.ok(instructions.length > 2000, `only ${instructions.length} bytes`);
  assert.match(instructions, /^## AI instructions/);
  assert.doesNotMatch(instructions, /<!--[\s\S]*?-->/);
});

test("generateAdditionalAIInstructions returns an empty string when not required", () => {
  assert.equal(generateAdditionalAIInstructions(), "");
  assert.equal(generateAdditionalAIInstructions("   "), "");
  assert.equal(generateAdditionalAIInstructions("<!-- hidden -->"), "");
});

test("generateAIInstructions appends non-empty user instructions", () => {
  const instructions = generateAIInstructions("Always use tabs.");
  assert.match(instructions, /## AI instructions from the user/);
  assert.match(instructions, /Always use tabs\./);
});

test("the built-in instructions always explain skills and project structure", () => {
  const instructions = generateAIInstructions();
  assert.match(instructions, /^#### Using skills$/m);
  assert.match(
    instructions,
    /The `## Project structure` section lists relative paths/,
  );
  assert.match(instructions, /When line counts are included/);
  assert.match(
    instructions,
    /listing may show every included file, or it may be collapsed/,
  );
});

test("generateAIInstructions adds nothing for comment-only user instructions", () => {
  assert.equal(
    generateAIInstructions("<!-- note -->"),
    generateAIInstructions(),
  );
});
