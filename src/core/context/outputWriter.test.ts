// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeOutputFile } from "./outputWriter";

async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "reptclip-output-"));
}

test("a relative path is written inside the project", async () => {
  const root = await makeRoot();

  await writeOutputFile(root, "notes/out.md", "hello");

  assert.equal(
    await fs.readFile(path.join(root, "notes", "out.md"), "utf8"),
    "hello",
  );
});

test("a relative path that leaves the project is refused", async () => {
  const root = await makeRoot();
  const outside = path.join(
    path.dirname(root),
    `escape-${path.basename(root)}.md`,
  );

  await assert.rejects(
    () => writeOutputFile(root, `../${path.basename(outside)}`, "x"),
    /must stay inside the workspace/,
  );
  assert.equal(
    await fs
      .stat(outside)
      .then(() => true)
      .catch(() => false),
    false,
  );
});

test("an absolute path outside the project is refused", async () => {
  const root = await makeRoot();
  const outside = path.join(
    path.dirname(root),
    `absolute-${path.basename(root)}.md`,
  );

  await assert.rejects(
    () => writeOutputFile(root, outside, "x"),
    /must stay inside the workspace/,
  );
  assert.equal(
    await fs
      .stat(outside)
      .then(() => true)
      .catch(() => false),
    false,
  );
});

test("an absolute path inside the project is written", async () => {
  const root = await makeRoot();
  const inside = path.join(root, "absolute.md");

  await writeOutputFile(root, inside, "ok");

  assert.equal(await fs.readFile(inside, "utf8"), "ok");
});

test("a directory link that points outside the project is refused", async (t) => {
  const root = await makeRoot();
  const outside = await makeRoot();
  try {
    await fs.symlink(
      outside,
      path.join(root, "link"),
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("directory links are not supported in this environment");
    return;
  }

  await assert.rejects(
    () => writeOutputFile(root, "link/out.md", "x"),
    /must stay inside the workspace/,
  );
  assert.equal(
    await fs
      .stat(path.join(outside, "out.md"))
      .then(() => true)
      .catch(() => false),
    false,
  );
});
