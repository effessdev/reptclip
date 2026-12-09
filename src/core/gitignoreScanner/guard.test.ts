// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * The embedding guard rejects links that leave the project and gitignored targets.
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

test("E7 guard rejects a re-include under an excluded directory", async () => {
  const root = await makeRoot("reptclip-e7b-");
  await writeFile(root, ".gitignore", "build/\n");
  await writeFile(root, "build/.gitignore", "!secret.txt\n");
  await writeFile(root, "build/secret.txt", "hidden\n");

  const files = await collectNonIgnoredFiles(root);
  assert.equal(files.includes("build/secret.txt"), false);
  assert.deepEqual(await createEmbeddingGuard(root)("build/secret.txt"), {
    ok: false,
    reason: "ignored by .gitignore",
  });
});

test("R1 the guard rejects a directory link that leaves the project", async (t) => {
  const root = await makeRoot("reptclip-r1-");
  const outside = await makeRoot("reptclip-r1-out-");
  await writeFile(outside, "secret.txt", "secret\n");
  const link = path.join(root, "link");

  let linked = true;
  try {
    await fs.symlink(outside, link, "junction");
  } catch {
    try {
      await fs.symlink(outside, link);
    } catch {
      linked = false;
    }
  }
  if (!linked) {
    t.skip("cannot create a directory link in this environment");
    return;
  }

  const verdict = await createEmbeddingGuard(root)("link/secret.txt");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /outside|link/i);
});

test("R2 the guard rejects a file link that leaves the project", async (t) => {
  const root = await makeRoot("reptclip-r2-");
  const outside = await makeRoot("reptclip-r2-out-");
  await writeFile(outside, "secret.txt", "secret\n");
  const link = path.join(root, "secret.txt");

  try {
    await fs.symlink(path.join(outside, "secret.txt"), link, "file");
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  const verdict = await createEmbeddingGuard(root)("secret.txt");
  assert.equal(verdict.ok, false);
});

test("R3 the guard rejects a dangling link", async (t) => {
  const root = await makeRoot("reptclip-r3-");
  const link = path.join(root, "ghost.txt");

  try {
    await fs.symlink(path.join(root, "missing.txt"), link, "file");
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  const verdict = await createEmbeddingGuard(root)("ghost.txt");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /dangling|outside/i);
});

test("R4 the guard returns the canonical path for a normal file", async () => {
  const root = await makeRoot("reptclip-r4-");
  await writeFile(root, "src/app.ts", "export const a = 1;\n");

  const verdict = await createEmbeddingGuard(root)("src/app.ts");
  assert.equal(verdict.ok, true);
  assert.ok(verdict.absPath);
  assert.equal(
    await fs.readFile(verdict.absPath!, "utf8"),
    "export const a = 1;\n",
  );
});

test("R5 the guard judges the canonical target, not just the alias", async (t) => {
  const root = await makeRoot("reptclip-r5-");
  await writeFile(root, ".git/config", "[core]\n");
  const link = path.join(root, "alias");

  try {
    await fs.symlink(path.join(root, ".git"), link, "junction");
  } catch {
    try {
      await fs.symlink(path.join(root, ".git"), link, "dir");
    } catch {
      t.skip("cannot create a directory link in this environment");
      return;
    }
  }

  const verdict = await createEmbeddingGuard(root)("alias/config");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /\.git/i);
});

test("R6 the guard rejects an alias to a gitignored file", async (t) => {
  const root = await makeRoot("reptclip-r6-");
  await writeFile(root, ".gitignore", ".env\n");
  await writeFile(root, ".env", "TOKEN=1\n");
  const link = path.join(root, "envlink");

  try {
    await fs.symlink(path.join(root, ".env"), link, "file");
  } catch {
    t.skip("cannot create a file link in this environment");
    return;
  }

  const verdict = await createEmbeddingGuard(root)("envlink");
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason ?? "", /ignored/i);
});

// POSIX only: a colon is an ordinary filename character there, so `a:b` must
// not be judged against a rule written for `a`.
test("E19 does not treat a POSIX filename with a colon as an NTFS stream alias", async (t) => {
  if (process.platform === "win32") {
    t.skip("colons cannot appear in Windows filenames");
    return;
  }
  const root = await makeRoot("reptclip-e19-");
  await writeFile(root, ".gitignore", "notes.txt\n");
  await writeFile(root, "notes.txt:backup", "keep\n");

  const verdict = await createEmbeddingGuard(root)("notes.txt:backup");
  assert.equal(verdict.ok, true);
});
