// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as esbuild from "esbuild";
import * as os from "node:os";
import * as path from "node:path";

async function loadBundledProjectInstructions(): Promise<
  typeof import("./projectInstructions")
> {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-instructions-"),
  );
  const outfile = path.join(dir, "projectInstructions.cjs");
  await esbuild.build({
    entryPoints: [path.join(__dirname, "projectInstructions.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    loader: { ".md": "text" },
    logLevel: "silent",
  });
  return require(outfile);
}

test("project instructions lower ATX headings when an actual level-one heading exists", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "# Project\n\n## Rules\n\n### Detail\n",
    "utf8",
  );

  assert.equal(
    await loadProjectInstructions(root),
    "## Project\n\n### Rules\n\n#### Detail",
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("project instructions do not lower headings when no real level-one heading exists", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "## Rules\n\n- keep this\n",
    "utf8",
  );

  assert.equal(await loadProjectInstructions(root), "## Rules\n\n- keep this");
  await fs.rm(root, { recursive: true, force: true });
});

test("a hash inside a fenced block does not trigger heading lowering", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "```markdown\n# example only\n```\n\n## Real heading\n",
    "utf8",
  );

  assert.equal(
    await loadProjectInstructions(root),
    "```markdown\n# example only\n```\n\n## Real heading",
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("project instructions ignore missing files and nested REPTCLIP.md files", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.mkdir(path.join(root, "nested"));
  await fs.writeFile(
    path.join(root, "nested", "REPTCLIP.md"),
    "# Nested\n",
    "utf8",
  );

  assert.equal(await loadProjectInstructions(root), undefined);
  await fs.rm(root, { recursive: true, force: true });
});
