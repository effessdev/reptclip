// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { parseExecuteBlock } from "./executeParser";

test("parses a read block and keeps the body verbatim", () => {
  const parsed = parseExecuteBlock("block-type: read\ncat a.ts\ngrep x .\n");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "cat a.ts\ngrep x .\n");
});

test("parses a write block and keeps CRLF", () => {
  const body = "a.ts\r\n<<<<<<< SEARCH\r\nx\r\n=======\r\ny\r\n>>>>>>> REPLACE\r\n";
  const parsed = parseExecuteBlock(`block-type: write\r\n${body}`);
  assert.equal(parsed.blockType, "write");
  assert.equal(parsed.body, body);
});

test("tolerates spaces around the type and no space after the colon", () => {
  assert.equal(parseExecuteBlock("block-type:   read  \nx\n").blockType, "read");
  assert.equal(parseExecuteBlock("block-type:read\nx\n").blockType, "read");
});

test("tolerates leading blank lines and a byte-order mark", () => {
  assert.equal(parseExecuteBlock("\n\nblock-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("\uFEFFblock-type: read\nx\n").body, "x\n");
});

test("a header at the end of the clipboard is a valid empty block", () => {
  const parsed = parseExecuteBlock("block-type: read");
  assert.equal(parsed.blockType, "read");
  assert.equal(parsed.body, "");
});

test("rejects a missing header with an actionable message", () => {
  assert.throws(
    () => parseExecuteBlock("cat a.ts\n"),
    /must start with "block-type: read" or "block-type: write".*Remove any text above the header/,
  );
  assert.throws(() => parseExecuteBlock(""), /Clipboard is empty/);
});

test("tolerates the case and spacing a chat client may render", () => {
  assert.equal(parseExecuteBlock("block-type: READ\nx\n").blockType, "read");
  assert.equal(parseExecuteBlock("Block-Type: Write\nx\n").blockType, "write");
  assert.equal(parseExecuteBlock("block-type : read\nx\n").blockType, "read");
  assert.equal(parseExecuteBlock("  block-type: read  \nx\n").body, "x\n");
});

test("tolerates markdown decoration around the header", () => {
  assert.equal(parseExecuteBlock("**block-type: read**\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("__block-type: write__\nx\n").blockType, "write");
  assert.equal(parseExecuteBlock("`block-type: read`\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("- block-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("- **block-type: write**\nx\n").blockType, "write");
  assert.equal(parseExecuteBlock("> block-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("1. block-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("> - **block-type: read**\nx\n").body, "x\n");
});

test("a decorated header with trailing text is not a header", () => {
  assert.throws(
    () => parseExecuteBlock("**block-type: read** and run it\nx\n"),
    /must start with/,
  );
});

test("a copied code fence is unwrapped verbatim", () => {
  assert.equal(
    parseExecuteBlock("```\nblock-type: read\ncat a.ts\n```\n").body,
    "cat a.ts\n",
  );
  assert.equal(
    parseExecuteBlock("```text\nblock-type: read\ncat a.ts\n```\n").body,
    "cat a.ts\n",
  );
  assert.equal(
    parseExecuteBlock("~~~bash\nblock-type: read\ncat a.ts\n~~~").body,
    "cat a.ts\n",
  );
  const body = "a.ts\r\n<<<<<<< SEARCH\r\nx\r\n=======\r\ny\r\n>>>>>>> REPLACE\r\n";
  const fenced = parseExecuteBlock("```\r\nblock-type: write\r\n" + body + "```\r\n");
  assert.equal(fenced.blockType, "write");
  assert.equal(fenced.body, body);
});

test("an unclosed fence or text after it is refused", () => {
  assert.throws(
    () => parseExecuteBlock("```\nblock-type: read\ncat a.ts\n"),
    /starts with a code fence but does not end with one/,
  );
  assert.throws(
    () => parseExecuteBlock("```\nblock-type: read\ncat a.ts\n```\nNow run it.\n"),
    /does not end with one/,
  );
  assert.throws(() => parseExecuteBlock("```\nblock-type: read\n~~~\n"), /does not end/);
});

test("a header without a type says where the type belongs", () => {
  assert.throws(
    () => parseExecuteBlock("block-type:\nread\ncat a.ts\n"),
    /block type is missing.*same line/,
  );
});

test("two blocks pasted together are refused instead of half-run", () => {
  const text =
    "block-type: read\ncat a.ts\nblock-type: write\nf\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n";
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a second header as the first body line is refused", () => {
  assert.throws(
    () => parseExecuteBlock("block-type: write\nblock-type: read\ncat a.ts\n"),
    /more than one block/,
  );
});

test("a REPLACE marker inside a SEARCH span is content, not a span end", () => {
  // The diff applier opens a SEARCH span only outside another span and closes
  // it only from the REPLACE section; this block is valid even though its
  // SEARCH text contains a line that starts with the closing marker.
  const text = [
    "block-type: write",
    "doc.md",
    "<<<<<<< SEARCH",
    ">>>>>>> REPLACE",
    "block-type: read",
    "=======",
    "z",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("a byte-order mark is removed even after a leading blank line", () => {
  assert.equal(parseExecuteBlock("\n\uFEFFblock-type: read\nx\n").body, "x\n");
  assert.equal(parseExecuteBlock("\uFEFF\uFEFFblock-type: read\nx\n").body, "x\n");
});

test("a header split across two lines is refused with the reason", () => {
  assert.throws(
    () => parseExecuteBlock("block-type:\nread\ncat a.ts\n"),
    /block type is missing.*same line/,
  );
});

test("a split second header is refused", () => {
  const text = [
    "block-type: write",
    "a.txt",
    "<<<<<<< SEARCH",
    "one",
    "=======",
    "two",
    ">>>>>>> REPLACE",
    "block-type:",
    "read",
    "cat a.txt",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a second header after a complete span is refused", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "y",
    ">>>>>>> REPLACE",
    "block-type: read",
    "cat a.ts",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("a SEARCH marker inside a REPLACE section does not reopen the span", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "<<<<<<< SEARCH",
    "x",
    "=======",
    "<<<<<<< SEARCH",
    "y",
    ">>>>>>> REPLACE",
    "block-type: read",
    "cat a.ts",
  ].join("\n");
  assert.throws(() => parseExecuteBlock(text), /more than one block/);
});

test("indented markers still protect a header-shaped line inside the span", () => {
  const text = [
    "block-type: write",
    "a.ts",
    "  <<<<<<< SEARCH",
    "block-type: read",
    "  =======",
    "z",
    "  >>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("a header inside file content is not mistaken for a second block", () => {
  const parsed = parseExecuteBlock(
    "block-type: write\nnotes.md\n<<<<<<< SEARCH\nx\n=======\nblock-type: read\n>>>>>>> REPLACE\n",
  );
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /block-type: read/);
});

test("large and NUL-containing bodies are passed through", () => {
  const large = `block-type: read\n${"cat " + "a".repeat(200_000)}\n`;
  assert.equal(parseExecuteBlock(large).body.length, 200_005);
  assert.equal(parseExecuteBlock("block-type: read\ncat a\0b\n").body, "cat a\0b\n");
});

test("a decorated second header is still a second block", () => {
  assert.throws(
    () =>
      parseExecuteBlock(
        "block-type: read\ncat a.ts\n- **block-type: write**\nf\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n",
      ),
    /more than one block/,
  );
  assert.throws(
    () => parseExecuteBlock("block-type: read\ncat a.ts\n1. block-type: read\ncat b.ts\n"),
    /more than one block/,
  );
  assert.throws(
    () => parseExecuteBlock("block-type: read\ncat a.ts\n1) block-type: read\ncat b.ts\n"),
    /more than one block/,
  );
});

test("a decorated header inside a span is content", () => {
  const text = [
    "block-type: write",
    "notes.md",
    "<<<<<<< SEARCH",
    "**block-type: read**",
    "=======",
    "z",
    ">>>>>>> REPLACE",
    "",
  ].join("\n");
  const parsed = parseExecuteBlock(text);
  assert.equal(parsed.blockType, "write");
  assert.match(parsed.body, /\*\*block-type: read\*\*/);
});

test("a write header over a diff-less read body is named as a read block", () => {
  assert.throws(
    () => parseExecuteBlock("block-type: write\ncat a.ts\n"),
    /This is a read block.*Change the header to "block-type: read"/,
  );
  assert.throws(
    () => parseExecuteBlock("block-type: write\n\ngrep -n TODO src\n"),
    /This is a read block/,
  );
});

test("a write block whose path is named like a read command is not mislabelled", () => {
  const moved = parseExecuteBlock(
    "block-type: write\ncat notes.md\nto\nnotes.md\n",
  );
  assert.equal(moved.blockType, "write");
  assert.equal(moved.body, "cat notes.md\nto\nnotes.md\n");
  const deleted = parseExecuteBlock("block-type: write\ngrep\ndelete\n");
  assert.equal(deleted.blockType, "write");
  const renamed = parseExecuteBlock(
    "block-type: write\nread-lines\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n",
  );
  assert.equal(renamed.blockType, "write");
});

test("a read header over SEARCH/REPLACE markers is named as a write block", () => {
  assert.throws(
    () =>
      parseExecuteBlock(
        "block-type: read\na.ts\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n",
      ),
    /This is a write block.*Change the header to "block-type: write"/,
  );
});
