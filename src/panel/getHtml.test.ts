// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(__dirname, "getHtml.ts"), "utf8");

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
    /<span id="status"[^>]*>Click "Initial Context" to copy it to your clipboard. Paste it into any chatbot, type your prompt, and hit Send.<\/span>/,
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
