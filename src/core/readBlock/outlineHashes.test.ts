// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

// `readBlock` reaches the gitignore scanner, which imports `vscode`.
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

const { MAX_OUTLINE_HASHES, pruneOutlineHashes, rememberOutlineHash } =
  require("./outlineHashes") as typeof import("./outlineHashes");
const { readBlock } = require("./index") as typeof import("./index");

async function makeRoot(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test("the budget is a fixed number, not a self-consistent one", () => {
  assert.equal(MAX_OUTLINE_HASHES, 200);
});

test("an overfull map keeps the newest entries", () => {
  const hashes = new Map<string, string>();
  for (let i = 0; i < 5; i += 1) {
    hashes.set(`file-${i}.ts`, `hash-${i}`);
  }

  pruneOutlineHashes(hashes, 3);

  assert.deepEqual([...hashes.keys()], ["file-2.ts", "file-3.ts", "file-4.ts"]);
});

test("a map at the limit is left alone", () => {
  const hashes = new Map<string, string>([
    ["a", "1"],
    ["b", "2"],
    ["c", "3"],
  ]);

  pruneOutlineHashes(hashes, 3);
  assert.deepEqual([...hashes.keys()], ["a", "b", "c"]);
});

test("re-storing a file makes it young again", () => {
  const hashes = new Map<string, string>([
    ["a", "1"],
    ["b", "2"],
    ["c", "3"],
  ]);

  // A plain `set` would leave "a" first and it would be pruned as the oldest.
  rememberOutlineHash(hashes, "a", "1", 2);

  assert.deepEqual([...hashes.keys()], ["c", "a"]);
});

test("remembering enforces the budget on every write", () => {
  const hashes = new Map<string, string>();
  for (let i = 0; i < MAX_OUTLINE_HASHES + 2; i += 1) {
    rememberOutlineHash(hashes, `file-${i}.ts`, `hash-${i}`);
  }

  assert.equal(hashes.size, MAX_OUTLINE_HASHES);
  assert.equal(hashes.has("file-0.ts"), false);
  assert.equal(hashes.has(`file-${MAX_OUTLINE_HASHES + 1}.ts`), true);
});

test("a batch of outlines cannot leave the map over budget", async () => {
  const root = await makeRoot("reptclip-outline-budget-");
  const count = MAX_OUTLINE_HASHES + 1;
  const commands: string[] = [];
  for (let i = 0; i < count; i += 1) {
    await fs.writeFile(
      path.join(root, `f${i}.ts`),
      "export const x = 1;\n",
      "utf8",
    );
    commands.push(`outline f${i}.ts`);
  }

  const hashes = new Map<string, string>();
  const result = await readBlock(root, commands.join("\n"), {
    outlineHashes: hashes,
    outlineProvider: async () => ({
      symbols: [{ kind: "variable", name: "x", line: 1 }],
    }),
  });

  assert.equal(result.commandCount, count);
  assert.equal(hashes.size, MAX_OUTLINE_HASHES);
  // The map is keyed by the resolved path (`os.tmpdir()` can be the 8.3 short
  // form on Windows), so compare the file names, not the joined path.
  const stored = [...hashes.keys()].map((file) => path.basename(file));
  assert.equal(stored.includes("f0.ts"), false);
  assert.equal(stored.includes(`f${count - 1}.ts`), true);
});
