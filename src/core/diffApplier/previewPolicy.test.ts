// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";

import { decidePreview, PREVIEW_FILE_THRESHOLD } from "./previewPolicy";
import type { PreviewMode } from "./previewPolicy";

const exact = { changedFiles: 1, fuzzy: 0, destructive: 0 };

test("auto applies a small exact edit without a diff", () => {
  assert.equal(decidePreview("auto", exact), false);
});

test("auto shows a diff for a fuzzy match", () => {
  assert.equal(decidePreview("auto", { ...exact, fuzzy: 1 }), true);
});

test("auto shows a diff for a delete or move", () => {
  assert.equal(decidePreview("auto", { ...exact, destructive: 1 }), true);
});

test("auto shows a diff at four changed files", () => {
  assert.equal(
    decidePreview("auto", { changedFiles: 4, fuzzy: 0, destructive: 0 }),
    true,
  );
});

test("auto applies at three changed files", () => {
  assert.equal(
    decidePreview("auto", { changedFiles: 3, fuzzy: 0, destructive: 0 }),
    false,
  );
});

test("auto shows a diff above the file threshold", () => {
  assert.equal(
    decidePreview("auto", {
      ...exact,
      changedFiles: PREVIEW_FILE_THRESHOLD + 1,
    }),
    true,
  );
});

test("auto applies exactly at the file threshold", () => {
  assert.equal(
    decidePreview("auto", {
      ...exact,
      changedFiles: PREVIEW_FILE_THRESHOLD,
    }),
    false,
  );
});

test("always shows a diff even for a small exact edit", () => {
  assert.equal(decidePreview("always", exact), true);
});

test("never applies without a diff even when the result is risky", () => {
  assert.equal(
    decidePreview("never", { changedFiles: 9, fuzzy: 3, destructive: 2 }),
    false,
  );
});

test("nothing is previewed when no file actually changes", () => {
  assert.equal(decidePreview("always", { ...exact, changedFiles: 0 }), false);
});

test("an unrecognised mode fails towards showing the diff", () => {
  assert.equal(
    decidePreview("Always" as PreviewMode, exact),
    true,
  );
});
