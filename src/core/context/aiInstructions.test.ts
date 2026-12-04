// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { AI_INSTRUCTIONS, generateAIInstructions } from "./aiInstructions";

/**
 * The "AI instructions" section is the product's contract with the model.
 * Nothing else pins it: `markdownBuilder` happily renders whatever string it
 * is handed, so a lost heading or a mangled Write Block rule would ship
 * silently. These checks hold the parts the read/apply pipelines depend on.
 */

test("generateAIInstructions returns the exported constant", () => {
  assert.equal(generateAIInstructions(), AI_INSTRUCTIONS);
});

test("the instructions still define both block types", () => {
  assert.match(AI_INSTRUCTIONS, /block-type: read/);
  assert.match(AI_INSTRUCTIONS, /block-type: write/);
});

test("the write rules still show a path above every SEARCH marker", () => {
  assert.match(AI_INSTRUCTIONS, /<<<<<<< SEARCH/);
  assert.match(AI_INSTRUCTIONS, /=======/);
  assert.match(AI_INSTRUCTIONS, />>>>>>> REPLACE/);
});

test("the instructions document every read command", () => {
  for (const command of ["cat", "outline", "grep", "read-lines"]) {
    assert.match(
      AI_INSTRUCTIONS,
      new RegExp(`\`${command} `),
      `${command} is not documented`,
    );
  }
});

test("the section is substantial, starts with its heading, has no HTML comments", () => {
  assert.ok(
    AI_INSTRUCTIONS.length > 2000,
    `only ${AI_INSTRUCTIONS.length} bytes`,
  );
  assert.match(AI_INSTRUCTIONS, /^# AI instructions/);
  assert.doesNotMatch(AI_INSTRUCTIONS, /<!--[\s\S]*?-->/);
});
