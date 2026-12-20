// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { UnknownToolError } from "./protocol";
import { decodeHeaderValue, encodeHeaderValue } from "./headers";
import { isAutoRunPath } from "./sensitivePaths";
import { MAX_RESULT_CHARS, createToolHost, type ToolBackend } from "./tools";

const signal = new AbortController().signal;

function host(writes: boolean, read = async () => "ok") {
  const backend: ToolBackend = {
    projectName: "demo",
    writesEnabled: () => writes,
    projectOverview: async () => "overview",
    read,
    applyChanges: async () => "Applied",
  };
  return createToolHost(backend, "1.0.0");
}

test("the write tool exists only when writes are enabled", async () => {
  const names = (writes: boolean) =>
    host(writes)
      .listTools()
      .map((tool) => tool.name);
  assert.ok(!names(false).includes("apply_changes"));
  assert.ok(names(true).includes("apply_changes"));
  await assert.rejects(
    host(false).callTool("apply_changes", { changes: "x" }, signal),
    UnknownToolError,
  );
});

test("bad arguments come back as tool errors", async () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["read_file", {}],
    ["read_file", { path: 5 }],
    ["read_file", { path: "a\ncat .env" }],
    ["read_file", { path: "a", extra: true }],
    ["read_file", { path: "a", start_line: 0 }],
    ["read_file", { path: "a", start_line: 5, end_line: 2 }],
    ["search", { pattern: "a", toString: "x" }],
  ];
  for (const [name, args] of cases) {
    const result = await host(false).callTool(name, args, signal);
    assert.equal(result.isError, true, JSON.stringify(args));
  }
});

test("huge results are cut", async () => {
  const big = host(false, async () => "x".repeat(MAX_RESULT_CHARS + 10));
  const result = await big.callTool("read_file", { path: "a" }, signal);
  assert.ok(result.text.length < MAX_RESULT_CHARS + 200);
  assert.match(result.text, /\[Cut at/);
});

test("header values survive the base64 wrapper", () => {
  for (const value of ["read_file", "naïve", " padded ", "=?base64?x?="]) {
    const encoded = encodeHeaderValue(value);
    assert.match(encoded, /^[\x20-\x7E]*$/);
    assert.equal(decodeHeaderValue(encoded), value);
  }
});

test("files that run by themselves are recognized", () => {
  for (const file of [
    ".vscode/tasks.json",
    "a/.VSCode/settings.json",
    ".github/workflows/ci.yml",
    ".husky/pre-commit",
    "x.code-workspace",
    "./.devcontainer.json",
  ]) {
    assert.equal(isAutoRunPath(file), true, file);
  }
  // Windows ignores trailing dots, spaces and stream names; other systems do not.
  for (const file of [".vscode./tasks.json", ".vscode::$DATA/tasks.json"]) {
    assert.equal(isAutoRunPath(file, "win32"), true, file);
    assert.equal(isAutoRunPath(file, "linux"), false, file);
  }
  assert.equal(isAutoRunPath(".vscode:notes/readme.md", "linux"), false);
  for (const file of ["src/vscode.ts", "docs/github.md", "a.json"]) {
    assert.equal(isAutoRunPath(file), false, file);
  }
});
