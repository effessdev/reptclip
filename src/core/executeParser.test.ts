// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { parseExecuteBlock } from "./executeParser";

const span = (file: string, search: string, replace: string): string =>
  `${file}\n<<<<<<< SEARCH\n${search}\n=======\n${replace}\n>>>>>>> REPLACE\n`;

test("detects a read block and keeps the body verbatim", () => {
  const parsed = parseExecuteBlock("cat a.ts\ngrep x .\n");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "cat a.ts\ngrep x .\n");
});

test("each read command alone makes a read block", () => {
  assert.equal(parseExecuteBlock("cat a.ts\n").blockType, "read");
  assert.equal(parseExecuteBlock("outline a.ts\n").blockType, "read");
  assert.equal(parseExecuteBlock("grep -n foo src\n").blockType, "read");
  assert.equal(parseExecuteBlock("read-lines a.ts 1 5\n").blockType, "read");
});

test("detects a write block and keeps CRLF", () => {
  const body =
    "a.ts\r\n<<<<<<< SEARCH\r\nx\r\n=======\r\ny\r\n>>>>>>> REPLACE\r\n";
  const parsed = parseExecuteBlock(body);
  assert.equal(parsed.blockType, "write");
  assert.equal(parsed.body, body);
});

test("a path followed by delete, clear, or to is a write block", () => {
  assert.equal(parseExecuteBlock("a.txt\ndelete\n").blockType, "write");
  assert.equal(parseExecuteBlock("a.txt\nclear\n").blockType, "write");
  assert.equal(parseExecuteBlock("a.txt\nto\nb.txt\n").blockType, "write");
});

test("a create operation with an empty SEARCH is a write block", () => {
  assert.equal(
    parseExecuteBlock(span("new.txt", "", "created")).blockType,
    "write",
  );
});

test("an indented SEARCH marker still counts as a write signal", () => {
  const text = "a.ts\n  <<<<<<< SEARCH\nx\n  =======\ny\n  >>>>>>> REPLACE\n";
  assert.equal(parseExecuteBlock(text).blockType, "write");
});

test("a block mixing read and write operations is refused", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\na.txt\ndelete\n"),
    /mixes read and write/,
  );
  assert.throws(
    () => parseExecuteBlock(`${span("a.ts", "x", "y")}cat b.ts\n`),
    /mixes read and write/,
  );
  assert.throws(
    () => parseExecuteBlock(`outline a.ts\n${span("a.ts", "x", "y")}`),
    /mixes read and write/,
  );
});

test("the mixed-block error names the first read and write lines", () => {
  assert.throws(
    () => parseExecuteBlock("grep foo src\na.txt\nclear\n"),
    /read: "grep foo src"; write: "clear"/,
  );
});

test("a stray separator or REPLACE marker outside a span counts as a write signal", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\n=======\n"),
    /mixes read and write/,
  );
  assert.throws(
    () => parseExecuteBlock("cat a.ts\n>>>>>>> REPLACE\n"),
    /mixes read and write/,
  );
});

test("a block with no read or write signal is refused with guidance", () => {
  assert.throws(() => parseExecuteBlock("hello there\n"), /Could not tell/);
  assert.throws(() => parseExecuteBlock("ls -la\n"), /Could not tell/);
  assert.throws(() => parseExecuteBlock(""), /Could not tell/);
  assert.throws(() => parseExecuteBlock("\n\n"), /Could not tell/);
});

test("a bare path with no operation after it is not a write block", () => {
  assert.throws(() => parseExecuteBlock("a.txt\n"), /Could not tell/);
});

test("bare to, clear, and delete only count when they are the whole line", () => {
  assert.throws(() => parseExecuteBlock("to a.txt\n"), /Could not tell/);
  assert.throws(() => parseExecuteBlock("delete a.txt\n"), /Could not tell/);
  assert.throws(() => parseExecuteBlock("clear it\n"), /Could not tell/);
});

test("read commands inside a REPLACE section are file content", () => {
  const parsed = parseExecuteBlock(
    span("notes.md", "old", "cat a.ts\ngrep x ."),
  );
  assert.equal(parsed.blockType, "write");
});

test("read commands inside a SEARCH section are file content", () => {
  const parsed = parseExecuteBlock(span("notes.md", "cat a.ts", "new"));
  assert.equal(parsed.blockType, "write");
});

test("bare write words inside a span are file content, not operations", () => {
  const text = span("notes.md", "delete\nclear\nto", "x");
  assert.equal(parseExecuteBlock(text).blockType, "write");
  assert.throws(
    () => parseExecuteBlock(`cat a.ts\n${span("notes.md", "delete", "x")}`),
    /mixes read and write/,
  );
});

test("a SEARCH marker inside a REPLACE section does not reopen the span", () => {
  const text = [
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "<<<<<<< SEARCH",
    "cat a.ts",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  assert.equal(parseExecuteBlock(text).blockType, "write");
});

test("a REPLACE marker inside a SEARCH section is content, not a span end", () => {
  const text = [
    "doc.md",
    "<<<<<<< SEARCH",
    ">>>>>>> REPLACE",
    "cat a.ts",
    "=======",
    "z",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  assert.equal(parseExecuteBlock(text).blockType, "write");
});

test("a read command after a complete span is a mixed block", () => {
  const text = [
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "y",
    ">>>>>>> REPLACE",
    "cat a.ts",
    "",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /mixes read and write/);
});

test("a path that starts with a read-command word is still a path in a write block", () => {
  assert.equal(
    parseExecuteBlock(span("cat notes.md", "x", "y")).blockType,
    "write",
  );
  assert.equal(parseExecuteBlock("cat notes.md\ndelete\n").blockType, "write");
  assert.equal(parseExecuteBlock("grep log\nclear\n").blockType, "write");
  assert.equal(
    parseExecuteBlock("outline old.md\nto\nnew.md\n").blockType,
    "write",
  );
});

test("a move destination that looks like a read command is not counted", () => {
  const parsed = parseExecuteBlock("a.txt\nto\ncat b.md\n");
  assert.equal(parsed.blockType, "write");
});

test("a read command that is not followed by a write operation is a read", () => {
  assert.equal(parseExecuteBlock("cat a.ts\ncat b.ts\n").blockType, "read");
});

test("a grep pattern made of marker text does not count as a write signal", () => {
  assert.equal(parseExecuteBlock('grep -F "=======" src\n').blockType, "read");
  assert.equal(
    parseExecuteBlock('grep -F "<<<<<<< SEARCH" src\n').blockType,
    "read",
  );
});

test("tolerates leading blank lines and a byte-order mark", () => {
  assert.equal(parseExecuteBlock("\n\ncat a.ts\n").body, "cat a.ts\n");
  assert.equal(parseExecuteBlock("\uFEFFcat a.ts\n").body, "cat a.ts\n");
  assert.equal(parseExecuteBlock("\n\uFEFFcat a.ts\n").body, "cat a.ts\n");
  assert.equal(parseExecuteBlock("\uFEFF\uFEFFcat a.ts\n").body, "cat a.ts\n");
});

test("accepts a complete triple-backtick code block", () => {
  const parsed = parseExecuteBlock("```\ncat a.ts\n```\n");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "cat a.ts\n");
});

test("accepts longer and decorated opening fences", () => {
  const parsed = parseExecuteBlock(
    "````text\nx.ts\n<<<<<<< SEARCH\na\n=======\nb\n>>>>>>> REPLACE\n````\n",
  );
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /x\.ts/);

  assert.equal(
    parseExecuteBlock("   ```markdown\ncat a.ts\n   ```").body,
    "cat a.ts\n",
  );
});

test("accepts triple-and-longer tilde code fences", () => {
  assert.equal(
    parseExecuteBlock("~~~text\ncat a.ts\n~~~\n").body,
    "cat a.ts\n",
  );

  const parsed = parseExecuteBlock("~~~~markdown\nx.ts\ndelete\n~~~~~\n");
  assert.equal(parsed.blockType, "write");
  assert.equal(parsed.body, "x.ts\ndelete\n");
});

test("does not unwrap mismatched or incomplete code fences", () => {
  assert.equal(parseExecuteBlock("```\ncat a.ts\n").body, "```\ncat a.ts\n");
  assert.equal(
    parseExecuteBlock("````\ncat a.ts\n```\n").body,
    "````\ncat a.ts\n```\n",
  );
  assert.equal(
    parseExecuteBlock("~~~\ncat a.ts\n```\n").body,
    "~~~\ncat a.ts\n```\n",
  );
});

test("a fenced block with no signal inside is still refused", () => {
  assert.throws(() => parseExecuteBlock("```\nhello\n```\n"), /Could not tell/);
});

test("large and NUL-containing bodies are passed through", () => {
  const large = `cat ${"a".repeat(200_000)}\n`;
  assert.equal(parseExecuteBlock(large).body.length, 200_005);
  assert.equal(parseExecuteBlock("cat a\0b\n").body, "cat a\0b\n");
});

test("a stray line before a valid write operation is reported, not ignored", () => {
  assert.throws(
    () => parseExecuteBlock(`hello\n${span("a.ts", "x", "y")}`),
    /Invalid write commands: line 1: "hello" is not a path followed by a write command/,
  );
});

test("a stray line between two write operations is reported", () => {
  const text = `${span("a.ts", "x", "y")}oops\n${span("b.ts", "x", "y")}`;
  assert.throws(
    () => parseExecuteBlock(text),
    /line 7: "oops" is not a path followed by a write command/,
  );
});

test("a path with no operation after it at the end is reported", () => {
  assert.throws(
    () => parseExecuteBlock("a.txt\ndelete\nb.txt\n"),
    /line 3: "b\.txt" is not followed by a write command/,
  );
});

test("a leftover block-type header on a write block is reported", () => {
  assert.throws(
    () => parseExecuteBlock(`block-type: write\n${span("a.ts", "x", "y")}`),
    /line 1: "block-type: write"/,
  );
});

test("delete, clear, and to with no path above them are reported", () => {
  assert.throws(
    () => parseExecuteBlock("delete\n"),
    /"delete" has no file path above it/,
  );
  assert.throws(
    () => parseExecuteBlock("a.txt\ndelete\nclear\n"),
    /line 3: "clear" has no file path above it/,
  );
  assert.throws(
    () => parseExecuteBlock("to\nb.txt\n"),
    /"to" has no file path above it/,
  );
});

test("a stray separator or REPLACE marker outside a span is reported", () => {
  assert.throws(
    () => parseExecuteBlock("a.ts\ndelete\n=======\n"),
    /"=======" appears outside a SEARCH\/REPLACE span/,
  );
  assert.throws(
    () => parseExecuteBlock("a.ts\ndelete\n>>>>>>> REPLACE\n"),
    /appears outside a SEARCH\/REPLACE span/,
  );
});

test("a first SEARCH marker with no path is reported, a later one may reuse the path", () => {
  assert.throws(
    () => parseExecuteBlock("<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n"),
    /line 1: SEARCH marker has no file path above it/,
  );
  const reuse = `${span("a.ts", "x", "y")}<<<<<<< SEARCH\np\n=======\nq\n>>>>>>> REPLACE\n`;
  assert.equal(parseExecuteBlock(reuse).blockType, "write");
});

test("blank lines and fence lines between a path and its operation are fine", () => {
  assert.equal(parseExecuteBlock("a.txt\n\n```\ndelete\n").blockType, "write");
});

test("a path containing spaces is a valid path", () => {
  assert.equal(
    parseExecuteBlock(span("my notes.md", "x", "y")).blockType,
    "write",
  );
});

test("the error lists at most five problems and counts the rest", () => {
  const junk = Array.from({ length: 8 }, (_, i) => `junk${i}`).join("\n");
  assert.throws(
    () => parseExecuteBlock(`${junk}\na.txt\ndelete\n`),
    /\(and 3 more\)/,
  );
});

test("a mixed block still reports the mix before any stray line", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\nhello\na.txt\ndelete\n"),
    /mixes read and write/,
  );
});
