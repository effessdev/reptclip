// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Negation and re-include handling in nested .gitignore files.
 * Split out of security-fixes.test.ts.
 */

const { collectNonIgnoredFiles, createEmbeddingGuard } =
  require("./index") as typeof import("./index");

async function makeRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function writeFile(
  root: string,
  relPath: string,
  content: string,
): Promise<string> {
  const absPath = path.join(root, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content, "utf8");
  return absPath;
}

// ---------------------------------------------------------------------------
// E7 - .gitignore must agree with git when a deeper file re-includes a path.
// ---------------------------------------------------------------------------

test("E7 honours a nested .gitignore negation that overrides a root pattern", async () => {
  const root = await makeRoot("reptclip-e7-");
  await writeFile(root, ".gitignore", "*.log\n");
  await writeFile(root, "nested/.gitignore", "!keep.log\n");
  await writeFile(root, "nested/keep.log", "kept\n");
  await writeFile(root, "nested/other.log", "skipped\n");

  const files = await collectNonIgnoredFiles(root);

  assert.ok(
    files.includes("nested/keep.log"),
    "git re-includes nested/keep.log",
  );
  assert.ok(!files.includes("nested/other.log"));
  assert.equal((await createEmbeddingGuard(root)("nested/keep.log")).ok, true);
});

test("P2 keeps files under a directory re-included by a deeper .gitignore", async () => {
  const root = await makeRoot("reptclip-p2-");
  await writeFile(root, ".gitignore", "nested/build/\n*.log\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "nested/build/secret.txt", "kept\n");
  await writeFile(root, "nested/build/debug.log", "still ignored\n");

  const files = await collectNonIgnoredFiles(root);
  const guard = createEmbeddingGuard(root);

  assert.ok(files.includes("nested/build/secret.txt"));
  assert.equal(files.includes("nested/build/debug.log"), false);
  assert.equal((await guard("nested/build/secret.txt")).ok, true);
  assert.equal((await guard("nested/build/debug.log")).ok, false);
});

test("P2b keeps anchored patterns relative to their own .gitignore", async () => {
  const root = await makeRoot("reptclip-p2b-");
  await writeFile(root, ".gitignore", "/config\nnested/build/\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "config", "root\n");
  await writeFile(root, "nested/build/config", "inner\n");

  const files = await collectNonIgnoredFiles(root);
  const guard = createEmbeddingGuard(root);

  assert.equal(files.includes("config"), false);
  assert.ok(files.includes("nested/build/config"));
  assert.equal((await guard("config")).ok, false);
  assert.equal((await guard("nested/build/config")).ok, true);
});

test("P5 does not crash when the re-included base is the level itself", async () => {
  const root = await makeRoot("reptclip-p5-");
  await writeFile(root, ".gitignore", "!nested/\n");
  await writeFile(root, "nested/.gitignore", "*.log\n");
  await writeFile(root, "nested/debug.log", "x\n");
  await writeFile(root, "nested/keep.txt", "x\n");

  const files = await collectNonIgnoredFiles(root);
  assert.equal(files.includes("nested/debug.log"), false);
  assert.ok(files.includes("nested/keep.txt"));
  assert.equal(
    (await createEmbeddingGuard(root)("nested/debug.log")).ok,
    false,
  );
});

test("P6 keeps a directory exclusion declared below a re-included base", async () => {
  const root = await makeRoot("reptclip-p6-");
  await writeFile(root, ".gitignore", "build/\n!build/\nbuild/private/\n");
  await writeFile(root, "build/keep.txt", "x\n");
  await writeFile(root, "build/private/secret.txt", "x\n");

  const files = await collectNonIgnoredFiles(root);
  const guard = createEmbeddingGuard(root);

  assert.ok(files.includes("build/keep.txt"));
  assert.equal(files.includes("build/private/secret.txt"), false);
  assert.equal((await guard("build/keep.txt")).ok, true);
  assert.equal((await guard("build/private/secret.txt")).ok, false);
});

test("P7 keeps nested files under a re-included base without a separate rule", async () => {
  const root = await makeRoot("reptclip-p7-");
  await writeFile(root, ".gitignore", "nested/build/\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "nested/build/sub/file.txt", "x\n");

  const files = await collectNonIgnoredFiles(root);
  assert.ok(files.includes("nested/build/sub/file.txt"));
  assert.equal(
    (await createEmbeddingGuard(root)("nested/build/sub/file.txt")).ok,
    true,
  );
});

test("P8 keeps a deeper match of an unanchored rule that also matches the base", async () => {
  const root = await makeRoot("reptclip-p8-");
  await writeFile(root, ".gitignore", "build/\n!/build/\n");
  await writeFile(root, "build/keep.txt", "x\n");
  await writeFile(root, "build/sub/build/secret.txt", "x\n");

  const files = await collectNonIgnoredFiles(root);
  const guard = createEmbeddingGuard(root);

  assert.ok(files.includes("build/keep.txt"));
  assert.equal(files.includes("build/sub/build/secret.txt"), false);
  assert.equal((await guard("build/keep.txt")).ok, true);
  assert.equal((await guard("build/sub/build/secret.txt")).ok, false);
});

test("P9 does not let a synthetic prefix create a directory match", async () => {
  const root = await makeRoot("reptclip-p9-");
  await writeFile(root, ".gitignore", "x/\n");
  await writeFile(root, "nested/.gitignore", "!/x/\n");
  await writeFile(root, "nested/x/sub/file.txt", "x\n");

  const files = await collectNonIgnoredFiles(root);
  assert.ok(files.includes("nested/x/sub/file.txt"));
  assert.equal(
    (await createEmbeddingGuard(root)("nested/x/sub/file.txt")).ok,
    true,
  );
});

test("P10 keeps a separately excluded directory inside a re-included base", async () => {
  const root = await makeRoot("reptclip-p10-");
  await writeFile(root, ".gitignore", "nested/build/\nnested/build/private/\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "nested/build/private/.gitignore", "!secret.txt\n");
  await writeFile(root, "nested/build/ok.txt", "ok\n");
  await writeFile(root, "nested/build/private/secret.txt", "secret\n");

  const files = await collectNonIgnoredFiles(root);
  const guard = createEmbeddingGuard(root);

  assert.ok(files.includes("nested/build/ok.txt"));
  assert.equal(files.includes("nested/build/private/secret.txt"), false);
  assert.equal((await guard("nested/build/ok.txt")).ok, true);
  assert.equal((await guard("nested/build/private/secret.txt")).ok, false);
});

test("P11 keeps files when the workspace itself is a re-included folder", async () => {
  // A root rule excludes `nested/build/`, `nested/.gitignore` re-includes it,
  // and the panel is opened on `nested/build` itself. The re-inclusion has to
  // survive the trip out of `inheritedLevels`, or every file under the
  // workspace is dropped.
  const root = await makeRoot("reptclip-p11-");
  await writeFile(root, ".git/HEAD", "ref: refs/heads/main\n");
  await writeFile(root, ".gitignore", "/nested/build/\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "nested/build/app.txt", "x\n");
  const workspace = path.join(root, "nested", "build");

  assert.deepEqual(await collectNonIgnoredFiles(workspace), ["app.txt"]);
  assert.equal((await createEmbeddingGuard(workspace)("app.txt")).ok, true);

  // A rule that excludes a directory below the re-included base still applies.
  await writeFile(root, "nested/.gitignore", "!build/\nbuild/private/\n");
  await writeFile(root, "nested/build/private/secret.txt", "secret\n");
  assert.deepEqual(await collectNonIgnoredFiles(workspace), ["app.txt"]);
  assert.equal(
    (await createEmbeddingGuard(workspace)("private/secret.txt")).ok,
    false,
  );

  // The base only scopes the *cause* of an ignore to the re-included directory:
  // a root pattern that matches the file itself still applies.
  await writeFile(root, ".gitignore", "/nested/build/\n*.secret\n");
  await writeFile(root, "nested/build/x.secret", "s\n");
  assert.equal((await createEmbeddingGuard(workspace)("x.secret")).ok, false);
});

test("P11b judges an alias inside a re-included workspace from its base", async (t) => {
  // The lexical name is `alias/file.txt`, the real path is `sub/file.txt`: the
  // alias branch evaluates the canonical target, and it must use the same
  // re-inclusion base as the walk, or a legitimate file is rejected.
  const root = await makeRoot("reptclip-p11b-");
  await writeFile(root, ".git/HEAD", "ref: refs/heads/main\n");
  await writeFile(root, ".gitignore", "/nested/build/\n");
  await writeFile(root, "nested/.gitignore", "!build/\n");
  await writeFile(root, "nested/build/sub/file.txt", "x\n");
  const workspace = path.join(root, "nested", "build");

  try {
    await fs.symlink(
      path.join(workspace, "sub"),
      path.join(workspace, "alias"),
      "junction",
    );
  } catch {
    t.skip("cannot create a directory link in this environment");
    return;
  }

  assert.equal(
    (await createEmbeddingGuard(workspace)("alias/file.txt")).ok,
    true,
  );
});
