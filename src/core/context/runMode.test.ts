// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import { generateAIInstructions } from "./aiInstructions";
import { buildMarkdown } from "./markdownBuilder";
import {
  DEFAULT_RUN_MODE,
  parseRunMode,
  pickFileListTokenLimit,
  type RunMode,
} from "./runMode";

const MODES: RunMode[] = ["strict", "normal", "lazy"];

test("parseRunMode accepts each known mode", () => {
  for (const mode of MODES) {
    assert.equal(parseRunMode(mode), mode);
  }
});

test("parseRunMode falls back to normal for anything else", () => {
  for (const value of [undefined, null, "", "LAZY", "fast", 1, {}]) {
    assert.equal(parseRunMode(value), DEFAULT_RUN_MODE);
  }
  assert.equal(DEFAULT_RUN_MODE, "normal");
});

test("pickFileListTokenLimit uses the lazy limit only in lazy mode", () => {
  assert.equal(pickFileListTokenLimit("strict", 1000, 5000), 1000);
  assert.equal(pickFileListTokenLimit("normal", 1000, 5000), 1000);
  assert.equal(pickFileListTokenLimit("lazy", 1000, 5000), 5000);
});

test("each mode gets its own workflow and the default is normal", () => {
  const [strict, normal, lazy] = MODES.map((mode) =>
    generateAIInstructions(undefined, mode),
  );
  assert.notEqual(strict, normal);
  assert.notEqual(lazy, normal);
  assert.notEqual(strict, lazy);
  assert.equal(generateAIInstructions(), normal);
});

test("each mode fills in its own numbers in the Workflow steps", () => {
  const expected: Record<RunMode, [string, string]> = {
    strict: ["about 200 lines or more", "up to 50 lines fully"],
    normal: ["about 500 lines or more", "up to 250 lines fully"],
    lazy: ["about 1000 lines or more", "up to 1000 lines fully"],
  };
  for (const mode of MODES) {
    const instructions = generateAIInstructions(undefined, mode);
    for (const text of expected[mode]) {
      assert.ok(instructions.includes(text), `${mode}: missing "${text}"`);
    }
  }
});

test("every mode keeps the Workflow heading and the sections around it", () => {
  for (const mode of MODES) {
    const instructions = generateAIInstructions(undefined, mode);
    assert.match(instructions, /^#{3,4} Workflow$/m, mode);
    assert.match(instructions, /^#{3,4} After creating either block$/m, mode);
    assert.match(instructions, /^#{3,4} File access restrictions$/m, mode);
  }
});

test("no mode leaves a placeholder behind and skills are always explained", () => {
  for (const mode of MODES) {
    const instructions = generateAIInstructions(undefined, mode);
    assert.doesNotMatch(instructions, /\{\{[A-Z_]+\}\}/, mode);
    assert.match(instructions, /^#### Using skills$/m, mode);
  }
});

function markdownFor(runMode?: RunMode, aiInstructions?: string): string {
  return buildMarkdown({
    allFiles: [],
    attachedFiles: [],
    fileContents: {},
    includeStructure: false,
    includeDiffFormat: true,
    includeFiles: false,
    includePromptTail: false,
    aiInstructions,
    runMode,
  } as Parameters<typeof buildMarkdown>[0]);
}

test("buildMarkdown passes the mode on to the built-in instructions", () => {
  assert.notEqual(markdownFor("lazy"), markdownFor("strict"));
  assert.equal(markdownFor(), markdownFor("normal"));
});

test("an AI instructions override has no built-in workflow, so the mode changes nothing", () => {
  assert.equal(markdownFor("lazy", "# Mine"), markdownFor("strict", "# Mine"));
});
