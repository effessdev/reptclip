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

test("the status line is a copy control wired to the host clipboard", () => {
  assert.match(source, /id="status"[^>]*role="button"/);
  assert.match(source, /id="status"[^>]*tabindex="0"/);
  assert.match(source, /id="status"[^>]*title="Click to copy the status"/);
  assert.match(source, /id="status"[^>]*aria-describedby="status-copy-hint"/);
  assert.match(source, /id="status-copy-hint"[^>]*>Copy the status to the clipboard</);
  assert.match(source, /id="status-copy-feedback"[^>]*role="status"/);

  const webview = readFileSync(
    resolve(__dirname, "../../webview-ui/main.js"),
    "utf8",
  );
  assert.match(webview, /els\.status\.addEventListener\("click", copyStatus\)/);
  assert.match(webview, /type: "copyStatus"/);
  assert.match(webview, /requestId: latestCopy\.id/);
  assert.match(webview, /message\.requestId !== latestCopy\.id/);
  assert.match(webview, /message\.type === "statusCopyResult"/);
  // Keyboard users get the same action, not just mouse users.
  assert.match(webview, /els\.status\.addEventListener\("keydown"/);
});

test("the copy confirmation stays visible when the status is clamped", () => {
  const css = readFileSync(
    resolve(__dirname, "../../webview-ui/style.css"),
    "utf8",
  );
  // The confirmation is a container-level change (currently a background
  // tint), so it stays visible when the text is clamped and scrolled. A mark
  // appended after the text (::after) would scroll out exactly then.
  assert.match(css, /\.status--copied\s*\{[^}]*background/);
  assert.doesNotMatch(css, /\.status--copied::after/);
});

test("the host routes copyStatus to the clipboard writer", () => {
  const provider = readFileSync(
    resolve(__dirname, "ReptClipViewProvider/index.ts"),
    "utf8",
  );
  assert.match(provider, /case "copyStatus":/);
  assert.match(
    provider,
    /handleCopyStatus\(message\.text, message\.requestId, post\)/,
  );
});
