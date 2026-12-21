// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import Module from "node:module";

const originalLoad = (Module as any)._load;
const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  workspace: {
    async applyEdit() {
      return true;
    },
    async openTextDocument() {
      return undefined;
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
    },
  },
};

(Module as any)._load = function (
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === "vscode") {
    return fakeVscode;
  }
  return originalLoad.call(this, request, parent, isMain);
};

test.after(() => {
  (Module as any)._load = originalLoad;
});

const { parseMoreContextCommands, moreContext } =
  require("./index") as typeof import("./index");

async function makeRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  return root;
}

async function put(
  root: string,
  rel: string,
  body: string | Buffer,
): Promise<void> {
  const abs = path.join(root, ...rel.split("/"));
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, body);
}

/** The lines inside the first fenced block of a rendered section. */
function listing(markdown: string): string[] {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.startsWith("`".repeat(3)));
  const end = lines.findIndex(
    (line, i) => i > start && line.startsWith("`".repeat(3)),
  );
  return lines.slice(start + 1, end);
}

async function makeProject(): Promise<string> {
  const root = await makeRoot("reptclip-ls-");
  await put(root, ".gitignore", "build/\n");
  await put(root, "a.txt", "one\ntwo\n");
  await put(root, "src/b.ts", "x\n");
  await put(root, "src/deep/c.ts", "y\n");
  await put(root, "build/out.js", "z\n");
  return root;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

test("ls parses with no arguments", () => {
  const [command] = parseMoreContextCommands("ls") as any[];
  assert.equal(command.kind, "ls");
  assert.equal(command.relPath, undefined);
  assert.equal(command.recursive, false);
  assert.equal(command.line, "ls");
});

test("ls parses a path, -R, and either order of the two", () => {
  for (const text of ["ls -R src", "ls src -R"]) {
    const [command] = parseMoreContextCommands(text) as any[];
    assert.equal(command.relPath, "src", text);
    assert.equal(command.recursive, true, text);
  }
});

test("ls parses a quoted path with spaces and a dash path after --", () => {
  const [quoted] = parseMoreContextCommands('ls "my docs"') as any[];
  assert.equal(quoted.relPath, "my docs");
  const [dashed] = parseMoreContextCommands("ls -R -- -weird") as any[];
  assert.equal(dashed.relPath, "-weird");
  assert.equal(dashed.recursive, true);
});

test("ls rejects unsupported flags and more than one path", () => {
  assert.throws(() => parseMoreContextCommands("ls -la"), /only supports -R/);
  assert.throws(() => parseMoreContextCommands("ls -a"), /only supports -R/);
  assert.throws(
    () => parseMoreContextCommands("ls src docs"),
    /at most one path/,
  );
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

test("ls rejects a file, a missing path and an ignored directory", async () => {
  const root = await makeProject();
  await assert.rejects(() => moreContext(root, "ls a.txt"), /not a directory/);
  await assert.rejects(() => moreContext(root, "ls nope"), /not found/);
  await assert.rejects(
    () => moreContext(root, "ls build"),
    /ignored by \.gitignore/,
  );
  await assert.rejects(() => moreContext(root, "ls .git"), /never embedded/);
  await assert.rejects(() => moreContext(root, "ls ../"), /outside|not found/);
});

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

test("ls lists the project root with line counts and folder file counts", async () => {
  const root = await makeProject();
  const result = await moreContext(root, "ls");
  assert.deepEqual(listing(result.markdown), [
    ".gitignore (1)",
    "a.txt (2)",
    "src/ (2)",
  ]);
  assert.equal(result.commandCount, 1);
  assert.match(result.markdown, /^### ls$/m);
});

test("ls of a subdirectory prints project-relative paths", async () => {
  const root = await makeProject();
  const result = await moreContext(root, "ls src");
  assert.deepEqual(listing(result.markdown), ["src/b.ts (1)", "src/deep/ (1)"]);
});

test("ls -R is a flat list of files only, with ignored and hidden entries absent", async () => {
  const root = await makeProject();
  const result = await moreContext(root, "ls -R");
  assert.deepEqual(listing(result.markdown), [
    ".gitignore (1)",
    "a.txt (2)",
    "src/b.ts (1)",
    "src/deep/c.ts (1)",
  ]);
  assert.ok(!result.markdown.includes("build"), result.markdown);
  assert.ok(!result.markdown.includes(".git/"), result.markdown);
});

test("ls -R of a subdirectory only lists files below it", async () => {
  const root = await makeProject();
  const result = await moreContext(root, "ls -R src");
  assert.deepEqual(listing(result.markdown), [
    "src/b.ts (1)",
    "src/deep/c.ts (1)",
  ]);
});

test("ls handles paths with spaces", async () => {
  const root = await makeRoot("reptclip-ls-space-");
  await put(root, "my docs/d.txt", "d\n");
  const result = await moreContext(root, 'ls "my docs"');
  assert.deepEqual(listing(result.markdown), ["my docs/d.txt (1)"]);
});

test("ls gives binary files no line count", async () => {
  const root = await makeRoot("reptclip-ls-bin-");
  await put(root, "bin.dat", Buffer.from([0, 1, 2, 3]));
  await put(root, "t.txt", "t\n");
  const result = await moreContext(root, "ls");
  assert.deepEqual(listing(result.markdown), ["bin.dat", "t.txt (1)"]);
});

test("ls of a directory with no listable files says so", async () => {
  const root = await makeRoot("reptclip-ls-empty-");
  await fs.mkdir(path.join(root, "empty"));
  const result = await moreContext(root, "ls empty");
  assert.deepEqual(listing(result.markdown), ["[No files here]"]);
});

test("ls does not follow symlinks", async () => {
  const root = await makeProject();
  try {
    await fs.symlink(
      path.join(root, "a.txt"),
      path.join(root, "src", "link.txt"),
    );
    await fs.symlink(path.join(root, "src"), path.join(root, "linkdir"), "dir");
  } catch {
    return; // Symlinks need privileges on some Windows setups.
  }
  const result = await moreContext(root, "ls -R");
  assert.ok(!result.markdown.includes("link"), result.markdown);
});
