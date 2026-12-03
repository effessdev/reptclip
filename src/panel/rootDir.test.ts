// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";

import { chooseRootDir } from "./rootDir";

test("a real file in a folder becomes the current project", () => {
  assert.deepEqual(chooseRootDir("file", "/b", ["/a", "/b"], "/a"), {
    root: "/b",
    lastRoot: "/b",
  });
});

test("a preview document does not retarget a multi-root window", () => {
  assert.deepEqual(
    chooseRootDir("reptclip-preview", undefined, ["/a", "/b"], "/b"),
    { root: "/b", lastRoot: "/b" },
  );
});

test("an untitled buffer keeps the remembered project", () => {
  assert.deepEqual(
    chooseRootDir("untitled", undefined, ["/a", "/b"], "/b"),
    { root: "/b", lastRoot: "/b" },
  );
});

test("with nothing remembered the first folder is the fallback", () => {
  assert.deepEqual(
    chooseRootDir("reptclip-preview", undefined, ["/a", "/b"], undefined),
    { root: "/a", lastRoot: "/a" },
  );
});

test("a folder removed from the workspace is not used", () => {
  assert.deepEqual(chooseRootDir("reptclip-preview", undefined, ["/a"], "/b"), {
    root: "/a",
    lastRoot: "/a",
  });
});

test("a file outside every workspace folder keeps the remembered project", () => {
  assert.deepEqual(
    chooseRootDir("file", undefined, ["/a", "/b"], "/b"),
    { root: "/b", lastRoot: "/b" },
  );
});
