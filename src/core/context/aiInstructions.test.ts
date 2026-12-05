// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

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

test("the write rules still show a path above every SEARCH marker", () => {
  assert.match(generateAIInstructions(), /<<<<<<< SEARCH/);
  assert.match(generateAIInstructions(), /=======/);
  assert.match(generateAIInstructions(), />>>>>>> REPLACE/);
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
  assert.ok(
    generateAIInstructions().length > 2000,
    `only ${generateAIInstructions().length} bytes`,
  );
  assert.match(generateAIInstructions(), /^# AI instructions/);
  assert.doesNotMatch(generateAIInstructions(), /<!--[\s\S]*?-->/);
});

test("generateAIInstructions replaces the built-in line threshold", () => {
  const instructions = generateAIInstructions(250);
  assert.match(instructions, /larger than about 250 lines/);
  assert.match(instructions, /about 250 lines or fewer/);
  assert.doesNotMatch(instructions, /500 lines/);
});

test("generateAdditionalAIInstructions returns an empty string when not required", () => {
  assert.equal(generateAdditionalAIInstructions(), "");
  assert.equal(generateAdditionalAIInstructions("   "), "");
  assert.equal(generateAdditionalAIInstructions("<!-- hidden -->"), "");
});

test("generateAIInstructions appends non-empty user instructions", () => {
  const instructions = generateAIInstructions(500, "Always use tabs.");
  assert.match(instructions, /# AI instructions \(by user\)/);
  assert.match(instructions, /Always use tabs\./);
});
