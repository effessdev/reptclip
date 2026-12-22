// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSkillTemplate,
  validateSkillName,
} from "../core/context/skillTemplate";

test("skill names reject unsafe paths", () => {
  assert.equal(validateSkillName(""), "Enter a skill name.");
  assert.equal(validateSkillName("."), "The skill name cannot be . or ..");
  assert.equal(validateSkillName(".."), "The skill name cannot be . or ..");
  assert.equal(
    validateSkillName("release/notes"),
    "The skill name cannot contain /, \\, or reserved filename characters.",
  );
  assert.equal(validateSkillName("release notes"), undefined);
});

test("the generated skill template contains placeholder frontmatter and instructions", () => {
  const template = buildSkillTemplate("release-notes");
  assert.match(template, /^---\nname: release-notes\n/);
  assert.match(template, /description: Describe when this skill applies\./);
  assert.match(template, /^# release-notes\n/m);
  assert.match(template, /Add instructions for this skill\./);
});
