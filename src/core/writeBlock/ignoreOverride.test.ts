// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import Module from "node:module";

/**
 * The override is read-only: a diff still cannot write a git-ignored file.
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

const { createEmbeddingGuard } =
  require("../gitignoreScanner") as typeof import("../gitignoreScanner");
const { applyWriteBlocks } = require("./index") as typeof import("./index");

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

function block(file: string, search: string, replace: string): string {
  return [
    file,
    "<<<<<<< SEARCH",
    search,
    "=======",
    replace,
    ">>>>>>> REPLACE",
  ].join("\n");
}

test("O7 the override is reads only: a diff still cannot write a git-ignored file", async () => {
  const root = await makeRoot("reptclip-override-write-");
  await put(root, ".gitignore", ".env\n");
  await put(root, ".reptclipignore", "!.env\n");

  // The reader may see it…
  assert.equal((await createEmbeddingGuard(root, ON)(".env")).ok, true);
  // …but the apply path builds its guard without the option, so nothing is
  // written and the call rejects.
  await assert.rejects(
    () => applyWriteBlocks(root, block(".env", "", "TOKEN=1")),
    /\.gitignore|ignored/i,
  );
});
