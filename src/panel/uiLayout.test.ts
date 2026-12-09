// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("status token count uses uppercase K and million M units", () => {
  const repoRoot = resolve(__dirname, "..", "..");
  const webviewJs = readFileSync(
    resolve(repoRoot, "webview-ui", "main.js"),
    "utf8",
  );

  assert.match(webviewJs, /count < 1000000/);
  assert.match(webviewJs, /\}K`/);
  assert.match(webviewJs, /\}M`/);
  assert.doesNotMatch(webviewJs, /\}k`/);
});
