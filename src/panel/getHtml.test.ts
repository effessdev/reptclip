// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(__dirname, "getHtml.ts"), "utf8");

test("output file field uses the same stacked-label layout as the other form fields", () => {
  assert.match(
    source,
    /<label\s+for="output"\s+class="hideable-label">\s*Output file\s*<\/label>/s,
  );
  assert.match(source, /<input\s+type="text"\s+id="output"/);
  assert.doesNotMatch(source, /<label[^>]*class="output-file"/);
});

test("provider reports status in the webview instead of VS Code notifications", () => {
  const provider = readFileSync(
    resolve(__dirname, "ReptClipViewProvider/index.ts"),
    "utf8",
  );

  assert.doesNotMatch(provider, /vscode\.window\.showErrorMessage/);
  assert.doesNotMatch(provider, /vscode\.window\.showInformationMessage/);
  assert.doesNotMatch(provider, /vscode\.window\.setStatusBarMessage/);
});

test("status starts with the copy instructions", () => {
  assert.match(
    source,
    /<span id="status"[^>]*>Click "Context" or press Enter inside an input to copy<\/span>/,
  );
});

test("the buffer-change message names the Execute button", () => {
  const buffers = readFileSync(
    resolve(__dirname, "ReptClipViewProvider/buffers.ts"),
    "utf8",
  );
  assert.match(buffers, /Copy the block again, then run Execute again/);
  assert.doesNotMatch(buffers, /Run Apply Diffs again/);
});
