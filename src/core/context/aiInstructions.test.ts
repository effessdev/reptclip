// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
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
  assert.match(instructions, /^# AI instructions/);
  assert.doesNotMatch(instructions, /<!--[\s\S]*?-->/);
});

test("generateAIInstructions replaces the built-in line threshold", () => {
  const instructions = generateAIInstructions(250);
  assert.match(instructions, /larger than about 250 lines/);
  assert.match(instructions, /about 250 lines or fewer/);
  assert.doesNotMatch(instructions, /500 lines/);
});

test("generateAIInstructions floors fractional thresholds", () => {
  assert.match(generateAIInstructions(250.9), /about 250 lines or fewer/);
});

test("generateAIInstructions falls back to 500 for invalid thresholds", () => {
  for (const value of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.match(
      generateAIInstructions(value),
      /about 500 lines or fewer/,
      `threshold ${value} did not fall back to 500`,
    );
  }
});

test("generateAdditionalAIInstructions returns an empty string when not required", () => {
  assert.equal(generateAdditionalAIInstructions(), "");
  assert.equal(generateAdditionalAIInstructions("   "), "");
  assert.equal(generateAdditionalAIInstructions("<!-- hidden -->"), "");
});

test("generateAIInstructions appends non-empty user instructions", () => {
  const instructions = generateAIInstructions(500, "Always use tabs.");
  assert.match(instructions, /## AI instructions from the user/);
  assert.match(instructions, /Always use tabs\./);
});

test("generateAIInstructions adds nothing for comment-only user instructions", () => {
  assert.equal(
    generateAIInstructions(500, "<!-- note -->"),
    generateAIInstructions(500),
  );
});
