// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as esbuild from "esbuild";
import * as os from "node:os";
import * as path from "node:path";

const { createEmbeddingGuard } =
  require("../gitignoreScanner") as typeof import("../gitignoreScanner");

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

test("project instructions expand guarded @file references", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "Follow @AGENTS.md for details.",
    "utf8",
  );
  await fs.writeFile(
    path.join(root, "AGENTS.md"),
    "Use the project rules.",
    "utf8",
  );

  const verdicts: string[] = [];
  const guard = async (relPath: string) => {
    verdicts.push(relPath);
    return { ok: true, absPath: path.join(root, relPath) };
  };

  assert.equal(
    await loadProjectInstructions(root, guard),
    "Follow Use the project rules. for details.",
  );
  assert.deepEqual(verdicts, ["REPTCLIP.md", "AGENTS.md"]);
  await fs.rm(root, { recursive: true, force: true });
});

test("project instruction references are guarded and left unexpanded when rejected", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(path.join(root, "REPTCLIP.md"), "@private.md", "utf8");
  await fs.writeFile(path.join(root, "private.md"), "secret content", "utf8");
  await fs.writeFile(path.join(root, ".gitignore"), "private.md\n", "utf8");

  assert.equal(
    await loadProjectInstructions(root, createEmbeddingGuard(root)),
    "@private.md",
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("unsafe referenced files are not expanded", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(path.join(root, "REPTCLIP.md"), "@binary.md", "utf8");
  await fs.writeFile(
    path.join(root, "binary.md"),
    Buffer.from([0x23, 0x20, 0x41, 0x00, 0x42]),
  );

  assert.equal(
    await loadProjectInstructions(root, createEmbeddingGuard(root)),
    "@binary.md",
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("file references in code are not expanded", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "Use `@AGENTS.md` literally.\n\n```\n@AGENTS.md\n```",
    "utf8",
  );

  const verdicts: string[] = [];
  const guard = async (relPath: string) => {
    verdicts.push(relPath);
    return { ok: true, absPath: path.join(root, relPath) };
  };

  assert.equal(
    await loadProjectInstructions(root, guard),
    "Use `@AGENTS.md` literally.\n\n```\n@AGENTS.md\n```",
  );
  assert.deepEqual(verdicts, ["REPTCLIP.md"]);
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

test("project instructions are skipped when the embedding guard rejects REPTCLIP.md", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    "# Secret\n\n- do not embed\n",
    "utf8",
  );

  const verdicts: string[] = [];
  const guard = async (relPath: string) => {
    verdicts.push(relPath);
    return { ok: false, reason: "ignored by .gitignore" };
  };

  assert.equal(await loadProjectInstructions(root, guard), undefined);
  assert.deepEqual(verdicts, ["REPTCLIP.md"]);
  await fs.rm(root, { recursive: true, force: true });
});

test("a binary or non-UTF-8 REPTCLIP.md is skipped like any other embedded file", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(
    path.join(root, "REPTCLIP.md"),
    Buffer.from([0x23, 0x20, 0x41, 0x00, 0x42]),
  );

  assert.equal(await loadProjectInstructions(root), undefined);
  await fs.rm(root, { recursive: true, force: true });
});

test("REPTCLIP.md may be a symlink to a file inside the project", async (t) => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(path.join(root, "instructions.md"), "# Linked\n", "utf8");

  try {
    await fs.symlink(
      path.join(root, "instructions.md"),
      path.join(root, "REPTCLIP.md"),
      "file",
    );
  } catch {
    t.skip("cannot create a file link in this environment");
    await fs.rm(root, { recursive: true, force: true });
    return;
  }

  assert.equal(
    await loadProjectInstructions(root, createEmbeddingGuard(root)),
    "## Linked",
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("REPTCLIP.md may be a symlink to a gitignored file inside the project", async (t) => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  await fs.writeFile(path.join(root, ".gitignore"), "private.md\n", "utf8");
  await fs.writeFile(path.join(root, "private.md"), "# Secret\n", "utf8");

  try {
    await fs.symlink(
      path.join(root, "private.md"),
      path.join(root, "REPTCLIP.md"),
      "file",
    );
  } catch {
    t.skip("cannot create a file link in this environment");
    await fs.rm(root, { recursive: true, force: true });
    return;
  }

  // The link itself is un-ignored, but the guard judges the canonical target.
  assert.equal(
    await loadProjectInstructions(root, createEmbeddingGuard(root)),
    undefined,
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("REPTCLIP.md may be a symlink to a file outside the project", async (t) => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  const outside = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-outside-"),
  );
  await fs.writeFile(path.join(outside, "secret.md"), "# Outside\n", "utf8");

  try {
    await fs.symlink(
      path.join(outside, "secret.md"),
      path.join(root, "REPTCLIP.md"),
      "file",
    );
  } catch {
    t.skip("cannot create a file link in this environment");
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
    return;
  }

  assert.equal(
    await loadProjectInstructions(root, createEmbeddingGuard(root)),
    undefined,
  );
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

test("project instructions read the guard's canonical path when it approves", async () => {
  const { loadProjectInstructions } = await loadBundledProjectInstructions();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-project-root-"),
  );
  const realDir = path.join(root, "real");
  await fs.mkdir(realDir);
  await fs.writeFile(path.join(realDir, "REPTCLIP.md"), "# Approved\n", "utf8");

  const guard = async () => ({
    ok: true,
    absPath: path.join(realDir, "REPTCLIP.md"),
  });

  assert.equal(await loadProjectInstructions(root, guard), "## Approved");
  await fs.rm(root, { recursive: true, force: true });
});
