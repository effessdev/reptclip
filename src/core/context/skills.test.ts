// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import "../../testing/registerMd";
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  findSkillPaths,
  formatSkillsSection,
  loadSkills,
  parseSkill,
} from "./skills";
import { buildMarkdown } from "./markdownBuilder";

const DEMO_PATH = ".agent/skills/demo/SKILL.md";

test("findSkillPaths keeps only .agent/skills/<name>/SKILL.md", () => {
  const found = findSkillPaths([
    "README.md",
    ".agent/skills/demo/SKILL.md",
    ".agent/skills/demo/notes.md",
    ".agent/skills/demo/nested/SKILL.md",
    ".agent/skills/SKILL.md",
    "src/.agent/skills/demo/SKILL.md",
    ".agent/skills/other/SKILL.md",
  ]);
  assert.deepEqual(found, [
    ".agent/skills/demo/SKILL.md",
    ".agent/skills/other/SKILL.md",
  ]);
});

test("parseSkill reads name and description from frontmatter", () => {
  const skill = parseSkill(
    DEMO_PATH,
    "---\nname: release-notes\ndescription: Use when writing a changelog entry.\n---\n\n# Body\n",
  );
  assert.deepEqual(skill, {
    name: "release-notes",
    description: "Use when writing a changelog entry.",
    path: DEMO_PATH,
  });
});

test("parseSkill unquotes values and joins folded block scalars", () => {
  const quoted = parseSkill(
    DEMO_PATH,
    "---\nname: \"demo\"\ndescription: 'Quoted text'\n---\n",
  );
  assert.equal(quoted.name, "demo");
  assert.equal(quoted.description, "Quoted text");

  const folded = parseSkill(
    DEMO_PATH,
    "---\nname: demo\ndescription: >\n  First line\n  second line\n---\n",
  );
  assert.equal(folded.description, "First line second line");
});

test("parseSkill falls back to the folder name and first prose line", () => {
  const skill = parseSkill(DEMO_PATH, "# Title\n\nJust some text.\n");
  assert.equal(skill.name, "demo");
  assert.equal(skill.description, "Just some text.");
});

test("parseSkill tolerates CRLF, a BOM and an unclosed frontmatter block", () => {
  const crlf = parseSkill(
    DEMO_PATH,
    "\uFEFF---\r\nname: crlf\r\ndescription: Works.\r\n---\r\n",
  );
  assert.equal(crlf.name, "crlf");
  assert.equal(crlf.description, "Works.");

  const unclosed = parseSkill(DEMO_PATH, "---\nname: broken\n");
  assert.equal(unclosed.name, "demo");
});

test("parseSkill collapses whitespace and truncates long descriptions", () => {
  const skill = parseSkill(
    DEMO_PATH,
    `---\nname: demo\ndescription: ${"word ".repeat(200)}\n---\n`,
  );
  assert.ok(skill.description.length <= 400);
  assert.ok(skill.description.endsWith("…"));
  assert.doesNotMatch(skill.description, /\s{2,}/);
});

test("loadSkills reads through the guard and drops rejected skills", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-skills-"));
  try {
    for (const name of ["alpha", "hidden"]) {
      await fs.mkdir(path.join(root, ".agent", "skills", name), {
        recursive: true,
      });
      await fs.writeFile(
        path.join(root, ".agent", "skills", name, "SKILL.md"),
        `---\nname: ${name}\ndescription: The ${name} skill.\n---\n`,
        "utf8",
      );
    }

    const asked: string[] = [];
    const skills = await loadSkills(
      root,
      [
        "README.md",
        ".agent/skills/hidden/SKILL.md",
        ".agent/skills/alpha/SKILL.md",
        ".agent/skills/missing/SKILL.md",
      ],
      async (relPath) => {
        asked.push(relPath);
        return relPath.includes("hidden")
          ? { ok: false, reason: "ignored by .gitignore" }
          : { ok: true, absPath: path.join(root, relPath) };
      },
    );

    assert.deepEqual(
      skills.map((skill) => skill.name),
      ["alpha"],
    );
    assert.ok(!asked.includes("README.md"), "non-skill files are never judged");
    assert.ok(asked.includes(".agent/skills/hidden/SKILL.md"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("formatSkillsSection reports when no skills are found and lists each skill", () => {
  assert.equal(formatSkillsSection([]), "### Skills\n\nNo skills found.");

  const section = formatSkillsSection([
    { name: "demo", description: "Does a thing.", path: DEMO_PATH },
    { name: "bare", description: "", path: ".agent/skills/bare/SKILL.md" },
  ]);
  assert.match(section, /^### Skills/);
  assert.match(section, /- \*\*demo\*\* — Does a thing\./);
  assert.match(section, /Path: `\.agent\/skills\/demo\/SKILL\.md`/);
  assert.match(section, /- \*\*bare\*\*\n/);
});

test("buildMarkdown puts the Skills section inside AI instructions", () => {
  const base = {
    allFiles: ["a.ts"],
    attachedFiles: [],
    fileContents: {},
    includeStructure: true,
    includeDiffFormat: true,
    includeFiles: false,
    includePromptTail: false,
  };

  const withSkills = buildMarkdown({
    ...base,
    skills: [{ name: "demo", description: "Does a thing.", path: DEMO_PATH }],
  });
  assert.match(withSkills, /## AI instructions[\s\S]*\n### Skills\n/);

  const withoutSkills = buildMarkdown(base);
  assert.match(withoutSkills, /^### Skills\n\nNo skills found\.$/m);
  assert.match(
    buildMarkdown({ ...base, skills: [] }),
    /^### Skills\n\nNo skills found\.$/m,
  );
  assert.doesNotMatch(
    buildMarkdown({ ...base, includeDiffFormat: false }),
    /^### Skills$/m,
  );
});

test("the Skills section carries the instruction for reading a skill", () => {
  const section = formatSkillsSection([
    { name: "demo", description: "Does a thing.", path: DEMO_PATH },
  ]);
  assert.match(section, /`SKILL\.md`/);
  assert.match(section, /`cat`/);
  assert.match(section, /Read Block/);
  assert.doesNotMatch(section, /block-type: read/);
});

test("the Skills section does not add a read example", () => {
  const section = formatSkillsSection([
    {
      name: "spaced",
      description: "",
      path: ".agent/skills/my skill/SKILL.md",
    },
  ]);
  assert.doesNotMatch(section, /```/);
  assert.doesNotMatch(section, /block-type: read/);
});
