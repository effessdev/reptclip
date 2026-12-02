// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OUTLINE_HASHES,
  pruneOutlineHashes,
} from "./ReptClipViewProvider/outlineHashes";

test("an overfull map keeps the newest entries", () => {
  const hashes = new Map<string, string>();
  for (let i = 0; i < 5; i += 1) {
    hashes.set(`file-${i}.ts`, `hash-${i}`);
  }

  pruneOutlineHashes(hashes, 3);

  assert.deepEqual([...hashes.keys()], ["file-2.ts", "file-3.ts", "file-4.ts"]);
  assert.equal(hashes.get("file-4.ts"), "hash-4");
});

test("a map at the limit is left alone", () => {
  const hashes = new Map<string, string>([
    ["a", "1"],
    ["b", "2"],
    ["c", "3"],
  ]);

  pruneOutlineHashes(hashes, 3);

  assert.equal(hashes.size, 3);
  assert.deepEqual([...hashes.keys()], ["a", "b", "c"]);
});

test("an empty map is a no-op", () => {
  const hashes = new Map<string, string>();

  pruneOutlineHashes(hashes, 3);

  assert.equal(hashes.size, 0);
});

test("the default limit is the session budget", () => {
  assert.ok(MAX_OUTLINE_HASHES > 0);
  assert.ok(MAX_OUTLINE_HASHES <= 1000);

  const hashes = new Map<string, string>();
  for (let i = 0; i < MAX_OUTLINE_HASHES + 2; i += 1) {
    hashes.set(`file-${i}.ts`, `hash-${i}`);
  }

  pruneOutlineHashes(hashes);

  assert.equal(hashes.size, MAX_OUTLINE_HASHES);
  assert.equal(hashes.has("file-0.ts"), false);
  assert.equal(hashes.has(`file-${MAX_OUTLINE_HASHES + 1}.ts`), true);
});
