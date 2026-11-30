// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import Module from "node:module";

/**
 * More Context reads and searches files reclaimed by the override.
 * Split out of ignoreOverride.test.ts; the test bodies are unchanged.
 */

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
      return { save: async () => true };
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
    },
  },
  // `applyDiffs` builds a WorkspaceEdit when it reaches the write phase. The
  // stubs let a write attempt run to completion, so the reads-only test fails
  // on "it was allowed", not on a missing class.
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Range: class {
    constructor(
      public start: unknown,
      public end: unknown,
    ) {}
  },
  WorkspaceEdit: class {
    replace(): void {}
    insert(): void {}
    createFile(): void {}
    deleteFile(): void {}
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

const { collectNonIgnoredFiles, createEmbeddingGuard } =
  require("../gitignoreScanner") as typeof import("../gitignoreScanner");

const ON = { overrideGitignore: true };

async function makeRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  return root;
}

async function put(root: string, rel: string, body: string): Promise<void> {
  const abs = path.join(root, ...rel.split("/"));
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, body, "utf8");
}

// ---------------------------------------------------------------------------
// End to end through "More Context".
// ---------------------------------------------------------------------------
test("O8 moreContext reads an overridden file only when the setting is on", async () => {
  const root = await makeRoot("reptclip-override-more-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");
  await put(root, ".env", "API_KEY=secret\n");

  const { moreContext } =
    require("./index") as typeof import("./index");
  await assert.rejects(
    () => moreContext(root, "cat .env"),
    /\.gitignore|ignored/i,
  );
  const result = await moreContext(root, "cat .env", ON);
  assert.ok(result.markdown.includes("API_KEY=secret"), result.markdown);
});

test("O14 a directory re-included without a trailing slash is searchable", async () => {
  const root = await makeRoot("reptclip-override-dir-noslash-");
  // `build` (no slash) excludes the directory exactly like `build/` does.
  await put(root, ".gitignore", "build\n");
  await put(root, ".reptclipignore", "!build/\n");
  await put(root, "build/x.txt", "text\n");

  const guard = createEmbeddingGuard(root, ON);
  assert.equal((await guard("build", { isDirectory: true })).ok, true);

  const on = await collectNonIgnoredFiles(root, ON);
  assert.ok(on.includes("build/x.txt"), on.join(","));

  const { moreContext } =
    require("./index") as typeof import("./index");
  const result = await moreContext(root, 'grep -F "text" build', ON);
  assert.ok(result.markdown.includes("build/x.txt:1:text"), result.markdown);
});

test("O12 grep of a directory sees a file reclaimed by the override", async () => {
  const root = await makeRoot("reptclip-override-grep-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");
  await put(root, ".env", "API_KEY=secret\n");

  const { moreContext } =
    require("./index") as typeof import("./index");
  const off = await moreContext(root, 'grep --hidden -F "API_KEY" .');
  assert.ok(!off.markdown.includes("secret"), off.markdown);

  const on = await moreContext(root, 'grep --hidden -F "API_KEY" .', ON);
  assert.ok(on.markdown.includes(".env:1:API_KEY=secret"), on.markdown);
});
